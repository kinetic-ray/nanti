import { z } from 'zod';
import { creatorAboutBlockSchema } from '../shared/creator-content-validation.js';
import { aboutDraftSchema, scrubAboutBlock } from '../shared/creator-blocks.js';
import type { AboutDraft } from '../shared/creator-blocks.js';
import type { CreatorIdentityDraft } from '../shared/creator-website.js';
import type { CreatorDesign } from '../shared/creator-design.js';
import { currencies } from '../shared/wishlist.js';
import type { Currency } from '../shared/wishlist.js';

export const maxCreatorDraftPhoto = 15 * 1024 * 1024;

export type ProductDraft = {
  id: string;
  title: string;
  url: string;
  description: string;
  category: string;
  newCollection?: boolean;
  color: string;
  productType: string;
  price: string;
  currency: Currency;
  editRevision?: number;
  featured?: boolean;
  collectionIds?: string[];
  squarePhoto?: boolean;
  preparedPhoto?: string;
  pendingPhoto?: { file: Blob; square: boolean };
  photo: Blob | { jpeg: string; imported?: true } | 'remove' | 'unavailable' | null;
};

type DraftValues = {
  identity: CreatorIdentityDraft;
  about: AboutDraft;
  appearance: CreatorDesign;
  name: string;
  'product:create': ProductDraft;
  [edit: `product:edit:${string}`]: ProductDraft;
  [duplicate: `product:duplicate:${string}`]: ProductDraft;
};

type Kind = keyof DraftValues;
export type CreatorDraftKey<K extends Kind> = { owner: string; kind: K };
type DraftRecord<K extends Kind> = { revision: string | null; value: DraftValues[K] | null };
const version = 1;
const storeName = 'drafts';

export function creatorDraftKey<K extends Kind>(owner: string, kind: K): CreatorDraftKey<K> {
  // Studio receives the profile ID only after authenticated access is resolved.
  // A profile has one owning account and belongs to one creator.
  return { owner, kind };
}

export function creatorDraftRequest(path: string, profileId: string) {
  return path + '?creatorProfileId=' + encodeURIComponent(profileId);
}

export function stripProductLinkCredentials(value: string): string {
  if (!value.includes('@')) return value;
  const withoutCredentials = stripIdentityLinkCredentials(value);
  if (withoutCredentials !== value) return withoutCredentials;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return value;
    url.username = '';
    url.password = '';
    return url.href;
  } catch {
    // A partially entered HTTP URL can already contain user info before it has a host.
    return value;
  }
}

export class DraftConflictError extends Error {
  override name = 'DraftConflictError';
}

let opening: Promise<IDBDatabase> | undefined;

function database() {
  if (!opening) {
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('nanti-creator-drafts', 1);
      let blocked = false;
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Creator draft storage is blocked'));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) {
          db.close();
          return;
        }
        const close = () => { db.close(); opening = undefined; };
        db.onversionchange = close;
        db.onclose = close;
        resolve(db);
      };
    }).catch(error => {
      opening = undefined;
      throw error;
    });
  }
  return opening;
}

function supportedValue(kind: Kind, value: unknown): boolean {
  if (value === null) return true;
  if (kind === 'name') return typeof value === 'string' && value.length <= 100;
  if (!value || typeof value !== 'object') return false;
  if (kind === 'identity') return identityDraftSchema.safeParse(value).success;
  if (kind === 'about') return aboutDraftSchema.safeParse(value).success;
  if (kind === 'appearance') return 'version' in value && value.version === 2;
  const draft = value as Partial<ProductDraft>;
  return typeof draft.id === 'string' && /^[a-f0-9-]{36}$/iu.test(draft.id) &&
    (kind === 'product:create' || kind.startsWith('product:duplicate:') || kind === `product:edit:${draft.id}`) &&
    typeof draft.currency === 'string' && currencies.includes(draft.currency) &&
    typeof draft.title === 'string' && typeof draft.url === 'string' &&
    typeof draft.description === 'string' && typeof draft.category === 'string' &&
    typeof draft.color === 'string' && typeof draft.productType === 'string' && typeof draft.price === 'string' &&
    (draft.editRevision === undefined || Number.isSafeInteger(draft.editRevision) && draft.editRevision >= 0) &&
    (draft.featured === undefined || typeof draft.featured === 'boolean') &&
    (draft.squarePhoto === undefined || typeof draft.squarePhoto === 'boolean') &&
    (draft.preparedPhoto === undefined || typeof draft.preparedPhoto === 'string' &&
      draft.preparedPhoto.length <= 260000 && draft.preparedPhoto.startsWith('/9j/')) &&
    (draft.pendingPhoto === undefined || draft.pendingPhoto?.file instanceof Blob &&
      draft.pendingPhoto.file.size <= maxCreatorDraftPhoto && typeof draft.pendingPhoto.square === 'boolean') &&
    (draft.collectionIds === undefined || Array.isArray(draft.collectionIds) && draft.collectionIds.length <= 30 &&
      draft.collectionIds.every(id => typeof id === 'string' && /^[\da-f-]{36}$/iu.test(id)));
}

