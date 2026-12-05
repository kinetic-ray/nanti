import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { accountMailConfigured } from './transactional-account-mail.js';
import { safeImportUrl } from '../shared/product-import.js';
import { Prisma } from './generated/prisma/client.js';
import type { PrismaClient } from './generated/prisma/client.js';

const identifier = z.uuid();
const pageSize = 20;
const listing = z.strictObject({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  q: z.string().trim().max(100).default(''),
});
const reason = z.string().trim().min(3).max(600);
const live = { publishedDesign: { not: Prisma.DbNull } } as const;

async function lockProductStorefront(tx: Prisma.TransactionClient, id: string) {
  const [profile] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM CreatorProfile
    WHERE id = (SELECT profileId FROM CreatorProduct WHERE id = ${id}) FOR UPDATE
  `;
  return profile;
}
type WorkspaceRuntimeChecks = {
  databaseConfigured?: boolean;
  administratorLoginConfigured?: boolean;
  recommendationManagementEnabled?: boolean;
};

function paging(current: number, total: number) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(current, pages);
  return { page, pages, total, skip: (page - 1) * pageSize };
}

export function adminWorkspaceRoutes(db: PrismaClient, actor: string, runtimeChecks: WorkspaceRuntimeChecks = {}) {
  const router = Router();

  router.get('/settings/status', (_req, res) => {
    const configured = (name: string) => Boolean(process.env[name]?.trim());
    const allConfigured = (...names: string[]) => names.every(configured);
    const administratorLoginConfigured = runtimeChecks.administratorLoginConfigured ?? allConfigured('NANTI_ADMIN_USERNAME', 'NANTI_ADMIN_PASSWORD_HASH');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      environment: process.env.NODE_ENV === 'production' ? 'production' : 'non-production',
      checks: {
        databaseConfigured: runtimeChecks.databaseConfigured ?? configured('DATABASE_URL'),
        administratorLoginConfigured,
        googleSignInConfigured: allConfigured('AUTH_PUBLIC_ORIGIN', 'AUTH_GOOGLE_CLIENT_ID', 'AUTH_GOOGLE_CLIENT_SECRET'),
        appleSignInConfigured: allConfigured('AUTH_PUBLIC_ORIGIN', 'AUTH_APPLE_CLIENT_ID', 'AUTH_APPLE_TEAM_ID', 'AUTH_APPLE_KEY_ID', 'AUTH_APPLE_PRIVATE_KEY_BASE64'),
        accountRecoveryConfigured: configured('AUTH_PUBLIC_ORIGIN') && accountMailConfigured(),
        imageStorageConfigured: runtimeChecks.databaseConfigured ?? configured('DATABASE_URL'),
        recommendationManagementEnabled: runtimeChecks.recommendationManagementEnabled ?? (administratorLoginConfigured &&
          configured('NANTI_RECOMMENDATION_SUPERADMIN_USERNAME') &&
          process.env.NANTI_RECOMMENDATION_SUPERADMIN_USERNAME === process.env.NANTI_ADMIN_USERNAME),
      },
    });
  });

  router.get('/overview', async (_req, res) => {
    const [users, creators, products, liveStorefronts] = await db.$transaction([
      db.user.count(), db.creatorProfile.count(), db.creatorProduct.count(), db.creatorProfile.count({ where: live }),
    ]);
    res.json({ users, creators, products, liveStorefronts });
  });

  router.get('/products', async (req, res) => {
    const { page: requested, q } = listing.parse(req.query);
    const where = q ? { OR: [{ title: { contains: q } }, { profile: { name: { contains: q } } }] } : {};
    res.json(await db.$transaction(async tx => {
      const { skip, ...pagination } = paging(requested, await tx.creatorProduct.count({ where }));
      const rows = await tx.creatorProduct.findMany({
        where, skip, take: pageSize, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: { id: true, title: true, url: true, published: true, priceMinor: true, currency: true, hasPhoto: true,
          profile: { select: { name: true } } },
      });
      return { ...pagination, records: rows.map(({ hasPhoto, profile, ...product }) => ({
        ...product, creator: profile.name, image: hasPhoto ? '/api/admin/workspace/products/' + product.id + '/photo' : null,
      })) };
    }));
  });

  router.get('/products/:id/photo', async (req, res) => {
    const row = await db.creatorProduct.findUnique({ where: { id: identifier.parse(req.params.id) }, select: { photo: true } });
    if (!row?.photo) return res.sendStatus(404);
    res.type('image/jpeg').send(Buffer.from(row.photo));
  });

  router.patch('/products/:id/link', async (req, res) => {
    const id = identifier.parse(req.params.id);
    const input = z.strictObject({ url: z.string().trim().max(2048), expectedUrl: z.string().max(2048), reason }).parse(req.body);
    const url = safeImportUrl(input.url);
    if (url?.protocol !== 'https:' || url.port) return res.status(400).json({ error: 'Masukkan tautan produk HTTPS yang valid.' });
    const outcome = await db.$transaction(async tx => {
      const profile = await lockProductStorefront(tx, id);
      if (!profile) return 'missing';
      const current = await tx.creatorProduct.findUnique({ where: { id, profileId: profile.id },
        select: { url: true, title: true, editRevision: true, publishedData: true } });
      if (!current) return 'missing';
      if (current.url !== input.expectedUrl) return 'conflict';
      const snapshot = current.publishedData as (Prisma.InputJsonObject & { url: string; editRevision: number }) | null;
      if (current.url === input.url && (!snapshot || snapshot.url === input.url)) return 'saved';
      await tx.creatorProduct.update({ where: { id }, data: {
        url: input.url, editRevision: { increment: 1 },
        ...(snapshot && { publishedData: { ...snapshot, url: input.url,
          editRevision: snapshot.editRevision === current.editRevision ? current.editRevision + 1 : snapshot.editRevision,
        } }),
      } });
      await tx.workspaceAudit.create({ data: { actor, action: 'product_link_updated', subjectId: id, subject: current.title, reason: input.reason } });
      return 'saved';
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    if (outcome === 'missing') return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    if (outcome === 'conflict') return res.status(409).json({ error: 'Tautan sudah berubah. Muat ulang daftar produk.' });
    res.sendStatus(204);
  });

  router.post('/products/:id/unpublish', async (req, res) => {
    const id = identifier.parse(req.params.id);
    const input = z.strictObject({ reason }).parse(req.body);
    const found = await db.$transaction(async tx => {
      const profile = await lockProductStorefront(tx, id);
      if (!profile) return false;
      const current = await tx.creatorProduct.findUnique({ where: { id, profileId: profile.id }, select: { title: true } });
      if (!current) return false;
      const updated = await tx.creatorProduct.updateMany({ where: { id, published: true }, data: {
        published: false, publishedData: Prisma.DbNull, publishedPhoto: null, editRevision: { increment: 1 },
      } });
      if (updated.count) await tx.workspaceAudit.create({
        data: { actor, action: 'product_unpublished', subjectId: id, subject: current.title, reason: input.reason },
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    if (!found) return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    res.sendStatus(204);
  });

  router.get('/users', async (req, res) => {
    const { page: requested, q } = listing.parse(req.query);
    const where = q ? { OR: [{ displayName: { contains: q } }, { id: q }] } : {};
    res.json(await db.$transaction(async tx => {
      const { skip, ...pagination } = paging(requested, await tx.user.count({ where }));
      const rows = await tx.user.findMany({ where, skip, take: pageSize, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: { id: true, displayName: true, role: true, createdAt: true, creatorProfile: { select: { name: true } } },
      });
      return { ...pagination, records: rows.map(({ creatorProfile, ...user }) => ({ ...user, creator: creatorProfile?.name ?? null })) };
    }));
  });

  router.get('/users/:id', async (req, res) => {
    const row = await db.user.findUnique({ where: { id: identifier.parse(req.params.id) }, select: {
      id: true, displayName: true, role: true, createdAt: true,
      creatorProfile: { select: { name: true, handle: true, _count: { select: { products: true } } } },
    } });
    if (!row) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    res.json({ id: row.id, displayName: row.displayName, role: row.role, email: null, createdAt: row.createdAt,
      creator: row.creatorProfile?.name ?? null,
      creatorProfile: row.creatorProfile ? { name: row.creatorProfile.name, handle: row.creatorProfile.handle,
        products: row.creatorProfile._count.products } : null });
  });

  router.get('/creators', async (req, res) => {
    const { page: requested, q } = listing.parse(req.query);
    const where = q ? { name: { contains: q } } : {};
    res.json(await db.$transaction(async tx => {
      const { skip, ...pagination } = paging(requested, await tx.creatorProfile.count({ where }));
      const rows = await tx.creatorProfile.findMany({ where, skip, take: pageSize, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: { id: true, name: true, createdAt: true, user: { select: { displayName: true } }, _count: { select: { products: true } } },
      });
      return { ...pagination, records: rows.map(({ user, _count, ...creator }) => ({
        ...creator, user: user.displayName, products: _count.products,
      })) };
    }));
  });

  router.get('/storefronts', async (req, res) => {
    const { page: requested, q } = listing.parse(req.query);
    const where = q ? { name: { contains: q } } : {};
    res.json(await db.$transaction(async tx => {
      const { skip, ...pagination } = paging(requested, await tx.creatorProfile.count({ where }));
      const rows = await tx.creatorProfile.findMany({ where, skip, take: pageSize, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: { id: true, name: true, handle: true, publishedDesign: true,
          _count: { select: { products: { where: { published: true } } } } },
      });
      return { ...pagination, records: rows.map(({ publishedDesign, _count, ...storefront }) => ({
        ...storefront, published: publishedDesign !== null, products: _count.products,
      })) };
    }));
  });

  router.post('/storefronts/:id/unpublish', async (req, res) => {
    const id = identifier.parse(req.params.id);
    const input = z.strictObject({ reason }).parse(req.body);
    const found = await db.$transaction(async tx => {
      const current = await tx.creatorProfile.findUnique({ where: { id }, select: { name: true } });
      if (!current) return false;
      const updated = await tx.creatorProfile.updateMany({ where: { id, ...live }, data: {
        publishedDesign: Prisma.DbNull, publicationVersion: randomUUID(),
      } });
      if (updated.count) await tx.workspaceAudit.create({
        data: { actor, action: 'storefront_unpublished', subjectId: id, subject: current.name, reason: input.reason },
      });
      return true;
    });
    if (!found) return res.status(404).json({ error: 'Etalase tidak ditemukan.' });
    res.sendStatus(204);
  });

  router.get('/audit', async (_req, res) => {
    const orderBy = [{ createdAt: 'desc' }, { id: 'desc' }] as const;
    const [workspace, affiliate] = await db.$transaction([
      db.workspaceAudit.findMany({ take: 30, orderBy: [...orderBy],
        select: { id: true, actor: true, action: true, subject: true, reason: true, createdAt: true } }),
      db.affiliateAudit.findMany({ take: 30, orderBy: [...orderBy],
        select: { id: true, actor: true, action: true, identity: { select: { title: true } }, createdAt: true } }),
    ]);
    res.json({ workspace, affiliate: affiliate.map(({ identity, ...event }) => ({ ...event, title: identity.title })) });
  });

  return router;
}
