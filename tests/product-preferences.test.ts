import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { connectDatabase } from '../server/database.js';
import { prismaAccounts, tokenHash } from '../server/prisma-accounts.js';
import { prismaWishlists } from '../server/prisma-wishlists.js';
import { normalizePreferenceCategory, preferenceOptions } from '../shared/product-preferences.js';
import { productPreferenceInput } from '../server/product-preferences.js';
import { testDatabaseUrl } from './test-database-url.mjs';

describe('product preferences', () => {
  it('uses known catalog categories and falls back for missing or unfamiliar metadata', () => {
    expect(normalizePreferenceCategory(' Sneakers ')).toBe('footwear');
    expect(normalizePreferenceCategory('headphones')).toBe('electronics');
    expect(normalizePreferenceCategory('room with furniture')).toBeUndefined();
    expect(preferenceOptions()).toEqual(['design', 'features', 'comfort', 'quality', 'brand', 'price', 'reviews', 'unsure']);
    expect(preferenceOptions('helmets')).toContain('features');
    expect(preferenceOptions('electronics')).toContain('specifications');
    expect(preferenceOptions('furniture')).toEqual(['design', 'comfort', 'dimensions', 'materials', 'quality', 'price', 'reviews', 'unsure']);
    expect(preferenceOptions('footwear')).toContain('fit');
  });

  it.each([
    { selected: ['design'], primary: 'design' },
    { selected: ['design', 'comfort'], primary: 'comfort' },
    { selected: ['unsure'], primary: null },
    { selected: [], primary: null },
  ])('accepts valid preference record %o', input => {
    expect(productPreferenceInput.parse(input)).toEqual(input);
  });

  it.each([
    { selected: ['invalid'], primary: 'invalid' },
    { selected: ['design', 'design'], primary: 'design' },
    { selected: ['design', 'comfort'], primary: 'price' },
    { selected: ['unsure', 'design'], primary: 'design' },
    { selected: ['unsure'], primary: 'unsure' },
    { selected: ['brand'], primary: null },
    { selected: [], primary: 'design' },
    { selected: ['design'] },
    { selected: ['design', 'features', 'comfort', 'quality', 'brand', 'price', 'reviews', 'fit'], primary: 'design' },
    { selected: [], primary: null, name: 'Unexpected product edit' },
  ])('rejects invalid preference record %o', input => {
    expect(productPreferenceInput.safeParse(input).success).toBe(false);
  });
});

