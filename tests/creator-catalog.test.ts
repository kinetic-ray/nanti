import { testDatabaseUrl } from './test-database-url.mjs';
import request from 'supertest';
import { expect, it } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { createApp } from '../server/app.js';
import { connectDatabase } from '../server/database.js';
import { prismaAccounts, tokenHash } from '../server/prisma-accounts.js';
import type { Accounts } from '../server/prisma-accounts.js';
import { prismaWishlists } from '../server/prisma-wishlists.js';
import { emptyCreatorWebsiteContent } from '../shared/creator-website.js';
import { newAboutBlock } from '../shared/creator-blocks.js';

const databaseUrl = testDatabaseUrl;

async function publishStorefront(client: ReturnType<typeof request.agent>, catalog: string,
  published: boolean, status: number, contentRevision?: string | null) {
  const { body } = await client.get(catalog).expect(200);
  return client.put(catalog + '/publication').send({ published, contentRevision, publicationRevision: body.publicationRevision }).expect(status);
}

it.skipIf(!databaseUrl)('publishes one reviewed storefront version and revokes removed products immediately', async () => {
  const db = connectDatabase(databaseUrl!);
  const userId = randomUUID();
  const token = randomBytes(32).toString('base64url');
  const app = createApp({ repository: prismaWishlists(db), consumer: { accounts: prismaAccounts(db), providers: {} },
    preview: async () => null, secret: 'atomic-storefront-test', secureCookies: false });
  const client = request.agent(app).set('X-Nanti-Request', '1').set('Cookie', 'nanti-user=' + token);
  const catalog = '/api/account/creator/catalog';
  const productId = randomUUID();
  const product = catalog + '/products/' + productId;
  const collection = catalog + '/collections/' + randomUUID();
  const jpeg = Buffer.from('ffd8ffc0000b080010002001011100ffda0008010100003f0000ffd9', 'hex');
  const replacement = Buffer.from(jpeg);
  replacement[2 + 8] = 0x21;
  const input = { title: 'Live product', url: 'https://example.com/product', description: '', category: '' };
  const curated = { revision: null, name: 'Live collection', description: '', published: true,
    coverProductId: productId, productIds: [productId] };
  const state = async () => (await client.get(catalog).expect(200)).body;
  const publish = (publicationRevision: string) => client.put(catalog + '/publication').send({ published: true, publicationRevision });
  try {
    await db.user.create({ data: { id: userId, creatorProfile: { create: { name: 'Live name' } },
      sessions: { create: { tokenHash: tokenHash(token), verifiedAt: new Date(), expiresAt: new Date(Date.now() + 60000) } } } });
    await client.put(product).send({ ...input, photo: jpeg.toString('base64') }).expect(200);
    await client.put(product + '/publication').send({ published: true }).expect(204);
    const added = await client.put(collection).send(curated).expect(200);
    const ready = await state();
    const storefront = '/api/account/creator/storefront/' + ready.handle;
    const photo = storefront + '/products/' + productId + '/photo';
    const live = async () => (await request(app).get(storefront).expect(200)).body;
    await client.put(catalog + '/publication').send({ published: true }).expect(400);
    await publish(ready.publicationRevision).expect(204);
    const original = await live();
    const reviewed = await state();
    expect(reviewed.hasUnpublishedChanges).toBe(false);

    await client.patch(catalog + '/settings').send({ name: 'Draft name' }).expect(204);
    await client.put('/api/account/creator/design').send({ design: { headingFont: 'mono' } }).expect(204);
    await client.put(catalog + '/content').send({ revision: null, content: {
      tagline: 'Draft tagline', biography: '', socialLinks: [],
    } }).expect(200);
    await client.patch(product).send({ ...input, title: 'Draft product', photo: replacement.toString('base64') }).expect(200);
    await client.put(collection).send({ ...curated, revision: added.body.revision, name: 'Draft collection' }).expect(200);
    expect(await live()).toEqual(original);
    expect((await request(app).get(photo).expect(200)).body).toEqual(jpeg);
    await publish(reviewed.publicationRevision).expect(409);
    expect(await live()).toEqual(original);

    const draft = await state();
    expect(draft.hasUnpublishedChanges).toBe(true);
    const concurrent = await Promise.all([publish(draft.publicationRevision), publish(draft.publicationRevision)]);
    expect(concurrent.map(result => result.status).sort()).toEqual([204, 409]);
    expect(await live()).toMatchObject({
      name: 'Draft name', tagline: 'Draft tagline', design: { headingFont: 'mono' },
      products: [{ title: 'Draft product' }], collections: [{ name: 'Draft collection', productIds: [productId] }],
    });
    expect((await request(app).get(photo).expect(200)).body).toEqual(replacement);
    expect((await state()).hasUnpublishedChanges).toBe(false);

    await client.put(product + '/publication').send({ published: false }).expect(204);
    expect(await live()).toMatchObject({ products: [] });
    await request(app).get(photo).expect('Cache-Control', 'no-store').expect(404);
    await client.put(product + '/publication').send({ published: true }).expect(204);
    expect(await live()).toMatchObject({ products: [] });
    await request(app).get(photo).expect(404);
    await publish((await state()).publicationRevision).expect(204);
    await client.delete(product).send({}).expect(204);
    expect(await live()).toMatchObject({ products: [] });
    await request(app).get(photo).expect(404);
  } finally {
    await db.user.deleteMany({ where: { id: userId } });
    await db.$disconnect();
  }
});

