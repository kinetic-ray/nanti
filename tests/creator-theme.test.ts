import { describe, expect, it } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { presets, validateDesign } from '../shared/creator-design.js';
import { applyWebsiteTheme, heroExcerpt, resolveCreatorTheme, websiteThemes } from '../shared/creator-theme.js';
import { createApp } from '../server/app.js';
import { connectDatabase } from '../server/database.js';
import { prismaAccounts, tokenHash } from '../server/prisma-accounts.js';
import { prismaWishlists } from '../server/prisma-wishlists.js';
import { testDatabaseUrl } from './test-database-url.mjs';

describe('Creator website presentation', () => {
  it('round-trips all curated themes without changing saved section order or visibility', () => {
    const baseline = { ...presets.gallery, sections: ['products', 'profile'] as const, showPrices: false, showCategories: false };
    const design = validateDesign(baseline);
    for (const theme of Object.keys(websiteThemes) as (keyof typeof websiteThemes)[]) {
      const selected = applyWebsiteTheme(design, theme);
      expect(validateDesign(JSON.parse(JSON.stringify(selected)))).toEqual(selected);
      expect(resolveCreatorTheme(selected).name).toBe(theme);
      expect(selected.sections).toEqual(design.sections);
      expect(selected.showPrices).toBe(false);
      expect(selected.showCategories).toBe(false);
    }
  });

  it('preserves legacy colors and typography while resolving unknown themes safely', () => {
    const legacy = validateDesign({ theme: 'gallery', accent: '#123456', headingFont: 'mono' });
    expect(legacy).toMatchObject({ accent: '#123456', headingFont: 'mono', colorPreset: 'gallery' });
    expect(resolveCreatorTheme(legacy)).toMatchObject({ mode: 'legacy', name: 'editorial' });
    expect(validateDesign({ websiteTheme: 'url(invalid)' }).websiteTheme).toBeUndefined();
    expect(validateDesign({ websiteTheme: 'noir' })).toMatchObject({
      colorPreset: 'utility', layoutPreset: 'dynamic', background: websiteThemes.noir.palette.canvas,
    });
  });

  it('keeps short biographies verbatim and bounds the Home excerpt without changing source text', () => {
    expect(heroExcerpt('  First paragraph.\n\nSecond paragraph.  ')).toBe('First paragraph.');
    const prose = 'A longer biography with details. '.repeat(20).trim();
    expect(heroExcerpt(prose).length).toBeLessThanOrEqual(220);
    expect(heroExcerpt(prose)).toMatch(/…$/u);
  });
});

it.skipIf(!testDatabaseUrl)('keeps the published design and content stable until the creator explicitly republishes', async () => {
  const db = connectDatabase(testDatabaseUrl!);
  const userId = randomUUID();
  const token = randomBytes(32).toString('base64url');
  const app = createApp({ repository: prismaWishlists(db), consumer: { accounts: prismaAccounts(db), providers: {} },
    preview: async () => null, secret: 'creator-theme-publication-test', secureCookies: false });
  const client = request.agent(app).set('X-Nanti-Request', '1').set('Cookie', 'nanti-user=' + token);
  const about = [{ type: 'text', text: 'A saved story.' }];
  const content = { version: 1, tagline: 'A saved tagline', biography: 'A saved biography.', socialLinks: [], about };
  const productId = randomUUID();
  try {
    const user = await db.user.create({ data: { id: userId, creatorProfile: { create: {
      name: 'Theme fixture',
      page: { create: { design: presets.gallery, content } },
      products: { create: { id: productId, title: 'Camera', url: 'https://example.com/camera?ref=creator', description: '', category: '', published: true } },
    } }, sessions: { create: { tokenHash: tokenHash(token), verifiedAt: new Date(), expiresAt: new Date(Date.now() + 60000) } } },
    include: { creatorProfile: true } });
    const catalog = '/api/account/creator/catalog';
    const publish = async () => {
      const { publicationRevision } = (await client.get(catalog).expect(200)).body;
      await client.put(catalog + '/publication').send({ published: true, publicationRevision }).expect(204);
    };
    await publish();
    const publicPath = '/api/account/creator/storefront/' + user.creatorProfile!.handle;
    const before = (await request(app).get(publicPath).expect(200)).body;
    const privatePath = '/api/account/creator/design?creatorProfileId=' + user.creatorProfile!.id;
    const design = applyWebsiteTheme(presets.gallery, 'noir');
    await client.put(privatePath).send({ design }).expect(204);
    await request(app).get(privatePath).expect(401);
    expect((await client.get(privatePath).expect(200)).body.design).toEqual(design);
    expect((await request(app).get(publicPath).expect(200)).body).toEqual(before);
    await publish();
    expect((await request(app).get(publicPath).expect(200)).body).toEqual({ ...before, design });
  } finally {
    await db.user.deleteMany({ where: { id: userId } });
    await db.$disconnect();
  }
});