export function restoreProductDraftPhoto(value: unknown): ProductDraft['photo'] {
  if (value === null || value === 'remove') return value;
  if (value instanceof Blob && value.size > 0 && value.size <= maxCreatorDraftPhoto && value.type.startsWith('image/')) return value;
  if (!value || typeof value !== 'object' || !('jpeg' in value) || typeof value.jpeg !== 'string' ||
      value.jpeg.length > 260000 || !value.jpeg.startsWith('/9j/')) return 'unavailable';
  return { jpeg: value.jpeg, ...('imported' in value && value.imported === true && { imported: true }) };
}

function decode<K extends Kind>(kind: K, raw: unknown): DraftRecord<K> {
  if (raw === undefined) return { revision: null, value: null };
  if (!raw || typeof raw !== 'object' || !('version' in raw) || raw.version !== version ||
      !('revision' in raw) || typeof raw.revision !== 'string' || !('value' in raw)) {
    throw new Error('Creator draft format is unsupported');
  }
  if (kind === 'identity' && raw.value !== null && !supportedValue(kind, raw.value)) {
    const identity = recoverIdentity(raw.value);
    if (identity) return { revision: raw.revision, value: identity as DraftValues[K] };
  }
  if (!supportedValue(kind, raw.value)) throw new Error('Creator draft format is unsupported');
  return raw as DraftRecord<K>;
}

function recordKey<K extends Kind>(key: CreatorDraftKey<K>) {
  return [key.owner, key.kind];
}

async function loadRecord<K extends Kind>(key: CreatorDraftKey<K>): Promise<DraftRecord<K>> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName);
    const request = transaction.objectStore(storeName).get(recordKey(key));
    transaction.onabort = () => reject(transaction.error);
    transaction.oncomplete = () => {
      try { resolve(decode(key.kind, request.result)); }
      catch (error) { reject(error); }
    };
  });
}

export async function readCreatorDraft<K extends Kind>(key: CreatorDraftKey<K>): Promise<DraftRecord<K>> {
  while (true) {
    const record = await loadRecord(key);
    if (record.value === null) return record;
    let value: DraftValues[K];
    if (key.kind.startsWith('product:')) {
      const product = record.value as ProductDraft;
      const url = stripProductLinkCredentials(product.url);
      if (url === product.url) return record;
      value = { ...product, url } as DraftValues[K];
    } else if (key.kind === 'identity') {
      const identity = record.value as CreatorIdentityDraft;
      const scrubbed = scrubIdentityDraft(identity);
      if (JSON.stringify(scrubbed) === JSON.stringify(identity)) return record;
      value = scrubbed as DraftValues[K];
    } else if (key.kind === 'about') {
      const draft = record.value as AboutDraft;
      const scrubbed = scrubAboutDraft(draft);
      if (JSON.stringify(scrubbed) === JSON.stringify(draft)) return record;
      value = scrubbed as DraftValues[K];
    } else return record;
    try {
      const revision = await writeCreatorDraft(key, record.revision, value);
      return { revision, value };
    } catch (error) {
      if (!(error instanceof DraftConflictError)) throw error;
      // A newer checkpoint won the race. Read it before attempting to scrub anything else.
    }
  }
}

