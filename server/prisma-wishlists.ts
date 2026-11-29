import { Prisma } from './generated/prisma/client.js';
import type { PrismaClient } from './generated/prisma/client.js';
import { currencies } from '../shared/wishlist.js';
import { normalizePreferenceCategory } from '../shared/product-preferences.js';
import { productPreferenceInput } from './product-preferences.js';
import type { WishlistRepository } from './wishlist.js';
import { getOrCreateProductIdentity, notifyNewProduct } from './catalog-ingestion.js';
import { authorizedOwner, lockOwner, prepareOwner } from './prisma-accounts.js';
import { lockPriceItem, recordObservation } from './prisma-prices.js';
import { attachProductImage, mysqlImageId, newMysqlImageKey, writeProductImage } from './mysql-image-storage.js';

const summary = { id: true, name: true, currency: true } as const;
const item = { id: true, name: true, url: true, priceMinor: true, quantity: true, imageKey: true, sellerName: true } as const;
const privateItem = { ...item, productPreferences: true,
  productIdentity: { select: { recommendation: { select: { category: true, published: true, archivedAt: true } } } },
} as const;
// An empty reference records a deliberate removal without creating an image row.
const removedImage = '';

function mapImage<T extends { imageKey: string | null }>(row: T) {
  return row.imageKey === removedImage ? { ...row, imageKey: null, imageRecoveryDisabled: true as const } : row;
}

function mapSummary<T extends { id: string; name: string; currency: string }>(row: T) {
  const currency = currencies.find((value) => value === row.currency);
  if (!currency) throw new Error('Unsupported stored currency');
  return { ...row, currency };
}

function mapPrivateItem({ productPreferences, productIdentity, ...item }: Prisma.ItemGetPayload<{ select: typeof privateItem }>) {
  const preferences = productPreferences ? productPreferenceInput.safeParse(productPreferences) : undefined;
  const recommendation = productIdentity?.recommendation;
  const category = recommendation?.published && recommendation.archivedAt === null
    ? normalizePreferenceCategory(recommendation.category) : undefined;
  return {
    ...item,
    ...(preferences?.success && { productPreferences: preferences.data }),
    ...(category && { productPreferenceCategory: category }),
  };
}

