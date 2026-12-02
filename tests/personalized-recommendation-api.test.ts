import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import { tokenHash, type Accounts } from '../server/prisma-accounts.js';
import type { PrismaClient } from '../server/generated/prisma/client.js';
import type { FinancialProfileRepository } from '../server/financial-profile.js';
import type { WishlistRepository } from '../server/wishlist.js';
import { createDecisionSession, setMotivation, submitAnswer } from '../shared/decision-engine/index.js';

const wishlistId = randomUUID(),
  itemId = randomUUID(),
  owner = randomUUID();
const token = randomBytes(32).toString('base64url'),
  foreign = randomBytes(32).toString('base64url');
const session = [
  'impact=disruption',
  'ownership=none',
  'delay_consequence=serious',
  'product_fit=exact',
].reduce(
  (s, answer) => {
    const [q, o] = answer.split('=');
    return submitAnswer(s, q!, o!);
  },
  setMotivation(createDecisionSession('adaptive'), { primary: 'functional' }),
);
const body = { language: 'en', method: 'cash', wishlistId, itemId, session };
const path = '/api/recommendations/alternatives/v2';
function fixture() {
  const item = {
    id: itemId,
    name: 'Synthetic laptop',
    url: 'https://shopee.co.id/product/12/100',
    priceMinor: 20000000,
    quantity: 1,
    productPreferenceCategory: 'electronics',
  };
  const list = { id: wishlistId, name: 'Private', currency: 'IDR', items: [item] };
  const find = vi.fn(async (actor: string) => (actor === owner ? list : null));
  const db = {
    item: { findFirst: vi.fn().mockResolvedValue({ productIdentity: null, priceObservations: [] }) },
    curatedRecommendation: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const profiles = {
    get: vi
      .fn()
      .mockResolvedValue({
        income: null,
        expenses: null,
        debts: null,
        savings: null,
        readiness: null,
        additional: null,
      }),
  };
  const accounts = {
    session: vi.fn(async (hash: string) => ({
      userId: hash === tokenHash(token) ? owner : 'stranger',
      tokenHash: hash,
    })),
    guest: vi.fn(async () => true),
  };
  const app = createApp({
    repository: { find, list: async () => [] } as unknown as WishlistRepository,
    consumer: {
      accounts: accounts as unknown as Accounts,
      providers: {},
      financialProfiles: profiles as unknown as FinancialProfileRepository,
    },
    recommendationsDb: db as unknown as PrismaClient,
    secret: randomBytes(32).toString('hex'),
    secureCookies: false,
    preview: async () => null,
  });
  const post = (data: unknown, cookie = token) =>
    request(app)
      .post(path)
      .set('Cookie', 'nanti-user=' + cookie)
      .set('X-Nanti-Request', '1')
      .send(data as object);
  return { app, find, db, profiles, post };
}
describe('authenticated consumer V2', () => {
  it('replays inputs, loads the acting owner profile once, and projects only consumer fields', async () => {
    const { post, db, profiles, find } = fixture();
    const r = await post(body).expect(200);
    expect(r.body).toEqual({
      outcome: 'no_eligible_alternatives',
      message: 'There are no eligible alternatives to compare yet.',
      alternatives: [],
    });
    expect(r.headers['x-nanti-session-scope']).toBe(tokenHash(tokenHash(token)));
    expect(r.headers['cache-control']).toContain('no-store');
    expect(find).toHaveBeenCalledWith(owner, wishlistId, { includeProductPreferences: true });
    expect(db.item.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: itemId, wishlistId, ownerId: owner } }),
    );
    expect(profiles.get.mock.calls).toEqual([[owner]]);
    expect(db.curatedRecommendation.findMany).toHaveBeenCalledTimes(1);
  });
  it('accepts a replayable interview and rejects an answer that belongs to the old sequence', async () => {
    const { post, find } = fixture();
    let interview = setMotivation(createDecisionSession('interview', true), { primary: 'functional' });
    for (const [questionId, optionId] of [
      ['impact', 'disruption'], ['ownership', 'none'], ['alternatives', 'none'],
      ['delay_consequence', 'serious'], ['product_fit', 'exact'],
    ] as const) interview = submitAnswer(interview, questionId, optionId);
    await post({ ...body, session: interview }).expect(200);
    expect(find).toHaveBeenCalledTimes(1);
    await post({ ...body, session: { ...interview, answers: session.answers } }).expect(400);
    expect(find).toHaveBeenCalledTimes(1);
  });
  it('withholds a cheaper catalog listing when specifications have no concrete criterion', async () => {
    const { post, db } = fixture();
    db.curatedRecommendation.findMany.mockResolvedValueOnce([
      {
        id: randomUUID(),
        title: 'Synthetic laptop',
        category: 'electronics',
        priceMinor: 10000000,
        currency: 'IDR',
        url: 'https://shopee.co.id/product/12/101',
        productIdentity: null,
        productIdentityId: null,
        published: true,
        archivedAt: null,
        priceVerified: true,
        priceVerifiedAt: new Date(),
      },
    ]);
    const r = await post(body).expect(200);
    expect(r.body.outcome).toBe('insufficient_product_evidence');
    expect(r.body.alternatives).toEqual([]);
  });
  it('rejects cross-user access before a private context read', async () => {
    const { post, profiles, db } = fixture();
    await post(body, foreign).expect(404);
    expect(profiles.get).not.toHaveBeenCalled();
    expect(db.item.findFirst).not.toHaveBeenCalled();
  });
  it.each([
    { ownerId: owner },
    { eligible: true },
    { financial: { status: 'affordable' } },
    { session: { ...session, answers: [] } },
    { session: { ...session, answers: [{ questionId: 'anything', optionId: 'anything' }] } },
  ])('rejects invalid inputs before lookup', async (extra) => {
    const { post, find } = fixture();
    await post({ ...body, ...extra }).expect(400);
    expect(find).not.toHaveBeenCalled();
  });
  it('preserves guest access to an owned result without reading an account profile', async () => {
    const { app, find, profiles, db } = fixture();
    find.mockResolvedValueOnce({
      id: wishlistId,
      name: 'Guest',
      currency: 'IDR',
      items: [
        {
          id: itemId,
          name: 'Guest lamp',
          url: 'https://shopee.co.id/product/12/01',
          priceMinor: 1000,
          quantity: 1,
          productPreferenceCategory: 'electronics',
        },
      ],
    });
    const guest = request.agent(app);
    await guest.post('/api/session').set('X-Nanti-Request', '1').send({}).expect(200);
    const r = await guest.post(path).set('X-Nanti-Request', '1').send(body).expect(200);
    expect(r.body.outcome).toBe('unavailable');
    expect(profiles.get).not.toHaveBeenCalled();
    expect(db.curatedRecommendation.findMany).not.toHaveBeenCalled();
  });
  it('keeps a temporary failure distinct from a valid empty result and supports retry', async () => {
    const { post, db } = fixture();
    db.curatedRecommendation.findMany.mockRejectedValueOnce(new Error('fixture'));
    expect((await post(body)).status).toBeGreaterThanOrEqual(500);
    expect((await post(body)).body.outcome).toBe('no_eligible_alternatives');
  });
  it('rejects missing authentication and cross-site requests', async () => {
    const { app } = fixture();
    await request(app).post(path).set('X-Nanti-Request', '1').send(body).expect(401);
    await request(app)
      .post(path)
      .set('Cookie', 'nanti-user=' + token)
      .set('Sec-Fetch-Site', 'cross-site')
      .send(body)
      .expect(403);
  });
});