it.skipIf(!databaseUrl)('guards product revisions, publication requirements, and curated collection lifecycle', async () => {
  const db = connectDatabase(databaseUrl!);
  const app = createApp({ repository: prismaWishlists(db), consumer: { accounts: prismaAccounts(db), providers: {} },
    preview: async () => null, secret: 'creator-products-integration', secureCookies: false });
  const users = [randomUUID(), randomUUID()];
  const clients = users.map(() => request.agent(app).set('X-Nanti-Request', '1'));
  const [owner, other] = clients;
  const catalog = '/api/account/creator/catalog';
  const product = (id: string) => catalog + '/products/' + id;
  const collection = catalog + '/collections/' + randomUUID();
  const [first, second, incomplete, foreign] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const image = Buffer.from('ffd8ffc0000b080010002001011100ffda0008010100003f0000ffd9', 'hex').toString('base64');
  const input = { title: 'Desk lamp', url: 'https://shope.ee/reference?ref=studio%2Btest&affiliate=123',
    description: 'Good on a desk.\n\nA warm light.', category: 'Desk', priceMinor: 0, currency: 'IDR' };
  try {
    for (const [i, userId] of users.entries()) {
      const token = randomBytes(32).toString('base64url');
      await db.user.create({ data: { id: userId, creatorProfile: { create: { name: 'Run 006 fixture' } },
        sessions: { create: { tokenHash: tokenHash(token), verifiedAt: new Date(), expiresAt: new Date(Date.now() + 60000) } } } });
      clients[i]!.set('Cookie', 'nanti-user=' + token);
    }
    await owner!.put(product(first)).send({ ...input, url: 'http://example.com' }).expect(400);
    await owner!.put(product(first)).send({ ...input, url: 'https://person:secret@example.com' }).expect(400);
    for (const id of [first, second]) await owner!.put(product(id)).send({ ...input, photo: image }).expect(200);
    await owner!.put(product(incomplete)).send({ ...input, title: 'No photo' }).expect(200);
    await other!.put(product(foreign)).send({ ...input, photo: image }).expect(200);
    await other!.get(product(first)).expect(404);
    await owner!.put(product(incomplete) + '/publication').send({ published: true }).expect(422);
    await owner!.post(catalog + '/bulk-publication').send({ ids: [first, incomplete], published: true }).expect(422);
    expect((await owner!.get(product(first)).expect(200)).body.published).toBe(false);
    const revision = (await owner!.get(product(first)).expect(200)).body.editRevision;
    const edit = { ...input, title: 'Edited lamp', revision, featured: true };
    const saved = await owner!.patch(product(first)).send(edit).expect(200);
    expect((await owner!.patch(product(first)).send(edit).expect(200)).body.revision).toBe(saved.body.revision);
    await owner!.patch(product(first)).send({ ...edit, title: 'Stale edit' }).expect(409);
    await owner!.post(catalog + '/bulk-publication').send({ ids: [first, second], published: true }).expect(204);
    await publishStorefront(owner!, catalog, true, 204);
    const handle = (await owner!.get(catalog).expect(200)).body.handle;
    const publicPath = '/api/account/creator/storefront/' + handle;
    const fields = { revision: null, name: 'Desk setup', description: 'Practical picks', published: true, coverProductId: null };
    await owner!.put(collection).send({ ...fields, productIds: [first, foreign] }).expect(422);
    const created = await owner!.put(collection).send({ ...fields, productIds: [second, first, incomplete], coverProductId: incomplete }).expect(200);
    await other!.put(collection).send({ ...fields, productIds: [foreign] }).expect(404);
    await other!.post(collection + '/products').send({ ids: [foreign], action: 'add' }).expect(404);
    expect((await request(app).get(publicPath).expect(200)).body.collections).toBeUndefined();
    await publishStorefront(owner!, catalog, true, 204);
    const publicStore = (await request(app).get(publicPath).expect(200)).body;
    expect(publicStore.products.find((row: { id: string }) => row.id === first)).toMatchObject({ url: input.url, featured: true, priceMinor: 0 });
    expect(publicStore.collections[0].productIds).toEqual([second, first]);
    expect(publicStore.collections[0].cover).toContain(second);
    const reordered = await owner!.put(collection).send({ ...fields, revision: created.body.revision, productIds: [first, second] }).expect(200);
    expect((await request(app).get(publicPath).expect(200)).body.collections[0].productIds).toEqual([second, first]);
    await owner!.put(collection).send({ ...fields, revision: created.body.revision, productIds: [second, first] }).expect(409);
    await owner!.post(collection + '/products').send({ ids: [first, foreign], action: 'remove' }).expect(404);
    await owner!.post(collection + '/products').send({ ids: [first], action: 'remove' }).expect(204);
    let latest = (await owner!.get(catalog)).body.collections[0];
    expect(latest.productIds).toEqual([second]);
    expect(latest.revision).toBeGreaterThan(reordered.body.revision);
    const detached = (await owner!.get(product(first))).body;
    const assigned = await owner!.patch(product(first)).send({
      ...input, revision: detached.editRevision, collectionIds: [latest.id],
    }).expect(200);
    expect((await owner!.get(catalog)).body.collections[0].productIds).toEqual([second, first]);
    await owner!.patch(product(first)).send({ ...input, revision: assigned.body.revision, collectionIds: [] }).expect(200);
    latest = (await owner!.get(catalog)).body.collections[0];
    expect(latest.productIds).toEqual([second]);
    await owner!.delete(collection).send({ revision: latest.revision }).expect(204);
    await owner!.get(product(second)).expect(200);
    expect((await request(app).get(publicPath)).body.collections).toBeUndefined();
    const current = (await owner!.get(product(first))).body;
    await owner!.patch(product(first)).send({ ...input, revision: current.editRevision, photo: null }).expect(200);
    expect((await owner!.get(product(first))).body.published).toBe(false);
    expect((await request(app).get(publicPath)).body.products.map((item: { id: string }) => item.id)).toEqual([second]);
  } finally {
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.$disconnect();
  }
});

