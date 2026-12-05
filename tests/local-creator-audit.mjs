import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createApp } from '../server/app.ts';
import { connectDatabase } from '../server/database.ts';
import { prismaAccounts, tokenHash } from '../server/prisma-accounts.ts';
import { prismaWishlists } from '../server/prisma-wishlists.ts';
import { requireTestDatabaseUrl } from './test-database-url.mjs';

const databaseUrl = requireTestDatabaseUrl();
const url = new URL(databaseUrl);

if (url.protocol !== 'mysql:' ||
    url.hostname !== '127.0.0.1' ||
    url.pathname !== '/nanti_dev' ||
    url.search || url.hash) {
  throw new Error('Unsafe audit database');
}

const db = connectDatabase(databaseUrl);
const userId = randomUUID();
const token = randomBytes(32).toString('base64url');

let browser;
let server;

try {
  const app = createApp({
    repository: prismaWishlists(db),
    consumer: {
      accounts: prismaAccounts(db),
      providers: {}
    },
    preview: async () => null,
    secret: randomBytes(32).toString('hex'),
    secureCookies: false,
    webRoot: fileURLToPath(new URL('../dist/web/', import.meta.url))
  });

  server = createServer(app).listen(0, '127.0.0.1');
  await once(server, 'listening');

  const baseURL = 'http://127.0.0.1:' + server.address().port;

  await db.user.create({
    data: {
      id: userId,
      displayName: 'Creator Audit',
      creatorProfile: {
        create: { name: 'Studio Audit' }
      },
      sessions: {
        create: {
          tokenHash: tokenHash(token),
          verifiedAt: new Date(),
          expiresAt: new Date(Date.now() + 3600000)
        }
      }
    }
  });

  browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: false
  });

  const context = await browser.newContext({
    baseURL,
    viewport: null
  });

  await context.addCookies([{
    name: 'nanti-user',
    value: token,
    url: baseURL,
    httpOnly: true,
    sameSite: 'Lax'
  }]);

  const page = await context.newPage();
  await page.goto('/creator/studio');

  console.log('AUDIT READY: ' + baseURL);
  console.log('Session expires in 60 minutes.');
  console.log('Close the audit browser when finished.');

  await once(browser, 'disconnected');

} finally {
  await browser?.close();
  if (server) {
    await new Promise(resolve => server.close(resolve));
  }
  await db.user.deleteMany({ where: { id: userId } });
  await db.$disconnect();
  console.log('Audit fixture cleaned up.');
}
