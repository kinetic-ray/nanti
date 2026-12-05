import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { creatorIdentitySchema } from '../shared/creator-content-validation.js';
import { creatorIdentity } from '../shared/creator-website.js';
import type { CreatorIdentityDraft, CreatorSocialLink, SavedCreatorContent } from '../shared/creator-website.js';
import { api } from './api.js';
import { CreatorDraftStatus } from './creator-draft-status.js';
import { creatorDraftRequest, stripIdentityLinkCredentials } from './creator-drafts.js';
import { useLocale } from './locale.js';
import { useCreatorDraft } from './use-creator-draft.js';
import './creator-identity.css';

const path = '/account/creator/catalog/content';

export function CreatorIdentityEditor({ ownerId, onSaved, onPending }: {
  ownerId: string;
  onSaved: (revision: string | null) => void;
  onPending: (pending: boolean) => void;
}) {
  const { language } = useLocale();
  const l = (id: string, en: string) => language === 'id' ? id : en;
  const backup = useCreatorDraft(ownerId, 'identity');
  const [saved, setSaved] = useState<SavedCreatorContent>();
  const [input, setInput] = useState<CreatorIdentityDraft | null>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [legacyReviewed, setLegacyReviewed] = useState(false);
  const [feedback, setFeedback] = useState<'load' | 'save' | 'saved' | 'cleanup'>();
  const [collapsedLinks, setCollapsedLinks] = useState<Set<string>>(new Set());
  const review = useRef<HTMLDivElement>(null);
  const discardDialog = useRef<HTMLDialogElement>(null);
  const request = creatorDraftRequest(path, ownerId);
  const pending = input === undefined ? backup.initial : input;
  const draft = pending ?? (saved && {
    version: 2 as const, baseRevision: saved.revision, identity: creatorIdentity(saved.content), removedLinks: [],
  });
  const parsed = draft && creatorIdentitySchema.safeParse(draft.identity);
  const alreadySaved = Boolean(parsed?.success && saved &&
    JSON.stringify(parsed.data) === JSON.stringify(creatorIdentity(saved.content)));
  const needsReview = Boolean(pending && saved && pending.baseRevision !== saved.revision && !alreadySaved);
  const storageLoading = backup.status === 'loading';
  const legacyAbout = pending?.legacyAbout && (!saved ||
    JSON.stringify(pending.legacyAbout) !== JSON.stringify(saved.content.about)) ? pending.legacyAbout : undefined;

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const next = await api<SavedCreatorContent>(request, { signal });
      if (!signal?.aborted) {
        setSaved(next);
        setFeedback(undefined);
      }
    } catch {
      if (!signal?.aborted) setFeedback('load');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    onPending(pending !== null || storageLoading);
  }, [pending, storageLoading, onPending]);

  useEffect(() => {
    if (!pending || backup.status === 'stored') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending, backup.status]);

  function change(next: CreatorIdentityDraft) {
    setInput(next);
    setFeedback(current => current === 'load' ? current : undefined);
    backup.checkpoint(next);
  }

  function changeLink(id: string, patch: Partial<Pick<CreatorSocialLink, 'label' | 'url'>>) {
    if (!draft) return;
    change({ ...draft, identity: { ...draft.identity,
      socialLinks: draft.identity.socialLinks.map(link => link.id === id ? { ...link, ...patch } : link),
    } });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !pending || !saved || needsReview || busy || loading || storageLoading || legacyAbout && !legacyReviewed) return;
    setAttempted(true);
    if (!parsed?.success) {
      const first = parsed?.error.issues[0]?.path;
      const id = first?.[0] === 'socialLinks' && typeof first[1] === 'number'
        ? `identity-${draft.identity.socialLinks[first[1]]?.id}-${String(first[2])}`
        : `identity-${String(first?.[0])}`;
      if (first?.[0] === 'socialLinks' && typeof first[1] === 'number') {
        const linkId = draft.identity.socialLinks[first[1]]?.id;
        if (linkId) setCollapsedLinks(current => { const next = new Set(current); next.delete(linkId); return next; });
        requestAnimationFrame(() => document.getElementById(id)?.focus());
      } else document.getElementById(id)?.focus();
      return;
    }
    setBusy(true);
    setFeedback(undefined);
    const signal = backup.signal();
    try {
      await backup.persist(draft);
      if (signal?.aborted) return;
      const { revision } = await api<{ revision: string | null }>(request, {
        method: 'PUT', data: { revision: alreadySaved ? saved.revision : draft.baseRevision, content: parsed.data },
        signal,
      });
      if (signal?.aborted) return;
      setSaved({ content: { ...saved.content, ...parsed.data }, revision });
      const cleared = await backup.persist(null);
      if (signal?.aborted) return;
      setInput(null);
      setAttempted(false);
      setFeedback(cleared === 'ready' ? 'saved' : 'cleanup');
      onSaved(revision);
    } catch (problem) {
      if (signal?.aborted) return;
      if ((problem as { status?: number }).status === 409) {
        await load(signal);
        review.current?.focus();
      } else setFeedback('save');
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  async function discard() {
    setBusy(true);
    try {
      const result = await backup.persist(null);
      if (result === 'ready' || result === 'error' && !backup.hasBackup && input !== undefined) {
        setInput(null);
        setAttempted(false);
        setFeedback(current => current === 'load' ? current : undefined);
        discardDialog.current?.close();
        document.getElementById('identity-tagline')?.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  const invalid = (field: string, index?: number, part?: string) => Boolean(attempted && parsed && !parsed.success &&
    parsed.error.issues.some(({ path }) => path[0] === field &&
      (index === undefined || path[1] === index && path[2] === part)));
  const status = feedback === 'saved'
    ? l('Identitas tersimpan. Terbitkan perubahan dari Etalase.', 'Identity saved. Publish your changes from Storefront.')
    : feedback === 'cleanup'
      ? l('Identitas tersimpan. Cadangan lama masih ada di perangkat ini.', 'Identity saved. An older backup remains on this device.')
      : '';

  return <form className="aw-card creator-identity" noValidate onSubmit={event => void save(event)}>
    <header className="aw-card-header"><h2>{l('Identitas situs', 'Website identity')}</h2></header>
    <div className="aw-card-body aw-section-stack">
      {(loading || storageLoading) && <p role="status">{l('Membuka identitas…', 'Loading identity…')}</p>}
      {feedback === 'load' && <div className="aw-actions">
        <p className="aw-error" role="alert">{l('Identitas tersimpan belum bisa dibuka.', 'Saved identity could not be loaded.')}</p>
        <button type="button" disabled={loading} onClick={() => void load(backup.signal())}>{l('Coba lagi', 'Try again')}</button>
      </div>}
      {draft && !storageLoading && <>
        {legacyAbout && <div className="identity-review aw-section-stack">
          <p>{l('Draf lama ini juga berisi blok Tentang Saya. Simpan salinannya jika kamu ingin menggunakannya nanti.',
            'This older draft also contains About Me blocks. Keep a copy if you want to use them later.')}</p>
          <div className="aw-actions">
            <a className="aw-button" download="nanti-about-me-draft.json"
              href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(legacyAbout, null, 2))}`}
              onClick={() => setLegacyReviewed(true)}>{l('Unduh blok Tentang Saya', 'Download About Me blocks')}</a>
            <button type="button" onClick={() => setLegacyReviewed(true)}>{l('Lanjutkan tanpa salinan', 'Continue without a copy')}</button>
          </div>
        </div>}
        {needsReview && saved && <div ref={review} tabIndex={-1} className="identity-review aw-section-stack">
          <p role="alert">{l('Draf ini perlu dibandingkan dengan identitas yang tersimpan sebelum kamu bisa menyimpannya.',
            'Compare this draft with the saved identity before replacing it.')}</p>
          <details>
            <summary>{l('Lihat identitas yang tersimpan', 'Review saved identity')}</summary>
            <dl>
              <dt>{l('Tagline', 'Tagline')}</dt><dd>{saved.content.tagline || '—'}</dd>
              <dt>{l('Biografi', 'Biography')}</dt><dd>{saved.content.biography || '—'}</dd>
              <dt>{l('Tautan sosial', 'Social links')}</dt>
              <dd>{saved.content.socialLinks.length ? <ul>{saved.content.socialLinks.map(link =>
                <li key={link.id}>{link.label} · {link.url}</li>)}</ul> : '—'}</dd>
            </dl>
          </details>
          <button type="button" disabled={busy || loading || feedback === 'load'} onClick={() => {
            change({ ...draft, baseRevision: saved.revision });
            document.getElementById('identity-tagline')?.focus();
          }}>{l('Gunakan draf saya', 'Use my draft')}</button>
        </div>}
        <fieldset className="identity-fields" disabled={busy}>
          <div className="aw-field">
            <label htmlFor="identity-tagline">{l('Tagline', 'Tagline')}</label>
            <small id="identity-tagline-hint">{l('Perkenalkan situsmu dalam satu kalimat singkat.', 'Introduce your website in one short line.')}</small>
            <input id="identity-tagline" maxLength={100} value={draft.identity.tagline}
              aria-describedby="identity-tagline-hint identity-tagline-count"
              aria-invalid={invalid('tagline')} onChange={event =>
                change({ ...draft, identity: { ...draft.identity, tagline: event.target.value } })} />
            <small id="identity-tagline-count" className="identity-counter">{draft.identity.tagline.length} / 100</small>
          </div>
          <div className="aw-field">
            <label htmlFor="identity-biography">{l('Biografi', 'Biography')}</label>
            <small id="identity-biography-hint">{l('Ceritakan tentang dirimu dan apa yang kamu bagikan.', 'Tell visitors about yourself and what you share.')}</small>
            <textarea id="identity-biography" maxLength={5000} value={draft.identity.biography}
              aria-describedby="identity-biography-hint identity-biography-count" onChange={event =>
                change({ ...draft, identity: { ...draft.identity, biography: event.target.value } })} />
            <small id="identity-biography-count" className="identity-counter">{draft.identity.biography.length} / 5000</small>
          </div>
          <section className="identity-links" aria-labelledby="identity-social-heading">
            <div>
              <h3 id="identity-social-heading">{l('Tautan sosial', 'Social links')}</h3>
              <p>{l('Tambahkan hingga 12 tautan agar pengunjung bisa menemukanmu.', 'Add up to 12 links so visitors can find you elsewhere.')}</p>
            </div>
            {draft.identity.socialLinks.map((link, index) => {
              const label = `identity-${link.id}-label`;
              const url = `identity-${link.id}-url`;
              const labelError = invalid('socialLinks', index, 'label');
              const urlError = invalid('socialLinks', index, 'url');
              const credentials = stripIdentityLinkCredentials(link.url) !== link.url;
              const collapsed = collapsedLinks.has(link.id);
              return <div key={link.id} className="identity-link" data-collapsed={collapsed} role="group" aria-labelledby={label + '-heading'}>
                <div className="identity-link-heading">
                  <button type="button" className="identity-link-toggle" aria-expanded={!collapsed} aria-controls={label + '-body'}
                    onClick={() => setCollapsedLinks(current => { const next = new Set(current); collapsed ? next.delete(link.id) : next.add(link.id); return next; })}>
                    <span><strong id={label + '-heading'}>{link.label.trim() || l('Tautan baru', 'New link')}</strong><small>{link.url || l('Tambahkan alamat', 'Add an address')}</small>
                      {collapsed && (labelError || urlError || credentials) && <small className="aw-error">{l('Periksa tautan ini', 'Check this link')}</small>}</span>
                  </button>
                  <button type="button" aria-label={`${l('Hapus tautan', 'Remove link')} ${index + 1}`} onClick={() => {
                    change({ ...draft, identity: { ...draft.identity, socialLinks: draft.identity.socialLinks.filter(item => item.id !== link.id) },
                      removedLinks: [...draft.removedLinks.slice(-11), { link, index }],
                    });
                    requestAnimationFrame(() => document.getElementById('identity-undo')?.focus());
                  }}>{l('Hapus', 'Remove')}</button>
                </div>
                {!collapsed && <div id={label + '-body'} className="identity-link-fields">
                <div className="aw-field">
                  <label htmlFor={label}>{l('Nama tautan', 'Link label')}</label>
                  <input id={label} maxLength={100} value={link.label} aria-invalid={labelError} aria-describedby={label + '-feedback'}
                    onChange={event => changeLink(link.id, { label: event.target.value })} />
                  <small className={labelError ? 'identity-feedback aw-error' : 'identity-feedback'} id={label + '-feedback'}>
                    {labelError && l('Masukkan nama tautan.', 'Enter a link label.')}
                  </small>
                </div>
                <div className="aw-field">
                  <label htmlFor={url}>{l('Alamat HTTPS', 'HTTPS address')}</label>
                  <input id={url} type="url" inputMode="url" autoComplete="off" maxLength={2048} value={link.url}
                    aria-invalid={urlError || credentials} aria-describedby={url + '-feedback'}
                    onChange={event => changeLink(link.id, { url: event.target.value })} />
                  <small className={urlError || credentials ? 'identity-feedback aw-error' : 'identity-feedback'} id={url + '-feedback'}>
                    {credentials ? l('Hapus kredensial dari tautan. Cadangan hanya menyimpan tujuannya.', 'Remove credentials from the link. The backup keeps only the destination.')
                      : urlError ? l('Masukkan alamat HTTPS yang valid.', 'Enter a valid HTTPS address.')
                        : l('Gunakan alamat lengkap yang diawali https://.', 'Use the full address starting with https://.')}
                  </small>
                </div>
                </div>}
              </div>;
            })}
            <div className="aw-actions">
              <button type="button" id="identity-add" disabled={draft.identity.socialLinks.length >= 12} onClick={() => {
                const link = { id: crypto.randomUUID(), label: '', url: '' };
                change({ ...draft, identity: { ...draft.identity, socialLinks: [...draft.identity.socialLinks, link] } });
                requestAnimationFrame(() => document.getElementById(`identity-${link.id}-label`)?.focus());
              }}>{l('Tambah tautan', 'Add link')}</button>
              {draft.removedLinks.length > 0 && <button type="button" id="identity-undo" disabled={draft.identity.socialLinks.length >= 12}
                onClick={() => {
                  const removed = draft.removedLinks.at(-1);
                  if (!removed) return;
                  const socialLinks = [...draft.identity.socialLinks];
                  socialLinks.splice(removed.index, 0, removed.link);
                  change({ ...draft, identity: { ...draft.identity, socialLinks }, removedLinks: draft.removedLinks.slice(0, -1) });
                  requestAnimationFrame(() => document.getElementById(`identity-${removed.link.id}-label`)?.focus());
                }}>{l('Urungkan penghapusan', 'Undo removal')}</button>}
            </div>
          </section>
        </fieldset>
        <CreatorDraftStatus status={backup.status} dirty={pending !== null}
          recovered={input === undefined && backup.initial !== null}
          retry={pending ? () => void backup.persist(pending) : undefined} />
        <div className="identity-feedback">
          {feedback === 'save' && <p className="aw-error" role="alert">{l('Identitas belum bisa dikonfirmasi. Drafmu masih tersedia. Coba simpan lagi.',
            'The save could not be confirmed. Your draft is still here. Try saving again.')}</p>}
          <p role="status">{status}</p>
        </div>
        <div className="identity-save-actions">
          <button type="submit" className="aw-primary" disabled={!pending || busy || loading || !saved || needsReview ||
            feedback === 'load' || Boolean(legacyAbout && !legacyReviewed)}>
            {busy ? l('Menyimpan…', 'Saving…') : l('Simpan identitas', 'Save identity')}
          </button>
          {pending && <button type="button" disabled={busy || backup.status === 'conflict'}
            onClick={() => discardDialog.current?.showModal()}>{l('Buang draf', 'Discard draft')}</button>}
        </div>
      </>}
    </div>
    <dialog ref={discardDialog} className="aw-dialog" aria-labelledby="identity-discard-title"
      onCancel={event => { if (busy) event.preventDefault(); }}>
      <h2 id="identity-discard-title">{l('Buang draf identitas?', 'Discard your identity draft?')}</h2>
      <p>{l('Perubahan di perangkat ini akan dihapus. Identitas yang tersimpan di akun tetap tersedia.',
        'This removes the changes on this device. Your saved identity stays in your account.')}</p>
      {(backup.status === 'error' || backup.status === 'conflict') && <p className="aw-error" role="alert">
        {l('Cadangan draf belum bisa dihapus.', 'The draft backup could not be removed.')}</p>}
      <div className="aw-actions">
        <button type="button" autoFocus disabled={busy} onClick={() => discardDialog.current?.close()}>
          {l('Batal', 'Cancel')}</button>
        <button type="button" className="aw-danger" disabled={busy || backup.status === 'conflict'} onClick={() => void discard()}>
          {l('Buang draf', 'Discard draft')}</button>
      </div>
    </dialog>
  </form>;
}