it('rejects creator requests scoped to a different browser profile', async () => {
  const userId = randomUUID();
  const creatorId = randomUUID();
  const staleCreatorId = randomUUID();
  const token = randomBytes(32).toString('base64url');
  const accounts = {
    session: async () => ({ userId }),
    creatorCatalog: { profile: async () => ({ id: creatorId }) },
    creatorDesign: async (_userId: string, expected: string) => expected === creatorId ? { page: null } : null,
    saveCreatorDesign: async (_userId: string, _design: unknown, expected: string) => expected === creatorId,
  } as unknown as Accounts;
  const app = createApp({ repository: {} as ReturnType<typeof prismaWishlists>,
    consumer: { accounts, providers: {} }, preview: async () => null, secret: 'creator-test', secureCookies: false });
  const client = request.agent(app).set('X-Nanti-Request', '1').set('Cookie', 'nanti-user=' + token);
  const design = '/api/account/creator/design';
  const catalog = '/api/account/creator/catalog';
  const stale = '?creatorProfileId=' + staleCreatorId;
  await client.put(catalog + '/products/' + randomUUID() + stale).send({}).expect(403);
  await client.patch(catalog + '/settings' + stale).send({ name: 'Another creator' }).expect(403);
  await client.get(catalog + '/content' + stale).expect(403);
  await client.put(catalog + '/content' + stale).send({}).expect(403);
  await client.put(catalog + '/content' + stale).send({ revision: null, about: [] }).expect(403);
  await client.put(catalog + '/publication' + stale).send({ published: true }).expect(403);
  await client.get(design + stale).expect(403);
  await client.put(design + stale).send({ design: {} }).expect(403);
  await client.put(design + '?creatorProfileId=' + creatorId).send({ design: {} }).expect(204);
});

