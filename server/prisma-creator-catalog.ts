import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { creatorIdentity, emptyCreatorWebsiteContent } from '../shared/creator-website.js';
import type { CreatorIdentity, CreatorWebsiteContent } from '../shared/creator-website.js';
import { validateCreatorWebsiteContent } from '../shared/creator-content-validation.js';
import { validateDesign } from '../shared/creator-design.js';
import type { CreatorCollectionInput, CreatorProductInput } from '../shared/creator-catalog.js';
import { affiliateDestination } from '../shared/creator-product-entry.js';
import type { PrismaClient } from './generated/prisma/client.js';
import { Prisma } from './generated/prisma/client.js';

const productFields = {
  id: true, title: true, url: true, description: true, category: true, priceMinor: true,
  currency: true, hasPhoto: true, color: true, productType: true,
} as const;
const orderBy = [{ createdAt: 'desc' }, { id: 'asc' }] as const;
const collectionFields = {
  id: true, name: true, description: true, published: true, revision: true, coverProductId: true,
  products: { orderBy: [{ position: 'asc' }, { productId: 'asc' }], select: { productId: true } },
} satisfies Prisma.CreatorCollectionSelect;

const draftSelect = {
  name: true, handle: true, publicationVersion: true, publishedName: true,
  publishedDesign: true, publishedContentRevision: true,
  page: { select: { design: true, contentRevision: true } },
  products: { orderBy: [...orderBy], select: {
    ...productFields, published: true, featured: true, editRevision: true, createdAt: true, publishedData: true,
  } },
  collections: { orderBy: [...orderBy], select: { ...collectionFields, publishedData: true } },
} satisfies Prisma.CreatorProfileSelect;

type Draft = Prisma.CreatorProfileGetPayload<{ select: typeof draftSelect }>;
type PublishedProduct = Prisma.CreatorProductGetPayload<{ select: typeof productFields }> & {
  featured: boolean | number;
  editRevision: number;
};
type PublishedCollection = Pick<CreatorCollectionInput, 'name' | 'description' | 'coverProductId'> & {
  id: string;
  revision: number;
  members: Record<string, number>;
};

function publicationRevision(draft: Draft) {
  return createHash('sha256').update(JSON.stringify([
    draft.handle, draft.publicationVersion, draft.name, validateDesign(draft.page?.design), draft.page?.contentRevision ?? null,
    draft.products.filter(item => item.published).map(item => [item.id, item.createdAt, item.editRevision]),
    draft.collections.filter(item => item.published).map(item => [item.id, item.revision]),
  ])).digest('hex');
}

function hasUnpublishedChanges(draft: Draft) {
  return draft.publishedDesign !== null && (
    draft.publishedName !== draft.name ||
    !isDeepStrictEqual(validateDesign(draft.publishedDesign), validateDesign(draft.page?.design)) ||
    draft.publishedContentRevision !== (draft.page?.contentRevision ?? null) ||
    draft.products.some(item => item.published && (item.publishedData as PublishedProduct | null)?.editRevision !== item.editRevision) ||
    draft.collections.some(item => item.published && (item.publishedData as PublishedCollection | null)?.revision !== item.revision)
  );
}

const consistentRead = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };
// TiDB repeatable reads can predate a lock wait. Read the committed draft after
// acquiring the creator lock, which serializes every storefront write.
const lockedWrite = { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted };
const revokedProduct = { published: false, publishedData: Prisma.DbNull, publishedPhoto: null } as const;

async function lockCatalog(tx: Prisma.TransactionClient, profileId: string) {
  const [profile] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM CreatorProfile WHERE id = ${profileId} FOR UPDATE
  `;
  return profile;
}

async function lockProfile(tx: Prisma.TransactionClient, userId: string, profileId: string) {
  const [profile] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM CreatorProfile WHERE id = ${profileId} AND userId = ${userId} FOR UPDATE
  `;
  return profile;
}