export function prismaWishlists(db: PrismaClient): WishlistRepository {
  return {
    async list(ownerId) {
      const rows = await db.wishlist.findMany({
        where: { dataOwner: authorizedOwner(ownerId) }, select: summary, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map(mapSummary);
    },
    async find(ownerId, id, options) {
      const where = { id, dataOwner: authorizedOwner(ownerId) };
      const fields = { ...summary, ownerId: true } as const;
      const orderBy: Prisma.ItemOrderByWithRelationInput[] = [{ createdAt: 'asc' }, { id: 'asc' }];
      const row = options?.includeProductPreferences
        ? await db.wishlist.findFirst({ where, select: { ...fields, items: { select: privateItem, orderBy } } })
          .then(list => list && { ...list, items: list.items.map(mapPrivateItem) })
        : await db.wishlist.findFirst({ where, select: { ...fields, items: { select: item, orderBy } } });
      if (!row) return null;
      const { ownerId: scopeId, items, ...rest } = row;
      const missingKeys = options?.includeAttachedImages ? items.filter(entry => entry.imageKey === null).map(entry => entry.id) : [];
      const attachments = missingKeys.length ? await db.productImage.findMany({
        where: { itemId: { in: missingKeys } }, select: { itemId: true },
      }) : [];
      const attached = new Set(attachments.map(({ itemId }) => itemId));
      return { ...mapSummary(rest), items: items.map(entry => ({
        ...mapImage(entry), ...(attached.has(entry.id) && { hasStoredPhoto: true as const }),
      })), ...(scopeId === ownerId ? {} : { scopeId }) };
    },
    async findItemMedia(ownerId, wishlistId, id) {
      const row = await db.item.findFirst({
        where: { id, wishlistId, wishlist: { dataOwner: authorizedOwner(ownerId) } },
        select: { id: true, ownerId: true, url: true, imageKey: true, productImage: { select: { id: true } },
          productIdentity: { select: { canonicalUrl: true } } },
      });
      if (!row) return null;
      return mapImage({ id: row.id, url: row.url, imageKey: row.imageKey, scopeId: row.ownerId,
        storedImageId: row.productImage?.id ?? null, listingUrl: row.productIdentity?.canonicalUrl });
    },
    async recoverItemImage(ownerId, wishlistId, expected, photo) {
      return db.$transaction(async tx => {
        const current = await lockPriceItem(tx, ownerId, wishlistId, expected.id);
        if (!current || current.url !== expected.url) return null;
        const saved = await tx.item.findUniqueOrThrow({ where: { id: expected.id },
          select: { imageKey: true, productIdentityId: true, productImage: { select: { id: true } } } });
        if (saved.imageKey === removedImage) return null;
        if (saved.imageKey !== expected.imageKey) return saved.imageKey;
        const attachedId = saved.productImage?.id;
        if (attachedId !== (expected.storedImageId ?? undefined) || (!attachedId && !photo)) return null;

        const imageKey = attachedId ? `mysql/${attachedId}.jpg` : newMysqlImageKey();
        if (!attachedId && photo) {
          await writeProductImage(tx, imageKey, current.ownerId, photo, expected.id, saved.productIdentityId ?? undefined);
        }
        await tx.item.update({ where: { id: expected.id }, data: { imageKey } });
        return imageKey;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    },
    async create(ownerId, data, guest = true) {
      return db.$transaction(async (tx) => {
        await prepareOwner(tx, ownerId, guest);
        return mapSummary(await tx.wishlist.create({ data: { ownerId, ...data }, select: summary }));
      });
    },
    async rename(ownerId, id, name) {
      return (await db.wishlist.updateMany({ where: { id, dataOwner: authorizedOwner(ownerId) }, data: { name } })).count > 0;
    },
    async remove(ownerId, id) {
      return (await db.wishlist.deleteMany({ where: { id, dataOwner: authorizedOwner(ownerId) } })).count > 0;
    },
    async addItem(ownerId, wishlistId, { priceSource, ...data }, requestId, photo, publicMetadata) {
      const started = performance.now();
      let stage = 'begin';
      try {
        const result = await db.$transaction(async (tx) => {
          stage = 'ownership';
          const list = await tx.wishlist.findFirst({
            where: { id: wishlistId, dataOwner: authorizedOwner(ownerId) },
            select: { ownerId: true, currency: true, dataOwner: { select: { userId: true } } },
          });
          if (!list || !await lockOwner(tx, list.ownerId, ownerId)) return false;
          stage = 'idempotency';
          if (requestId && await tx.item.findUnique({ where: { id: requestId }, select: { id: true } })) return false;
          stage = 'catalog';
          const identity = data.url ? await getOrCreateProductIdentity(tx, publicMetadata?.listingUrl ?? data.url, publicMetadata?.title) : null;
          stage = 'item';
          const created = await tx.item.create({
            data: { ...(requestId && { id: requestId }), ownerId: list.ownerId, wishlistId, ...data, productIdentityId: identity?.id ?? null }, select: { id: true },
          });
          if (data.imageKey && mysqlImageId(data.imageKey)) {
            stage = 'image';
            if (photo) await writeProductImage(tx, data.imageKey, list.ownerId, photo, created.id,
              publicMetadata?.marketplacePhoto ? identity?.id : undefined);
            else await attachProductImage(tx, data.imageKey, ownerId, created.id);
          }
          if (data.priceMinor !== null) {
            stage = 'price';
            // A new item has no observations or target to look up.
            await tx.priceObservation.createMany({ data: [{ ownerId: list.ownerId, wishlistId, itemId: created.id,
              priceMinor: data.priceMinor, currency: list.currency, source: priceSource ?? 'manual',
              marketplaceIdentityId: publicMetadata?.priceCurrency === list.currency ? identity?.id : undefined }] });
          }
          stage = 'notification';
          const registered = Boolean(list.dataOwner.userId);
          if (registered) await notifyNewProduct(tx, identity, created.id);
          stage = 'commit';
          return { identity, registered };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 8_000, timeout: 15_000 });
        if (!result) return false;
        if (!result.registered) await notifyNewProduct(db, result.identity).catch(() => console.error('Product review notification write failed'));
        return true;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError) {
          if (error.code === 'P2003') return false;
          if (error.code === 'P2028') console.error('Product save transaction failed', {
            stage, elapsedMs: Math.round(performance.now() - started),
            reason: /expired transaction/iu.test(error.message) ? 'expired' :
              /unable to start/iu.test(error.message) ? 'start_timeout' : 'unknown',
          });
        }
        throw error;
      }
    },
    async updateItem(ownerId, wishlistId, id, { priceSource, ...data }) {
      const result = await db.$transaction(async (tx) => {
        const current = await lockPriceItem(tx, ownerId, wishlistId, id);
        if (!current) return false;
        const urlChanged = data.url !== current.url;
        const identity = urlChanged && data.url ? await getOrCreateProductIdentity(tx, data.url) : null;
        if (data.imageKey !== undefined) {
          const existing = await tx.productImage.findUnique({ where: { itemId: id }, select: { id: true } });
          const next = data.imageKey && mysqlImageId(data.imageKey);
          if (existing && existing.id !== next) await tx.productImage.delete({ where: { id: existing.id }, select: { id: true } });
          if (next && existing?.id !== next) await attachProductImage(tx, data.imageKey!, ownerId, id);
          if (data.imageKey === null) data.imageKey = removedImage;
        } else if (urlChanged) {
          // A removal applies to the saved listing. A new link can have its own photo.
          await tx.item.updateMany({ where: { id, imageKey: removedImage }, data: { imageKey: null } });
        }
        await tx.item.update({ where: { id }, data: { ...data, ...(urlChanged && { productIdentityId: identity?.id ?? null }) } });
        if (data.priceMinor !== null && data.priceMinor !== current.priceMinor) {
          await recordObservation(tx, { ownerId: current.ownerId, wishlistId, itemId: id },
            data.priceMinor, current.wishlist.currency, priceSource ?? 'manual');
        }
        return { identity };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
      if (!result) return false;
      await notifyNewProduct(db, result.identity).catch(() => console.error('Product notification write failed'));
      return true;
    },
    async updateProductPreferences(ownerId, wishlistId, id, preferences) {
      return db.$transaction(async tx => {
        if (!await lockPriceItem(tx, ownerId, wishlistId, id)) return false;
        await tx.item.update({ where: { id }, data: {
          productPreferences: preferences, productPreferencesUpdatedAt: new Date(),
        }, select: { id: true } });
        return true;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    },
    async removeItem(ownerId, wishlistId, id) {
      return (await db.item.deleteMany({ where: { wishlistId, id, wishlist: { dataOwner: authorizedOwner(ownerId) } } })).count > 0;
    },
  };
}
