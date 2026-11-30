import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ConcreteProductPreference, ProductPreferenceCategory, ProductPreferenceId, ProductPreferences } from '../shared/product-preferences.js';
import { maxProductPreferences, preferenceOptions } from '../shared/product-preferences.js';
import type { Currency, Item } from '../shared/wishlist.js';
import { accountVerification, api, sessionInvalidated } from './api.js';
import { useLocale } from './locale.js';
import type { Message } from './messages.js';
import { Icon, Loading, ProductMedia } from './visual.js';

const labels: Record<ProductPreferenceId, Message> = {
  design: 'Design', features: 'Features and specifications', comfort: 'Comfort', quality: 'Quality',
  brand: 'Brand', price: 'Its price', reviews: 'Good reviews', specifications: 'Technical specifications',
  dimensions: 'Dimensions', materials: 'Materials', fit: 'Fit', unsure: 'I’m interested, but I’m not sure why yet',
};

export const preferenceStepTitles = {
  success: 'Product added!',
  selection: 'What do you like about this product?',
  primary: 'Which matters most to you?',
  clear: 'Clear product preferences?',
  confirmed: 'Your preferences are saved!',
} as const satisfies Record<string, Message>;

export type PreferenceStep = keyof typeof preferenceStepTitles;
export type AddedProduct = { item: Item; photoUnavailable: boolean };
export type ProductPreferencesSaved = (listId: string, itemId: string, preferences: ProductPreferences) => void;

function preferenceLabel(id: ProductPreferenceId, category?: ProductPreferenceCategory): Message {
  return id === 'features' && category === 'electronics' ? 'Features' : labels[id];
}

export function ProductPreferenceSummary({ preferences, category }: { preferences?: ProductPreferences; category?: ProductPreferenceCategory }) {
  const { t } = useLocale();
  if (!preferences?.selected.length) return <p className="hint">{t('No product preferences saved yet.')}</p>;
  return <ul className="product-preference-summary" role="list">
    {preferences.selected.map(id => <li key={id}>
      <span className="product-preference-label">{t(preferenceLabel(id, category))}</span>
      {id === preferences.primary && <span className="product-preference-primary" role="img" aria-label={t('Top priority')}><Icon name="bookmark" /></span>}
    </li>)}
  </ul>;
}