export function prismaCreatorCatalog(db: PrismaClient) {
  return {
    profile(userId: string) {
      return db.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
    },
    async catalog(userId: string) {
      const draft = await db.$transaction(tx => tx.creatorProfile.findUnique({ where: { userId }, select: draftSelect }), consistentRead);
      if (!draft) return null;
      const { products, collections, publicationVersion: _version, publishedName: _publishedName, ...profile } = draft;
      return {
        ...profile, publicationRevision: publicationRevision(draft), hasUnpublishedChanges: hasUnpublishedChanges(draft),
        products: products.map(({ publishedData, ...item }) => ({ ...item, live: draft.publishedDesign !== null && item.published && publishedData !== null })),
        collections: collections.map(({ publishedData: _snapshot, ...item }) => item),
      };
    },
    content(userId: string, profileId: string) {
      return db.creatorProfile.findUnique({
        where: { userId, id: profileId },
        select: {
          page: { select: { content: true, contentRevision: true } },
        },
      });
    },
    async saveContent(userId: string, profileId: string, patch: CreatorIdentity | Pick<CreatorWebsiteContent, 'about'>, expected: string | null) {
      return db.$transaction(async tx => {
        const profile = await lockProfile(tx, userId, profileId);
        if (!profile) return 'missing';
        const page = await tx.creatorPage.findUnique({
          where: { profileId: profile.id },
          select: { content: true, contentRevision: true },
        });
        const currentRevision = page?.contentRevision ?? null;
        const current = validateCreatorWebsiteContent(page?.content ?? emptyCreatorWebsiteContent());
        if (!current.success) return 'invalid';
        // An identical retry can confirm a lost response without changing any saved data.
        const section = 'about' in patch ? { about: current.data.about } : creatorIdentity(current.data);
        if (isDeepStrictEqual(section, patch)) return { revision: currentRevision };
        if (currentRevision !== expected) return 'conflict';
        const next = validateCreatorWebsiteContent({ ...current.data, ...patch });
        if (!next.success) return 'invalid';
        const revision = randomUUID();
        await tx.creatorPage.upsert({
          where: { profileId: profile.id },
          create: {
            profileId: profile.id,
            design: validateDesign(undefined),
            content: next.data,
            contentRevision: revision,
          },
          update: { content: next.data, contentRevision: revision },
        });
        return { revision };
      }, lockedWrite);
    },
    async storefront(handle: string) {
      const live = await db.$transaction(tx => tx.creatorProfile.findUnique({
        where: { handle, publishedName: { not: null }, publishedDesign: { not: Prisma.DbNull } },
        select: { publishedName: true, publishedDesign: true, publishedContent: true,
          products: { where: { published: true, publishedData: { not: Prisma.DbNull } }, orderBy: [...orderBy], select: { publishedData: true } },
          collections: { where: { published: true, publishedData: { not: Prisma.DbNull } }, orderBy: [...orderBy], select: { publishedData: true } } },
      }), consistentRead);
      if (live?.publishedName == null) return null;
      const { publishedDesign, publishedContent } = live;
      return {
        name: live.publishedName, publishedDesign, publishedContent,
        products: live.products.map(row => {
          const { editRevision: _revision, hasPhoto, featured, ...item } = row.publishedData as PublishedProduct;
          return { ...item, hasPhoto: Boolean(hasPhoto), featured: Boolean(featured) };
        }),
        collections: live.collections.map(row => {
          const { revision: _revision, members, ...item } = row.publishedData as PublishedCollection;
          const products = Object.keys(members).sort((a, b) => members[a]! - members[b]! || a.localeCompare(b))
            .map(productId => ({ productId }));
          return { ...item, products };
        }),
      };
    },
    product(profileId: string, id: string) {
      return db.creatorProduct.findUnique({ where: { id, profileId }, select: {
        ...productFields, published: true, featured: true, editRevision: true, createdAt: true,
        collectionEntries: { select: { collectionId: true } },
      } });
    },
    async save(profileId: string, id: string, input: CreatorProductInput, photo: Buffer | null | undefined, edit: boolean,
      expected?: number, memberships?: string[]) {
      const data = { ...input, ...(photo !== undefined && {
        photo: photo ? Uint8Array.from(photo) : null, hasPhoto: photo !== null,
      }) };
      return db.$transaction(async tx => {
        if (!await lockCatalog(tx, profileId)) return 'missing';
        let created = false;
        if (!edit) {
          const inserted = await tx.creatorProduct.createMany({ data: { id, profileId, ...data }, skipDuplicates: true });
          created = Boolean(inserted.count);
          if (created && !memberships) return { revision: 0 };
        }
        if (edit) {
          const [row] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM CreatorProduct WHERE id = ${id} AND profileId = ${profileId} FOR UPDATE
          `;
          if (!row) return 'missing';
        }
        const previous = await tx.creatorProduct.findUnique({ where: { id, profileId }, select: {
          ...productFields, featured: true, editRevision: true, photo: true,
          collectionEntries: memberships ? { select: { collectionId: true } } : false,
        } });
        if (!previous) return 'missing';
        const sameFields = (Object.keys(input) as Array<keyof CreatorProductInput>).every(key => input[key] === previous[key]);
        const samePhoto = edit && photo === undefined || (previous.photo ? Boolean(photo?.equals(previous.photo)) : !photo);
        const currentIds = previous.collectionEntries?.map(row => row.collectionId) ?? [];
        const added = memberships?.filter(id => !currentIds.includes(id)) ?? [];
        const removed = memberships ? currentIds.filter(id => !memberships.includes(id)) : [];
        if (!created && sameFields && samePhoto && !added.length && !removed.length) return { revision: previous.editRevision };
        if (!created && (!edit || expected !== undefined && previous.editRevision !== expected)) return 'conflict';
        if (added.length) {
          const collections = await tx.creatorCollection.findMany({ where: { id: { in: added }, profileId },
            select: { id: true, _count: { select: { products: true } }, products: { orderBy: { position: 'desc' }, take: 1, select: { position: true } } } });
          const error = collections.length !== added.length ? 'missing_collection'
            : collections.some(collection => collection._count.products >= 100) ? 'collection_limit' : null;
          if (error) {
            if (created) await tx.creatorProduct.delete({ where: { id } });
            return error;
          }
          await tx.creatorCollectionProduct.createMany({ data: collections.map(collection => ({
            collectionId: collection.id, productId: id, position: (collection.products[0]?.position ?? -1) + 1,
          })) });
        }
        if (removed.length) {
          await tx.creatorCollectionProduct.deleteMany({ where: { collectionId: { in: removed }, productId: id } });
          await tx.creatorCollection.updateMany({ where: { id: { in: removed }, profileId, coverProductId: id }, data: { coverProductId: null } });
        }
        if (added.length || removed.length) await tx.creatorCollection.updateMany({
          where: { id: { in: [...added, ...removed] }, profileId }, data: { revision: { increment: 1 } },
        });
        if (created) return { revision: 0 };
        const updated = await tx.creatorProduct.update({ where: { id }, data: {
          ...data, ...(photo === null && revokedProduct), editRevision: { increment: 1 },
        }, select: { editRevision: true } });
        return { revision: updated.editRevision };
      }, lockedWrite);
    },
    async renameStorefront(userId: string, profileId: string, name: string) {
      return (await db.creatorProfile.updateMany({ where: { userId, id: profileId }, data: { name } })).count === 1;
    },
    async productPublication(profileId: string, ids: string[], published: boolean) {
      return db.$transaction(async tx => {
        if (!await lockCatalog(tx, profileId)) return 'missing';
        const rows = await tx.$queryRaw<{ id: string; title: string; url: string; hasPhoto: boolean; published: boolean }[]>`
          SELECT id, title, url, hasPhoto, published FROM CreatorProduct WHERE profileId = ${profileId} AND id IN (${Prisma.join(ids)})
          ORDER BY id FOR UPDATE
        `;
        if (rows.length !== ids.length) return 'missing';
        if (published && rows.some(row => !row.published && (!row.hasPhoto || !row.title.trim() || !affiliateDestination(row.url)))) {
          return 'incomplete';
        }
        await tx.creatorProduct.updateMany({ where: { id: { in: ids }, profileId, published: !published },
          data: { ...(published ? { published } : revokedProduct), editRevision: { increment: 1 } } });
        return 'saved';
      }, lockedWrite);
    },
    async saveCollection(profileId: string, id: string, input: CreatorCollectionInput, expected: number | null) {
      return db.$transaction(async tx => {
        if (!await lockCatalog(tx, profileId)) return 'missing';
        const previous = await tx.creatorCollection.findUnique({ where: { id }, select: { ...collectionFields, profileId: true } });
        if (previous && previous.profileId !== profileId) return 'missing';
        const { productIds, ...fields } = input;
        if (previous) {
          const { profileId: _owner, id: _id, revision, products, ...current } = previous;
          if (isDeepStrictEqual({ ...current, productIds: products.map(row => row.productId) }, input)) return { revision };
          if (expected !== revision) return 'conflict';
        } else if (expected !== null) return 'missing';
        if (productIds.length) {
          const owned = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM CreatorProduct WHERE profileId = ${profileId} AND id IN (${Prisma.join(productIds)}) ORDER BY id FOR UPDATE
          `;
          if (owned.length !== productIds.length) return 'missing_product';
        }
        let revision = 0;
        if (previous) {
          const updated = await tx.creatorCollection.update({ where: { id, profileId }, data: {
            ...fields, ...(!fields.published && { publishedData: Prisma.DbNull }), revision: { increment: 1 },
          },
            select: { revision: true } });
          revision = updated.revision;
        } else {
          const created = await tx.creatorCollection.createMany({ data: { id, profileId, ...fields }, skipDuplicates: true });
          if (!created.count) return 'missing';
        }
        await tx.creatorCollectionProduct.deleteMany({ where: { collectionId: id } });
        if (productIds.length) await tx.creatorCollectionProduct.createMany({
          data: productIds.map((productId, position) => ({ collectionId: id, productId, position })),
        });
        const prior = previous?.products.map(row => row.productId) ?? [];
        const changed = [...prior.filter(id => !productIds.includes(id)), ...productIds.filter(id => !prior.includes(id))];
        if (changed.length) await tx.creatorProduct.updateMany({ where: { id: { in: changed }, profileId }, data: { editRevision: { increment: 1 } } });
        return { revision };
      }, lockedWrite);
    },
    async changeCollectionProducts(profileId: string, id: string, ids: string[], remove: boolean) {
      return db.$transaction(async tx => {
        if (!await lockCatalog(tx, profileId)) return 'missing';
        const collection = await tx.creatorCollection.findUnique({ where: { id, profileId }, select: collectionFields });
        if (!collection) return 'missing';
        const rows = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM CreatorProduct WHERE profileId = ${profileId} AND id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE
        `;
        if (rows.length !== ids.length) return 'missing';
        const prior = collection.products.map(row => row.productId);
        const next = remove ? prior.filter(id => !ids.includes(id)) : [...new Set([...prior, ...ids])];
        if (next.length > 100) return 'limit';
        if (isDeepStrictEqual(prior, next)) return 'saved';
        await tx.creatorCollectionProduct.deleteMany({ where: { collectionId: id } });
        if (next.length) await tx.creatorCollectionProduct.createMany({
          data: next.map((productId, position) => ({ collectionId: id, productId, position })),
        });
        await tx.creatorCollection.update({ where: { id }, data: {
          revision: { increment: 1 },
          ...(collection.coverProductId && !next.includes(collection.coverProductId) && { coverProductId: null }),
        } });
        const changed = [...prior.filter(id => !next.includes(id)), ...next.filter(id => !prior.includes(id))];
        await tx.creatorProduct.updateMany({ where: { id: { in: changed }, profileId }, data: { editRevision: { increment: 1 } } });
        return 'saved';
      }, lockedWrite);
    },
    async removeCollection(profileId: string, id: string, revision: number) {
      return db.$transaction(async tx => {
        if (!await lockCatalog(tx, profileId)) return false;
        const collection = await tx.creatorCollection.findUnique({ where: { id, profileId, revision }, select: collectionFields });
        if (!collection) return false;
        await tx.creatorProduct.updateMany({ where: { profileId, id: { in: collection.products.map(row => row.productId) } },
          data: { editRevision: { increment: 1 } } });
        await tx.creatorCollection.delete({ where: { id } });
        return true;
      }, lockedWrite);
    },
    async remove(profileId: string, id: string) {
      return db.$transaction(async tx => {
        if (!await lockCatalog(tx, profileId)) return false;
        const product = await tx.creatorProduct.findUnique({ where: { id, profileId }, select: {
          collectionEntries: { select: { collectionId: true } },
          collectionCovers: { select: { id: true } },
        } });
        if (!product) return false;
        const affected = [...product.collectionEntries.map(row => row.collectionId), ...product.collectionCovers.map(row => row.id)];
        if (affected.length) await tx.creatorCollection.updateMany({
          where: { id: { in: affected }, profileId }, data: { revision: { increment: 1 } },
        });
        await tx.creatorProduct.delete({ where: { id, profileId } });
        return true;
      }, lockedWrite);
    },
    async storefrontPublication(userId: string, profileId: string, published: boolean, expected: string, expectedContent?: string | null) {
      return db.$transaction(async tx => {
        const profile = await lockProfile(tx, userId, profileId);
        if (!profile) return 'missing';
        const draft = await tx.creatorProfile.findUniqueOrThrow({ where: { id: profileId }, select: draftSelect });
        if (publicationRevision(draft) !== expected) return 'conflict';
        const publicationVersion = randomUUID();
        if (!published) {
          await tx.creatorProfile.update({ where: { id: profile.id }, data: {
            publishedDesign: Prisma.DbNull, publishedContent: Prisma.DbNull, publishedContentRevision: null, publicationVersion,
          } });
          return 'saved';
        }
        const page = await tx.creatorPage.findUnique({
          where: { profileId }, select: { design: true, content: true, contentRevision: true },
        });
        const revision = page?.contentRevision ?? null;
        if (expectedContent !== undefined && revision !== expectedContent) return 'conflict';
        const content = page?.content == null ? null : validateCreatorWebsiteContent(page.content);
        if ((content && !content.success) || (revision !== null && !content)) return 'invalid';
        if (!content && await tx.creatorProfile.count({
          where: { id: profileId, publishedContent: { not: Prisma.DbNull } },
        })) return 'invalid';
        await tx.$executeRaw`
          UPDATE CreatorProduct p
          SET p.publishedPhoto = p.photo,
              p.publishedData = JSON_OBJECT(
                'id', p.id, 'title', p.title, 'url', p.url, 'description', p.description,
                'category', p.category, 'priceMinor', p.priceMinor, 'currency', p.currency,
                'hasPhoto', p.hasPhoto, 'color', p.color, 'productType', p.productType,
                'featured', p.featured, 'editRevision', p.editRevision
              )
          WHERE p.profileId = ${profileId} AND p.published = 1
            AND (p.publishedData IS NULL OR CAST(JSON_UNQUOTE(JSON_EXTRACT(p.publishedData, '$.editRevision')) AS UNSIGNED) <> p.editRevision)
        `;
        await tx.$executeRaw`
          UPDATE CreatorCollection c
          SET c.publishedData = JSON_OBJECT(
            'id', c.id, 'name', c.name, 'description', c.description,
            'coverProductId', c.coverProductId, 'revision', c.revision,
            'members', JSON_EXTRACT(COALESCE((
              SELECT JSON_OBJECTAGG(cp.productId, cp.position)
              FROM CreatorCollectionProduct cp
              JOIN CreatorProduct p ON p.id = cp.productId
              WHERE cp.collectionId = c.id AND p.profileId = ${profileId} AND p.published = 1
            ), '{}'), '$')
          )
          WHERE c.profileId = ${profileId} AND c.published = 1
        `;
        await tx.creatorProfile.update({ where: { id: profile.id }, data: {
          publishedDesign: validateDesign(page?.design), publishedName: draft.name, publicationVersion,
          ...(content && { publishedContent: content.data, publishedContentRevision: revision }),
        } });
        return 'saved';
      }, lockedWrite);
    },
    privatePhoto(userId: string, id: string) {
      return db.creatorProduct.findFirst({ where: { id, profile: { userId } }, select: { photo: true } });
    },
    publicPhoto(handle: string, id: string) {
      return db.creatorProduct.findFirst({
        where: { id, published: true, publishedData: { not: Prisma.DbNull },
          profile: { handle, publishedName: { not: null }, publishedDesign: { not: Prisma.DbNull } } }, select: { publishedPhoto: true },
      });
    },
  };
}

export type CreatorCatalogRepository = ReturnType<typeof prismaCreatorCatalog>;