it.skipIf(!testDatabaseUrl)('persists private item preferences through account and guest wishlist routes', async () => {
  const db = connectDatabase(testDatabaseUrl!);
  const repository = prismaWishlists(db);
  const options = {
    repository, consumer: { accounts: prismaAccounts(db), providers: {} },
    preview: async () => null, secret: randomBytes(32).toString('hex'), secureCookies: false,
  };
  const app = createApp(options);
  const users = [randomUUID(), randomUUID()];
  const [owner, stranger] = users.map(() => request.agent(app).set('X-Nanti-Request', '1'));
  const guest = request.agent(app).set('X-Nanti-Request', '1');
  const itemId = randomUUID();
  let identityId: string | null = null;
  let guestListId: string | undefined;
  try {
    for (const [index, userId] of users.entries()) {
      const token = randomBytes(32).toString('base64url');
      await db.user.create({ data: { id: userId, ...(index === 0 && { creatorProfile: { create: { name: 'Fixture storefront' } } }),
        dataOwners: { create: { id: userId } },
        sessions: { create: { tokenHash: tokenHash(token), verifiedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) } } } });
      [owner, stranger][index]!.set('Cookie', 'nanti-user=' + token);
    }
    const { body: list } = await owner!.post('/api/wishlists').send({ name: 'Helmet list', currency: 'IDR' }).expect(201);
    const listPath = '/api/wishlists/' + list.id;
    const itemPath = listPath + '/items/' + itemId;
    const path = itemPath + '/preferences';
    const input = { name: 'Helmet', url: 'https://www.tokopedia.com/fixture/helmet-' + itemId, priceMinor: 10050, quantity: 2 };
    await owner!.post(listPath + '/items').set('Idempotency-Key', itemId).send(input).expect(201);
    const original = (await owner!.get(listPath).expect(200)).body.items[0];
    expect(original).toMatchObject({ ...input, id: itemId });
    expect(original).not.toHaveProperty('productPreferences');
    expect(original).not.toHaveProperty('productPreferenceCategory');

    identityId = (await db.item.findUniqueOrThrow({ where: { id: itemId }, select: { productIdentityId: true } })).productIdentityId;
    expect(identityId).toBeTruthy();
    await db.curatedRecommendation.create({ data: { productIdentityId: identityId, title: input.name, url: input.url,
      currency: 'IDR', category: 'Helm', published: true } });
    expect((await owner!.get(listPath).expect(200)).body.items[0].productPreferenceCategory).toBe('helmets');
    await db.curatedRecommendation.update({ where: { productIdentityId: identityId! }, data: { category: 'Unknown' } });
    expect((await owner!.get(listPath).expect(200)).body.items[0]).not.toHaveProperty('productPreferenceCategory');

    const selected = { selected: ['design', 'comfort'], primary: 'comfort' };
    await request(app).put(path).set('X-Nanti-Request', '1').send(selected).expect(401);
    await stranger!.put(path).send(selected).expect(404);
    await stranger!.get(listPath).expect(404);
    await owner!.put(listPath + '/items/invalid/preferences').send(selected).expect(400);
    await owner!.put(listPath + '/items/' + randomUUID() + '/preferences').send(selected).expect(404);
    for (const invalid of [
      { selected: ['speed'], primary: 'speed' },
      { selected: ['comfort', 'comfort'], primary: 'comfort' },
      { selected: ['comfort'], primary: 'design' },
      { selected: ['unsure', 'comfort'], primary: 'comfort' },
      { selected: ['comfort'], primary: null },
      { ...selected, priceMinor: 0 },
    ]) await owner!.put(path).send(invalid).expect(400);

    await owner!.put(path).send(selected).expect('Cache-Control', 'no-store').expect(200, selected);
    await owner!.put(path).send(selected).expect(200, selected);
    const reload = await owner!.get(listPath).expect('Cache-Control', 'no-store').expect('X-Nanti-Session-Scope', /[a-f0-9]{64}/u).expect(200);
    expect(reload.body.items).toEqual([{ ...original, productPreferences: selected }]);
    expect((await repository.find(users[0]!, list.id))?.items).toEqual([original]);
    expect((await db.item.findUniqueOrThrow({ where: { id: itemId }, select: { productPreferencesUpdatedAt: true } }))
      .productPreferencesUpdatedAt).toBeInstanceOf(Date);

    const catalog = '/api/account/creator/catalog';
    const { body: creator } = await owner!.get(catalog).expect(200);
    const photo = Buffer.from('ffd8ffc0000b080010002001011100ffda0008010100003f0000ffd9', 'hex').toString('base64');
    const catalogItem = catalog + '/products/' + randomUUID();
    await owner!.put(catalogItem).send({ title: input.name, url: input.url, description: '', category: 'Helm', photo }).expect(200);
    await owner!.put(catalogItem + '/publication').send({ published: true }).expect(204);
    const { publicationRevision } = (await owner!.get(catalog).expect(200)).body;
    await owner!.put(catalog + '/publication').send({ published: true, publicationRevision }).expect(204);
    const { body: storefront } = await request(app).get('/api/account/creator/storefront/' + creator.handle).expect(200);
    expect(storefront.products).toHaveLength(1);
    expect(storefront.products[0]).not.toHaveProperty('productPreferences');

    await owner!.put(path).send({ selected: ['unsure'], primary: null }).expect(200);
    expect((await owner!.get(listPath).expect(200)).body.items[0].productPreferences).toEqual({ selected: ['unsure'], primary: null });
    await owner!.put(itemPath).send({ ...input, name: 'Edited helmet' }).expect(204);
    expect((await owner!.get(listPath).expect(200)).body.items[0].productPreferences).toEqual({ selected: ['unsure'], primary: null });
    await owner!.put(path).send({ selected: [], primary: null }).expect(200);
    expect((await owner!.get(listPath).expect(200)).body.items[0]).toEqual({
      ...original, name: 'Edited helmet', productPreferences: { selected: [], primary: null },
    });
    await db.userSession.updateMany({ where: { userId: users[0] }, data: { expiresAt: new Date(0) } });
    await owner!.put(path).send(selected).expect(401);

    await guest.post('/api/session').send({}).expect(200);
    const { body: guestList } = await guest.post('/api/wishlists').send({ name: 'Guest wishlist', currency: 'IDR' }).expect(201);
    guestListId = guestList.id;
    const guestPath = '/api/wishlists/' + guestList.id;
    const guestItem = randomUUID();
    await guest.post(guestPath + '/items').set('Idempotency-Key', guestItem).send({ ...input, url: null }).expect(201);
    await guest.put(guestPath + '/items/' + guestItem + '/preferences').send(selected).expect(200, selected);
    expect((await guest.get(guestPath).expect(200)).body.items[0].productPreferences).toEqual(selected);
    await stranger!.get(guestPath).expect(404);
  } finally {
    if (guestListId) {
      const guestOwner = await db.wishlist.findUnique({ where: { id: guestListId }, select: { ownerId: true } });
      if (guestOwner) await db.dataOwner.delete({ where: { id: guestOwner.ownerId } });
    }
    await db.user.deleteMany({ where: { id: { in: users } } });
    if (identityId) {
      await db.curatedRecommendation.deleteMany({ where: { productIdentityId: identityId } });
      await db.adminNotification.deleteMany({ where: { identityId } });
      await db.productIdentity.delete({ where: { id: identityId } });
    }
    await db.$disconnect();
  }
});
