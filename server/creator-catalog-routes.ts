import { Router, json } from 'express';
import type { Request, Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { creatorIdentitySchema, validateCreatorWebsiteContent } from '../shared/creator-content-validation.js';
import { aboutBlocksSchema } from '../shared/creator-blocks.js';
import { creatorIdentity, emptyCreatorWebsiteContent } from '../shared/creator-website.js';
import type { CreatorAboutBlock } from '../shared/creator-website.js';
import { validateDesign } from '../shared/creator-design.js';
import { safeImportUrl, productMerchant } from '../shared/product-import.js';
import { affiliateDestination } from '../shared/creator-product-entry.js';
import { currencies } from '../shared/wishlist.js';
import { boundedJpeg, downloadMarketplaceImage, downloadTokopediaImage } from './tokopedia-metadata.js';
import { compressProductImage } from './product-image-jpeg.js';
import type { CreatorCatalogRepository } from './prisma-creator-catalog.js';
import type { previewProductMetadata } from './product-preview.js';
import type { createProductMedia } from './product-media.js';

export type CreatorMedia = {
  lookupMetadata?: typeof previewProductMetadata;
  marketplaceImageRequest?: Parameters<typeof downloadMarketplaceImage>[2];
  productMedia: ReturnType<typeof createProductMedia>;
  verifyShopeeImage?: (owner: string, listing: string, product: string, image: string, proof: string) => boolean;
};

const catalogPath = '/creator/catalog';
const publicPath = '/creator/storefront';
const productPath = catalogPath + '/products/:id';
const collectionPath = catalogPath + '/collections/:id';
const uuid = z.uuid().transform(value => value.toLowerCase());
const publication = z.strictObject({ published: z.boolean() });
const revision = z.number().int().min(0).max(2147483647);
const productIds = (maximum: number) => z.array(uuid).max(maximum)
  .refine(ids => new Set(ids.map(id => id.toLowerCase())).size === ids.length);
const product = z.strictObject({
  title: z.string().trim().min(1).max(160),
  url: z.string().trim().max(2048).refine(value => Boolean(affiliateDestination(value)), 'Enter a valid HTTPS affiliate link.'),
  description: z.string().trim().max(1000),
  category: z.string().trim().max(60),
  color: z.string().trim().max(60).transform(value => value || null).nullish(),
  productType: z.string().trim().max(60).transform(value => value || null).nullish(),
  priceMinor: z.number().int().min(0).max(2147483647).nullish(),
  currency: z.enum(currencies).nullish(),
  photo: z.base64().max(260000).nullable().optional(),
  featured: z.boolean().optional(),
  revision: revision.optional(),
  collectionIds: productIds(30).optional(),
}).refine(input => (input.priceMinor == null) === (input.currency == null), {
  path: ['priceMinor'], message: 'Enter a price and choose its currency.',
});

function missing(res: Response) {
  return res.status(404).json({ code: 'creator_resource_not_found', error: 'This creator resource could not be found.' });
}
function invalid(res: Response, error: z.ZodError) {
  return res.status(400).json({ code: 'invalid_product', error: 'Check the product details.', fields: error.flatten().fieldErrors });
}

export function creatorCatalogRoutes(
  repository: CreatorCatalogRepository,
  session: (req: Request) => Promise<{ userId: string } | null>,
  media?: CreatorMedia,
) {
  const router = Router();
  const imageLimit = rateLimit({ windowMs: 60_000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many photo requests. Try again shortly.' } });
  router.use(catalogPath, async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const current = await session(req);
    if (!current) return res.status(401).json({ error: 'Sign in to continue.' });
    const profile = await repository.profile(current.userId);
    if (!profile) return res.status(403).json({ error: 'Create a Creator profile first.' });
    if (req.query.creatorProfileId !== undefined && req.query.creatorProfileId !== profile.id) {
      return res.status(403).json({ error: 'Sign in to continue.' });
    }
    res.locals.creator = { userId: current.userId, profileId: profile.id };
    next();
  });

  router.get(catalogPath, async (_req, res) => {
    const catalog = await repository.catalog(res.locals.creator.userId);
    if (!catalog) return missing(res);
    const { products, collections, publishedDesign, page, ...profile } = catalog;
    res.json({ ...profile, publishedDesign: publishedDesign ? validateDesign(publishedDesign) : null,
      contentRevision: page?.contentRevision ?? null,
      products: products.map(({ hasPhoto, ...item }) => ({ ...item,
        image: hasPhoto ? '/api/account' + catalogPath + '/products/' + item.id + '/photo' : null,
      })),
      collections: collections.map(({ products, ...collection }) => ({
        ...collection, productIds: products.map(row => row.productId),
      })),
    });
  });
  const productJson = json({ limit: '275kb', inflate: false });
  async function save(req: Request, res: Response) {
    const input = product.safeParse(req.body);
    if (!input.success) return invalid(res, input.error);
    const { priceMinor, currency, photo, revision: expected, collectionIds, ...fields } = input.data;
    const bytes = photo == null ? photo : Buffer.from(photo, 'base64');
    if (bytes && (!boundedJpeg(bytes) || bytes.length > 195000)) {
      return res.status(400).json({ error: 'Choose a valid JPEG photo.' });
    }
    const result = await repository.save(res.locals.creator.profileId, uuid.parse(req.params.id), {
      ...fields, priceMinor: priceMinor ?? null, currency: currency ?? null,
    }, bytes, req.method === 'PATCH', expected, collectionIds);
    if (result === 'missing') return missing(res);
    if (result === 'conflict') return res.status(409).json({ code: 'creator_product_conflict', error: 'This product changed. Review the current product before saving.' });
    if (result === 'missing_collection') return res.status(422).json({ error: 'A selected collection is no longer available.' });
    if (result === 'collection_limit') return res.status(422).json({ error: 'A selected collection already has 100 products.' });
    res.json({ saved: true, revision: result.revision });
  }
  router.put(productPath, productJson, save);
  router.patch(productPath, productJson, save);
  router.get(productPath, async (req, res) => {
    const item = await repository.product(res.locals.creator.profileId, uuid.parse(req.params.id));
    if (!item) return missing(res);
    const { hasPhoto, collectionEntries, ...product } = item;
    res.json({ ...product, collectionIds: collectionEntries.map(row => row.collectionId),
      image: hasPhoto ? '/api/account' + catalogPath + '/products/' + product.id + '/photo' : null });
  });
  async function publishProducts(res: Response, ids: string[], published: boolean) {
    const result = await repository.productPublication(res.locals.creator.profileId, ids, published);
    if (result === 'missing') return missing(res);
    if (result === 'incomplete') return res.status(422).json({
      code: 'creator_product_incomplete', error: 'Each product needs a name, photo, and HTTPS affiliate link before publishing.',
    });
    res.sendStatus(204);
  }
  router.post(catalogPath + '/bulk-publication', async (req, res) => {
    const { ids, published } = z.strictObject({
      ids: productIds(50).refine(ids => ids.length > 0),
      published: z.boolean(),
    }).parse(req.body);
    return publishProducts(res, ids, published);
  });
  router.put(productPath + '/publication', async (req, res) => {
    return publishProducts(res, [uuid.parse(req.params.id)], publication.parse(req.body).published);
  });
  router.delete(productPath, async (req, res) => {
    if (!await repository.remove(res.locals.creator.profileId, uuid.parse(req.params.id))) return missing(res);
    res.sendStatus(204);
  });
  router.put(collectionPath, async (req, res) => {
    const { revision: expected, ...input } = z.strictObject({
      revision: revision.nullable(), name: z.string().trim().min(1).max(100), description: z.string().trim().max(500),
      published: z.boolean(), coverProductId: uuid.nullable(), productIds: productIds(100),
    }).refine(value => !value.coverProductId || value.productIds.includes(value.coverProductId)).parse(req.body);
    const result = await repository.saveCollection(res.locals.creator.profileId, uuid.parse(req.params.id), input, expected);
    if (result === 'missing') return missing(res);
    if (result === 'missing_product') return res.status(422).json({ error: 'A selected product is no longer available.' });
    if (result === 'conflict') return res.status(409).json({ error: 'This collection changed. Reopen it to review the latest version.' });
    res.json(result);
  });
  router.post(collectionPath + '/products', async (req, res) => {
    const { ids, action } = z.strictObject({
      ids: productIds(50).refine(ids => ids.length > 0), action: z.enum(['add', 'remove']),
    }).parse(req.body);
    const result = await repository.changeCollectionProducts(res.locals.creator.profileId, uuid.parse(req.params.id), ids, action === 'remove');
    if (result === 'missing') return missing(res);
    if (result === 'limit') return res.status(422).json({ error: 'A collection can contain up to 100 products.' });
    res.sendStatus(204);
  });
  router.delete(collectionPath, async (req, res) => {
    const expected = z.strictObject({ revision }).parse(req.body).revision;
    if (!await repository.removeCollection(res.locals.creator.profileId, uuid.parse(req.params.id), expected)) {
      return res.status(409).json({ error: 'This collection changed or is no longer available.' });
    }
    res.sendStatus(204);
  });
  router.put(catalogPath + '/publication', async (req, res) => {
    const { published, publicationRevision, contentRevision } = publication.extend({
      publicationRevision: z.string().regex(/^[a-f0-9]{64}$/u), contentRevision: uuid.nullable().optional(),
    }).parse(req.body);
    const { userId, profileId } = res.locals.creator;
    const result = await repository.storefrontPublication(userId, profileId, published, publicationRevision, contentRevision);
    if (result === 'missing') return missing(res);
    if (result === 'conflict') return res.status(409).json({
      code: 'creator_publication_conflict', error: 'The storefront changed. Review the saved changes and try again.',
    });
    if (result === 'invalid') return res.status(422).json({
      code: 'invalid_creator_content', error: 'Check your website content before publishing.',
    });
    res.sendStatus(204);
  });

  router.get(productPath + '/photo', async (req, res) => {
    const image = await repository.privatePhoto(res.locals.creator.userId, uuid.parse(req.params.id));
    if (!image?.photo) return missing(res);
    res.type('image/jpeg').send(Buffer.from(image.photo));
  });
  router.get(catalogPath + '/content', async (_req, res) => {
    const { userId, profileId } = res.locals.creator;
    const result = await repository.content(userId, profileId);
    if (!result) return missing(res);
    const parsed = validateCreatorWebsiteContent(
      result.page?.content ?? emptyCreatorWebsiteContent()
    );
    if (!parsed.success) {
      return res.status(500).json({ error: 'Creator content could not be loaded.' });
    }
    res.set('Cache-Control', 'no-store');
    res.json({
      content: parsed.data,
      revision: result.page?.contentRevision ?? null,
    });
  });

  router.put(catalogPath + '/content', json({ limit: '160kb', inflate: false }), async (req, res) => {
    const envelope = z.union([z.strictObject({
      revision: uuid.nullable(),
      content: z.unknown(),
    }), z.strictObject({
      revision: uuid.nullable(),
      about: aboutBlocksSchema,
    })]).safeParse(req.body);

    if (!envelope.success) {
      return res.status(400).json({ error: 'Invalid content request.' });
    }

    let patch;
    if ('about' in envelope.data) patch = { about: envelope.data.about };
    else {
      const fields = creatorIdentitySchema.safeParse(envelope.data.content);
      // Older clients can send the entire website when saving identity.
      const legacy = fields.success ? null : validateCreatorWebsiteContent(envelope.data.content);
      patch = fields.success ? fields.data : legacy?.success ? creatorIdentity(legacy.data) : null;
    }
    if (!patch) {
      return res.status(400).json({ error: 'Check your website content.' });
    }

    const result = await repository.saveContent(
      res.locals.creator.userId,
      res.locals.creator.profileId,
      patch,
      envelope.data.revision,
    );

    if (result === 'missing') return missing(res);
    if (result === 'invalid') return res.status(422).json({ error: 'Check your saved website content.' });
    if (result === 'conflict') {
      return res.status(409).json({
        code: 'creator_content_conflict',
        error: 'Content has changed. Reload before saving.',
      });
    }

    res.json(result);
  });

  router.patch(catalogPath + '/settings', async (req, res) => {
    const { name } = z.strictObject({ name: z.string().trim().min(1).max(100)
      .refine(value => !/[\p{Cc}\p{Cf}]/u.test(value), 'Enter a valid storefront name.') }).parse(req.body);
    const { userId, profileId } = res.locals.creator;
    if (!await repository.renameStorefront(userId, profileId, name)) return missing(res);
    res.sendStatus(204);
  });
  router.post(catalogPath + '/import-photo', imageLimit, async (req, res) => {
    const { url: value, productUrl, imageUrl, proof } = z.strictObject({ url: z.string().max(2048),
      productUrl: z.string().max(2048).optional(), imageUrl: z.string().max(2048).optional(),
      proof: z.string().max(80).optional() }).parse(req.body);
    const url = safeImportUrl(value);
    let bytes: Buffer | null = null;
    if (url && media) {
      const merchant = productMerchant(url.hostname);
      const proofProvided = productUrl !== undefined || imageUrl !== undefined || proof !== undefined;
      if (merchant === 'shopee' && proofProvided) {
        const valid = productUrl && imageUrl && proof && media.verifyShopeeImage?.(
          res.locals.creator.userId, url.href, productUrl, imageUrl, proof);
        if (!valid) return res.status(422).json({ error: 'The previewed store photo expired. Import the product again.' });
        bytes = await downloadMarketplaceImage('shopee', imageUrl, media.marketplaceImageRequest);
        if (bytes) bytes = await compressProductImage(bytes, true);
      } else if ((merchant === 'tokopedia' || merchant === 'shopee') && media.lookupMetadata) {
        const result = await media.lookupMetadata(url).catch(() => null);
        if (result?.image) bytes = merchant === 'shopee'
          ? await downloadMarketplaceImage('shopee', result.image, media.marketplaceImageRequest)
          : await downloadTokopediaImage(result.image);
        if (bytes && merchant === 'shopee') bytes = await compressProductImage(bytes, true);
      }
      if (!bytes && merchant === 'ikea') {
        const thumbnail = await media.productMedia(url.href);
        if (thumbnail?.type === 'image/jpeg' && thumbnail.bytes.length <= 195000) bytes = thumbnail.bytes;
      }
    }
    if (!bytes || !boundedJpeg(bytes)) return res.status(422).json({ error: 'The store photo could not be saved. You can upload your own.' });
    res.type('image/jpeg').send(bytes);
  });

  router.get(publicPath + '/:handle', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const handle = uuid.safeParse(req.params.handle);
    if (!handle.success) return missing(res);
    const storefront = await repository.storefront(handle.data);
    if (!storefront) return missing(res);
    const content = validateCreatorWebsiteContent(storefront.publishedContent);
    const products = storefront.products.map(({ hasPhoto, featured, ...item }) => ({
      ...item, ...(featured && { featured }),
      image: hasPhoto ? '/api/account' + publicPath + '/' + handle.data + '/products/' + item.id + '/photo' : null,
    }));
    const available = new Map(products.map(product => [product.id, product]));
    const collections = storefront.collections.flatMap(({ id, name, description, products: members, coverProductId }) => {
      const productIds = members.map(row => row.productId).filter(id => available.has(id));
      const featuredCover = coverProductId && productIds.includes(coverProductId) ? available.get(coverProductId)?.image : null;
      const cover = featuredCover || productIds.map(id => available.get(id)?.image).find(Boolean) || null;
      return productIds.length ? [{ id, name, description, productIds, cover }] : [];
    });
    res.json({ name: storefront.name, design: validateDesign(storefront.publishedDesign),
      ...(content.success ? {
        tagline: content.data.tagline,
        biography: content.data.biography,
        socialLinks: content.data.socialLinks,
        about: content.data.about.flatMap<CreatorAboutBlock>(block => {
          if ('hidden' in block && block.hidden) return [];
          if (block.type !== 'featured') return [block];
          return [{ ...block, productIds: block.productIds.filter(id => available.has(id)) }];
        }),
      } : {}),
      products, ...(collections.length > 0 && { collections }),
    });
  });
  router.get(publicPath + '/:handle/products/:id/photo', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const handle = uuid.safeParse(req.params.handle);
    const id = uuid.safeParse(req.params.id);
    if (!handle.success || !id.success) return missing(res);
    const image = await repository.publicPhoto(handle.data, id.data);
    if (!image?.publishedPhoto) return missing(res);
    res.type('image/jpeg').send(Buffer.from(image.publishedPhoto));
  });
  return router;
}