import { testDatabaseUrl } from './test-database-url.mjs';
import { connectDatabase } from '../server/database.js';
import { prismaAccounts } from '../server/prisma-accounts.js';
import { prismaWishlists } from '../server/prisma-wishlists.js';
import { prismaFinancialProfiles } from '../server/financial-profile.js';

it.skipIf(!testDatabaseUrl)('reads the private item through actual account, catalog and financial repositories', async () => {
  const db = connectDatabase(testDatabaseUrl!);
  const actors = [randomUUID(),randomUUID()];
  const app = createApp({repository:prismaWishlists(db), recommendationsDb:db,
    consumer:{accounts:prismaAccounts(db),financialProfiles:prismaFinancialProfiles(db),providers:{}},
    preview:async()=>null,secureCookies:false,secret:randomBytes(32).toString('hex')});
  const tokens = actors.map(()=>randomBytes(32).toString('base64url'));
  try {
    for (const [i,id] of actors.entries()) {
      await db.user.create({data:{id,dataOwners:{create:{id}},sessions:{create:{
        tokenHash:tokenHash(tokens[i]!),verifiedAt:new Date(),expiresAt:new Date(Date.now()+60000),
      }}}});
    }
    const list = await db.wishlist.create({data:{ownerId:actors[0]!,name:'Private comparison',currency:'IDR',
      items:{create:{id:itemId,name:'Fixture lamp',priceMinor:100000,quantity:1,
        url:'https://shopee.co.id/product/12/100',productPreferences:{selected:['design'],primary:'design'}}}}});
    const send = (i:number)=>request(app).post(path).set('Cookie','nanti-user='+tokens[i]).set('X-Nanti-Request','1')
      .send({...body,wishlistId:list.id});
    const r = await send(0).expect(200);
    expect(r.body.outcome).toBe('insufficient_product_evidence');
    expect(Object.keys(r.body).sort()).toEqual(['alternatives','message','outcome']);
    await send(1).expect(404);
    await db.userSession.updateMany({where:{userId:actors[0]},data:{expiresAt:new Date(0)}});
    await send(0).expect(401);
  } finally {
    await db.user.deleteMany({where:{id:{in:actors}}});
    await db.$disconnect();
  }
});