export async function writeCreatorDraft<K extends Kind>(
  key: CreatorDraftKey<K>, expected: string | null, value: DraftValues[K] | null,
): Promise<string> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite', { durability: 'strict' });
    const store = transaction.objectStore(storeName);
    const address = recordKey(key);
    const request = store.get(address);
    const revision = crypto.randomUUID();
    transaction.onabort = () => reject(transaction.error);
    transaction.oncomplete = () => resolve(revision);
    request.onsuccess = () => {
      try {
        if (decode(key.kind, request.result).revision !== expected) throw new DraftConflictError();
        if (!supportedValue(key.kind, value)) throw new Error('Invalid creator draft');
        // Keep the revision after deletion so a stale tab cannot recreate the draft.
        let payload = value;
        if (value !== null && key.kind.startsWith('product:')) {
          const product = value as ProductDraft;
          payload = { ...product, url: stripProductLinkCredentials(product.url),
            photo: restoreProductDraftPhoto(product.photo) } as DraftValues[K];
        }
        if (value !== null && key.kind === 'identity') {
          payload = scrubIdentityDraft(value as CreatorIdentityDraft) as DraftValues[K];
        }
        if (value !== null && key.kind === 'about') {
          payload = scrubAboutDraft(value as AboutDraft) as DraftValues[K];
        }
        store.put({ version, revision, value: payload }, address);
      } catch (error) {
        reject(error);
        transaction.abort();
      }
    };
  });
}

export async function listProductDrafts(owner: string): Promise<string[]> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName);
    const request = transaction.objectStore(storeName)
      .openCursor(IDBKeyRange.bound([owner, 'product:'], [owner, 'product;'], false, true));
    const kinds: string[] = [];
    transaction.onabort = () => reject(transaction.error);
    transaction.oncomplete = () => resolve(kinds);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const [, kind] = cursor.key as [string, Kind];
      try {
        if (decode(kind, cursor.value).value !== null) kinds.push(kind);
      } catch {
        // The editor reports an incompatible record if the creator opens it.
      }
      cursor.continue();
    };
  });
}


const draftLink = z.strictObject({
  id: z.uuid(),
  label: z.string().max(100),
  url: z.string().max(2048),
});
const identityFields = z.object({
  tagline: z.string().max(100),
  biography: z.string().max(5000),
  socialLinks: z.array(draftLink).max(12),
}).strict();
const identityDraftSchema = z.strictObject({
  version: z.literal(2),
  baseRevision: z.union([z.uuid(), z.null(), z.literal('unknown')]),
  identity: identityFields,
  removedLinks: z.array(z.strictObject({
    link: draftLink, index: z.number().int().min(0).max(11),
  })).max(12),
  legacyAbout: z.array(creatorAboutBlockSchema).max(20).optional(),
}).refine(({ identity, removedLinks }) => {
  const ids = [...identity.socialLinks, ...removedLinks.map(item => item.link)].map(link => link.id.toLowerCase());
  return new Set(ids).size === ids.length;
});

function recoverIdentity(raw: unknown): CreatorIdentityDraft | undefined {
  // Retain usable fields when revision metadata is absent or belongs to the old timestamp scheme.
  if (raw && typeof raw === 'object' && 'version' in raw && raw.version === 2) {
    const recovered = identityDraftSchema.safeParse({ ...raw, baseRevision: 'unknown' });
    return recovered.success ? recovered.data : undefined;
  }
  const envelope = z.object({ version: z.literal(1), content: z.unknown() }).safeParse(raw);
  const old = identityFields.extend({ version: z.literal(1), about: z.array(creatorAboutBlockSchema).max(20) })
    .safeParse(envelope.success ? envelope.data.content : raw);
  if (!old.success) return;
  const { tagline, biography, socialLinks, about } = old.data;
  const upgraded = identityDraftSchema.safeParse({
    version: 2, baseRevision: 'unknown', identity: { tagline, biography, socialLinks }, removedLinks: [],
    ...(about.length && { legacyAbout: about }),
  });
  return upgraded.success ? upgraded.data : undefined;
}

export function stripIdentityLinkCredentials(value: string): string {
  // Preserve the exact destination and its query. Handle incomplete authority input as well.
  return value.replace(/^(\s*(?:(?:https?:)?[/\\]+|https?:)?)[^/\\?#]*@/iu, '$1');
}

function scrubIdentityDraft(draft: CreatorIdentityDraft): CreatorIdentityDraft {
  const clean = (link: CreatorIdentityDraft['identity']['socialLinks'][number]) =>
    ({ ...link, url: stripIdentityLinkCredentials(link.url) });
  return {
    ...draft,
    identity: { ...draft.identity, socialLinks: draft.identity.socialLinks.map(clean) },
    removedLinks: draft.removedLinks.map(item => ({ ...item, link: clean(item.link) })),
  };
}

function scrubAboutDraft(draft: AboutDraft): AboutDraft {
  const scrub = (block: AboutDraft['blocks'][number]) => scrubAboutBlock(block, stripIdentityLinkCredentials);
  return {
    ...draft,
    blocks: draft.blocks.map(scrub),
    removed: draft.removed.map(item => ({ ...item, block: scrub(item.block) })),
  };
}