it.skipIf(!databaseUrl)('isolates About Me revisions, identity, private blocks and product references', async () => {
  const db = connectDatabase(databaseUrl!);
  const userId = randomUUID();
  const token = randomBytes(32).toString('base64url');
  const app = createApp({ repository: prismaWishlists(db), consumer: { accounts: prismaAccounts(db), providers: {} },
    preview: async () => null, secret: 'creator-about-integration', secureCookies: false });
  const catalog = '/api/account/creator/catalog';
  const content = catalog + '/content';
  const client = request.agent(app).set('X-Nanti-Request', '1').set('Cookie', 'nanti-user=' + token);
  try {
    const user = await db.user.create({ data: { id: userId, creatorProfile: { create: { name: 'About Me fixture' } },
      sessions: { create: { tokenHash: tokenHash(token), verifiedAt: new Date(), expiresAt: new Date(Date.now() + 60000) } } },
    include: { creatorProfile: true } });
    const profile = user.creatorProfile!;
    const publishedId = randomUUID();
    const unpublishedId = randomUUID();
    await db.creatorProduct.createMany({ data: [publishedId, unpublishedId].map(id => ({
      id, profileId: profile.id, title: id === publishedId ? 'Public fixture' : 'Private fixture',
      url: 'https://example.com/item', description: '', category: '', published: id === publishedId,
    })) });
    const publicPath = '/api/account/creator/storefront/' + profile.handle;
    const identity = { tagline: 'Existing identity', biography: 'A biography', socialLinks: [] };
    const first = await client.put(content).send({ revision: null, content: identity }).expect(200);
    await publishStorefront(client, catalog, true, 204, first.body.revision);
    const visible = { ...newAboutBlock('story'), title: 'Visible story', text: 'Visible content' };
    const hidden = { ...newAboutBlock('story'), title: 'Hidden story', text: 'Private content', hidden: true };
    const featured = { ...newAboutBlock('featured'), productIds: [publishedId, unpublishedId, randomUUID()] };
    const blocks = [featured, hidden, visible];
    const saved = await client.put(content).send({ revision: first.body.revision, about: blocks }).expect(200);
    expect((await client.put(content).send({ revision: first.body.revision, about: blocks }).expect(200)).body.revision)
      .toBe(saved.body.revision);
    expect((await client.get(content).expect(200)).body.content).toEqual({ version: 1, ...identity, about: blocks });
    expect((await request(app).get(publicPath).expect(200)).body.about).toEqual([]);
    await client.put(content).send({ revision: first.body.revision, about: [visible] }).expect(409);
    await client.put(content).send({ revision: first.body.revision, content: { ...identity, tagline: 'Stale identity' } }).expect(409);
    await client.put(content).send({ revision: saved.body.revision, about: [{ ...visible, text: '' }] }).expect(400);
    const next = await client.put(content).send({ revision: saved.body.revision, content: { ...identity, tagline: 'Updated identity' } }).expect(200);
    expect((await client.get(content).expect(200)).body.content.about).toEqual(blocks);
    await publishStorefront(client, catalog, true, 409, saved.body.revision);
    await publishStorefront(client, catalog, true, 204, next.body.revision);
    const site = (await request(app).get(publicPath).expect(200)).body;
    expect(site.about).toEqual([{ ...featured, productIds: [publishedId] }, visible]);
    expect(site.tagline).toBe('Updated identity');
    await db.creatorProduct.delete({ where: { id: publishedId } });
    expect((await request(app).get(publicPath).expect(200)).body.about[0].productIds).toEqual([]);
    await db.creatorPage.update({ where: { profileId: profile.id }, data: { content: { version: 1, ...identity, about: [{ ...visible, text: '' }] } } });
    await publishStorefront(client, catalog, true, 422, next.body.revision);
    expect((await request(app).get(publicPath).expect(200)).body.about[1]).toEqual(visible);
  } finally {
    await db.user.deleteMany({ where: { id: userId } });
    await db.$disconnect();
  }
});