export function ProductPreferenceFlow({ item, listId, currency, step, setStep, busy, onBusy, onSaved, close, skip = close,
  editing = false, photoUnavailable = false, waitingForItemDetails = false }: {
  item: Item;
  listId: string;
  currency: Currency;
  step: PreferenceStep;
  setStep: (step: PreferenceStep) => void;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onSaved: ProductPreferencesSaved;
  close: () => void;
  skip?: () => void;
  editing?: boolean;
  photoUnavailable?: boolean;
  waitingForItemDetails?: boolean;
}) {
  const { t, money } = useLocale();
  const groupId = useId();
  const [selected, setSelected] = useState(item.productPreferences?.selected ?? []);
  const [primary, setPrimary] = useState(item.productPreferences?.primary ?? null);
  const [confirmed, setConfirmed] = useState<ProductPreferences>();
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function toggle(id: ProductPreferenceId) {
    setFailed(false);
    if (selected.includes(id)) {
      setSelected(selected.filter(entry => entry !== id));
      if (primary === id) setPrimary(null);
    } else if (id === 'unsure') {
      setSelected(['unsure']);
      setPrimary(null);
    } else {
      setSelected([...selected.filter(entry => entry !== 'unsure'), id]);
    }
  }

  async function save(preferences: ProductPreferences) {
    if (pending.current) return;
    pending.current = true;
    onBusy(true);
    setFailed(false);
    const scope = accountVerification()?.scope ?? null;
    try {
      const saved = await api<ProductPreferences>(`/wishlists/${listId}/items/${item.id}/preferences`, { method: 'PUT', data: preferences });
      if (!mounted.current || (accountVerification()?.scope ?? null) !== scope) return;
      onSaved(listId, item.id, saved);
      setConfirmed(saved);
      setStep('confirmed');
    } catch (error) {
      if (!mounted.current || (accountVerification()?.scope ?? null) !== scope) return;
      if (error && typeof error === 'object' && 'status' in error && error.status === 401) {
        window.dispatchEvent(new Event(sessionInvalidated));
      } else setFailed(true);
    } finally {
      pending.current = false;
      if (mounted.current) onBusy(false);
    }
  }

  if (step === 'success') return <div className="product-preference-flow">
    <p className="product-save-confirmation"><span className="product-save-check"><Icon name="check" /></span>
      {t('Your product is saved to your wishlist.')}</p>
    <div className="product-save-summary">
      <ProductMedia item={item} listId={listId} />
      <div><strong>{item.name}</strong>
        {item.priceMinor !== null && <span>{money(item.priceMinor, currency)}</span>}</div>
      <Icon name="bookmark" />
    </div>
    {photoUnavailable && <p className="hint">{t('Product added without its store photo.')}</p>}
    <div className="form-actions product-preference-actions">
      <button type="button" onClick={close}>{t('Maybe later')}</button>
      <button type="button" className="primary" onClick={() => setStep('selection')}>{t('Why do you like this product?')}</button>
    </div>
  </div>;

  if (step === 'confirmed') return <div className="product-preference-flow">
    <div className="preference-confirmed-intro">
      <span className="product-save-check motion-success-surface" aria-hidden="true"><Icon name="check" motion="success" /></span>
      <p>{t(confirmed?.selected.length ? 'This helps Nanti understand what you like about this product.' : 'Your product preferences were cleared.')}</p>
    </div>
    {confirmed && confirmed.selected.length > 0 && <ul className="preference-confirmed-list">
      {[...confirmed.selected].sort((a, b) => Number(b === confirmed.primary) - Number(a === confirmed.primary)).map(id =>
        <li key={id} className={id === confirmed.primary ? 'is-primary' : undefined}>
          <Icon name={id === confirmed.primary ? 'bookmark' : 'check'} />
          <div>
            {id === confirmed.primary && <small>{t('Top priority')}</small>}
            <strong>{t(preferenceLabel(id, item.productPreferenceCategory))}</strong>
          </div>
        </li>
      )}
    </ul>}
    <div className="form-actions product-preference-actions">
      <button type="button" className="primary" onClick={close}>{t('Back to wishlist')}</button>
    </div>
  </div>;

  if (waitingForItemDetails) return <div className="product-preference-flow">
    <Loading label={t('Loading saved product details…')} />
    <div className="form-actions product-preference-actions"><button type="button" onClick={skip}>{t('Skip')}</button></div>
  </div>;

  const saveFeedback = <>
    {failed && <p className="error" role="alert">{t('Could not save your preferences. Try saving again.')}</p>}
    {busy && <span className="sr-only" role="status">{t('Saving…')}</span>}
  </>;
  if (step === 'clear') return <div className="product-preference-flow" aria-busy={busy}>
    <p>{t('This removes the preferences you saved for this product.')}</p>
    {saveFeedback}
    <div className="form-actions product-preference-actions">
      <button type="button" disabled={busy} onClick={() => { setFailed(false); setStep('selection'); }}>{t('Cancel')}</button>
      <button type="button" className="danger" disabled={busy} onClick={() => void save({ selected: [], primary: null })}>
        {t(busy ? 'Saving…' : 'Clear preferences')}
      </button>
    </div>
  </div>;

  const choosePrimary = step === 'primary';
  const options = [...new Set([...preferenceOptions(item.productPreferenceCategory), ...selected, ...(item.productPreferences?.selected ?? [])])];
  const concrete = selected.filter((id): id is ConcreteProductPreference => id !== 'unsure');
  const hint = choosePrimary ? 'Pick the one you care about most.' : 'You can choose more than one.';

  return <form className="product-preference-flow" aria-busy={busy} onSubmit={event => {
    event.preventDefault();
    if (choosePrimary) {
      if (primary && concrete.includes(primary)) void save({ selected, primary });
    } else if (concrete.length > 1) setStep('primary');
    else if (selected.length) void save({ selected, primary: concrete[0] ?? null });
  }}>
    <fieldset className="product-preference-options" disabled={busy}>
      <legend className="hint">{t(hint)}</legend>
      {(choosePrimary ? concrete : options).map(id => <label key={id}>
        {choosePrimary && id !== 'unsure'
          ? <input type="radio" name={groupId} checked={primary === id} onChange={() => { setPrimary(id); setFailed(false); }} />
          : <input type="checkbox" checked={selected.includes(id)} onChange={() => toggle(id)}
              disabled={id !== 'unsure' && concrete.length >= maxProductPreferences && !selected.includes(id)} />}
        <span>{t(preferenceLabel(id, item.productPreferenceCategory))}</span>
      </label>)}
    </fieldset>
    {saveFeedback}
    <div className="form-actions product-preference-actions">
      <button type="button" disabled={busy} onClick={choosePrimary ? () => { setFailed(false); setStep('selection'); } : skip}>
        {t(choosePrimary ? 'Back' : editing ? 'Cancel' : 'Skip')}
      </button>
      <button className="primary" disabled={busy || (choosePrimary ? !primary : !selected.length)}>
        {t(busy ? 'Saving…' : (choosePrimary || editing && concrete.length <= 1) ? 'Save preferences' : 'Continue')}
      </button>
    </div>
    {editing && !choosePrimary && Boolean(item.productPreferences?.selected.length) &&
      <button className="product-preference-clear" type="button" disabled={busy}
        onClick={() => { setFailed(false); setStep('clear'); }}>{t('Clear preferences')}</button>}
  </form>;
}