it.skipIf(!databaseUrl)('isolates creator drafts and publishes only eligible catalog products', async () => {
  const db = connectDatabase(databaseUrl!);
  const app = createApp({
    repository: prismaWishlists(db), consumer: { accounts: prismaAccounts(db), providers: {} },
    preview: async () => null, secret: 'creator-integration-test-secret', secureCookies: false,
  });
  const users = [randomUUID(), randomUUID()];
  const clients = users.map(() => request.agent(app).set('X-Nanti-Request', '1'));
  const [owner, stranger] = clients;
  const catalog = '/api/account/creator/catalog';
  try {
    for (const [index, userId] of users.entries()) {
      const token = randomBytes(32).toString('base64url');
      await db.user.create({ data: { id: userId, creatorProfile: { create: { name: 'Test creator' } },
        sessions: { create: { tokenHash: tokenHash(token), verifiedAt: new Date(), expiresAt: new Date(Date.now() + 60000) } } } });
      clients[index]!.set('Cookie', 'nanti-user=' + token);
    }
    await request(app).get(catalog).expect(401);
    const state = await owner!.get(catalog).expect(200);
    const ownerProfile = await db.creatorProfile.findUniqueOrThrow({ where: { userId: users[0] } });
    const publicPath = '/api/account/creator/storefront/' + state.body.handle;
    await request(app).get(publicPath).expect(404);
    const input = { title: 'Canvas bag', url: 'https://example.com/bag', description: '', category: '' };
    const productPath = catalog + '/products/' + randomUUID();
    await stranger!.put(productPath).send({ ...input, profileId: ownerProfile.id }).expect(400);
    await owner!.put(productPath).send({ ...input, url: 'javascript:alert(1)' }).expect(400);
    await owner!.put(productPath).send({ ...input, photo: 'aW52YWxpZA==' }).expect(400);
    expect((await owner!.get(catalog).expect(200)).body.products).toEqual([]);
    const photo = Buffer.from('ffd8ffc0000b080010002001011100ffda0008010100003f0000ffd9', 'hex').toString('base64');
    await Promise.all(Array.from({ length: 3 }, () => owner!.put(productPath)
      .query({ creatorProfileId: ownerProfile.id }).send({ ...input, photo }).expect(200)));
    await owner!.put(productPath).send({ ...input, title: 'Conflicting retry', photo }).expect(409);
    expect((await owner!.get(catalog).expect(200)).body.products).toHaveLength(1);
    await stranger!.put(productPath).send(input).expect(404);
    await stranger!.patch(productPath).send(input).expect(404);
    await stranger!.patch(productPath).send({ ...input, profileId: ownerProfile.id }).expect(400);
    await stranger!.put(productPath + '/publication').send({ published: true }).expect(404);
    expect((await stranger!.get(catalog).expect(200)).body.products).toEqual([]);
    await request(app).get(productPath + '/photo').expect(401);
    await stranger!.get(productPath + '/photo').expect(404);
    await stranger!.delete(productPath).send({}).expect(404);
    await owner!.get(productPath + '/photo').expect('Content-Type', /image\/jpeg/).expect(200);
    await owner!.patch(productPath).send({ ...input, category: 'Everyday', color: 'Natural', productType: 'Tote' }).expect(200);
    await owner!.patch(productPath).send({ ...input, category: 'Everyday' }).expect(200);
    const publicPhoto = publicPath + '/products/' + productPath.split('/').at(-1) + '/photo';
    await publishStorefront(owner!, catalog, true, 204);
    expect((await request(app).get(publicPath).expect(200)).body.products).toEqual([]);
    await request(app).get(publicPhoto).expect(404);
    await owner!.put(productPath + '/publication').send({ published: true }).expect(204);
    expect((await request(app).get(publicPath).expect(200)).body.products).toEqual([]);
    await publishStorefront(owner!, catalog, true, 204);
    const published = (await request(app).get(publicPath).expect(200)).body;
    expect(Object.keys(published).sort()).toEqual(['design', 'name', 'products']);
    expect(published.products).toEqual([{ ...input, category: 'Everyday', color: 'Natural', productType: 'Tote', id: productPath.split('/').at(-1), currency: null, priceMinor: null, image: publicPhoto }]);
    const identity = { ...emptyCreatorWebsiteContent(), tagline: '  Thoughtful finds  ',
      biography: 'First paragraph.\n\nSecond paragraph.', socialLinks: [
        { id: randomUUID(), label: 'My links', url: 'https://example.com/?ref=nanti&from=studio' },
      ] };
    const contentPath = catalog + '/content';
    const publicationPath = catalog + '/publication';
    const base = (await owner!.get(contentPath).expect(200)).body.revision;
    const firstSave = await owner!.put(contentPath).send({ revision: base, content: identity }).expect(200);
    const first = firstSave.body.revision;
    expect(first).toMatch(/^[\da-f-]{36}$/u);
    await owner!.put('/api/account/creator/design').send({ design: { headingFont: 'mono' } }).expect(204);
    expect((await owner!.get(contentPath).expect(200)).body.revision).toBe(first);
    const about = [{ type: 'text', title: '  Existing title  ', text: 'First line.\n\nSecond line. ' }];
    await db.creatorPage.update({ where: { profileId: ownerProfile.id }, data: {
      content: { ...identity, tagline: identity.tagline.trim(), about },
    } });
    expect((await owner!.put(contentPath).send({ revision: base, content: identity }).expect(200)).body.revision).toBe(first);
    await publishStorefront(owner!, catalog, true, 409, base);
    await publishStorefront(owner!, catalog, true, 204, first);
    expect((await request(app).get(publicPath).expect(200)).body).toMatchObject({
      tagline: identity.tagline.trim(), biography: identity.biography, socialLinks: identity.socialLinks,
    });
    const concurrent = await Promise.all(['New tagline', 'Other tagline'].map(tagline =>
      owner!.put(contentPath).send({ revision: first, content: { ...identity, tagline, biography: '漢'.repeat(5000) } })));
    expect(concurrent.map(result => result.status).sort()).toEqual([200, 409]);
    await owner!.put(contentPath).send({ revision: base, content: identity }).expect(409);
    const latest = (await owner!.get(contentPath).expect(200)).body;
    expect(latest.content.about).toEqual(about);
    expect(latest.content.biography).toBe('漢'.repeat(5000));
    const current = latest.revision;
    const { publicationRevision } = (await owner!.get(catalog).expect(200)).body;
    const [saveRace, publishRace] = await Promise.all([
      owner!.put(contentPath).send({ revision: current, content: { ...identity, tagline: 'Next identity' } }),
      owner!.put(publicationPath).send({ published: true, contentRevision: current, publicationRevision }),
    ]);
    expect(saveRace.status).toBe(200);
    expect([204, 409]).toContain(publishRace.status);
    const liveTagline = publishRace.status === 204 ? latest.content.tagline : identity.tagline.trim();
    expect((await request(app).get(publicPath).expect(200)).body.tagline).toBe(liveTagline);
    await db.creatorPage.update({ where: { profileId: ownerProfile.id }, data: { content: { version: 999 } } });
    await publishStorefront(owner!, catalog, true, 422, saveRace.body.revision);
    expect((await request(app).get(publicPath).expect(200)).body.tagline).toBe(liveTagline);
    await db.creatorPage.delete({ where: { profileId: ownerProfile.id } });
    await publishStorefront(owner!, catalog, true, 422, null);
    expect((await request(app).get(publicPath).expect(200)).body.tagline).toBe(liveTagline);
    await request(app).get(publicPhoto).expect('Content-Type', /image\/jpeg/).expect(200);
    await owner!.put(productPath + '/publication').send({ published: false }).expect(204);
    expect((await request(app).get(publicPath).expect(200)).body.products).toEqual([]);
    await request(app).get(publicPhoto).expect(404);
    await owner!.put(productPath + '/publication').send({ published: true }).expect(204);
    await publishStorefront(owner!, catalog, false, 204);
    await request(app).get(publicPath).expect(404);
    await request(app).get(publicPhoto).expect(404);
    await db.userSession.updateMany({ where: { userId: users[0] }, data: { expiresAt: new Date(0) } });
    await owner!.get(catalog).expect(401);
    await owner!.patch(productPath).send(input).expect(401);
    await owner!.delete(productPath).send({}).expect(401);
    await owner!.put(catalog + '/publication').send({ published: true }).expect(401);
    expect(await db.creatorProduct.count({ where: { profileId: ownerProfile.id } })).toBe(1);
    await request(app).get(publicPath).expect(404);
  } finally {
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.$disconnect();
  }
});
