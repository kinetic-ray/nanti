import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { createApp } from '../server/app.ts';
import { connectDatabase } from '../server/database.ts';
import { prismaAccounts, tokenHash } from '../server/prisma-accounts.ts';
import { prismaWishlists } from '../server/prisma-wishlists.ts';
import { requireTestDatabaseUrl } from './test-database-url.mjs';

const db = connectDatabase(requireTestDatabaseUrl());
const userId = randomUUID();
const token = randomBytes(32).toString('base64url');
const app = createApp({ repository: prismaWishlists(db), consumer: { accounts: prismaAccounts(db), providers: {} },
  preview: async () => null, secret: 'creator-product-management-test', secureCookies: false,
  webRoot: fileURLToPath(new URL('../dist/web/', import.meta.url)) });
const server = createServer(app).listen(0, '127.0.0.1');
await once(server, 'listening');
const baseURL = 'http://127.0.0.1:' + server.address().port;
const productStudio = '/creator/studio?section=products';
const catalogApi = '/api/account/creator/catalog';
const widths = [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920];
const screenshotDirectory = process.env.NANTI_CREATOR_PRODUCT_SCREENSHOTS;
if (screenshotDirectory) await mkdir(screenshotDirectory, { recursive: true });
const image = await sharp(fileURLToPath(new URL('../src/assets/account-editorial.webp', import.meta.url)))
  .resize(900, 640, { position: 'attention' }).jpeg().toBuffer();
const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const affiliateUrl = 'https://shope.ee/desk?affiliate=creator-42&campaign=a%2Bb&src=studio';
const errors = [];
let browser;
try {
  const account = await db.user.create({ data: { id: userId, creatorProfile: { create: { name: 'Everyday Studio' } },
    sessions: { create: { tokenHash: tokenHash(token), verifiedAt: new Date(), expiresAt: new Date(Date.now() + 300000) } } },
    include: { creatorProfile: true } });
  const store = '/store/' + account.creatorProfile.handle;
  browser = await chromium.launch({ executablePath: process.env.NANTI_BROWSER_PATH ??
    (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined) });
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 860 } });
  await context.addCookies([{ name: 'nanti-user', value: token, url: baseURL }]);
  await context.addInitScript(() => localStorage.setItem('nanti.language', 'en'));
  await context.addInitScript({ path: axe });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  const guest = await browser.newContext({ baseURL, viewport: { width: 390, height: 860 } });
  await guest.addInitScript(() => localStorage.setItem('nanti.language', 'en'));
  await guest.addInitScript({ path: axe });
  const visitor = await guest.newPage();
  visitor.setDefaultTimeout(12000);
  visitor.on('pageerror', error => errors.push(error.message));
  let imports = 0;
  await context.route('**/api/products/import', route => {
    imports++;
    return route.fulfill({ status: 503, json: { error: 'Importer unavailable' } });
  });
  let outbound = 0;
  page.on('request', request => { if (request.url().startsWith('https://shope.ee/')) outbound++; });
  const button = (target, name) => target.getByRole('button', { name, exact: true });
  const row = name => page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });
  const shownPhoto = page.getByRole('img', { name: 'Product photo', exact: true });
  const title = page.getByLabel('Product name', { exact: true });
  const affiliate = page.getByLabel('Affiliate link', { exact: true });
  const price = page.getByLabel('Reference price', { exact: true });
  const recommendation = page.getByLabel('Recommendation (optional)', { exact: true });
  const setPhoto = (name = 'catalog.jpg', buffer = image) => page.locator('#catalog-photo')
    .setInputFiles({ name, mimeType: 'image/jpeg', buffer });
  const backup = () => page.getByText('Draft backed up on this device.', { exact: true }).waitFor();
  const audit = async (target, selector) => assert.deepEqual(await target.evaluate(async selector =>
    (await window.axe.run(selector, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } }))
      .violations.map(({ id, nodes }) => ({ id, elements: nodes.map(node => node.target) })), selector), []);
  const layout = async (target, label) => {
    for (const width of widths) {
      await target.setViewportSize({ width, height: 860 });
      assert.ok(await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + ' overflows at ' + width);
    }
  };

  await page.goto(productStudio);
  await button(page, 'Add product').waitFor();
  const start = performance.now();
  await button(page, 'Add product').click();
  await title.waitFor();
  await title.fill('Everyday desk bag');
  assert.ok(await title.evaluate(element => element === document.activeElement));
  await affiliate.fill(affiliateUrl);
  await page.getByText('Shopee', { exact: true }).waitFor();
  await setPhoto();
  await shownPhoto.waitFor();
  await price.fill('12500.75');
  await recommendation.fill('A practical carry for work.\n\nFits a small laptop.');
  await button(page, 'Save and add another').click();
  await page.waitForFunction(() => document.querySelector('#catalog-product-name')?.value === '' &&
    document.activeElement?.id === 'catalog-product-name');
  const measurements = { elapsedSeconds: Number(((performance.now() - start) / 1000).toFixed(2)), interactions: 7,
    scope: 'Chromium automated editor, manual fields, local fixture photo, 390 px, save and add another' };
  assert.equal(await affiliate.inputValue(), '');
  assert.equal(await shownPhoto.count(), 0);
  assert.equal(imports, 0);
  assert.equal(outbound, 0);

  await title.fill('Local-only draft');
  await affiliate.fill('https://example.com/warm-light?ref=creator');
  await recommendation.fill('Keep the draft through navigation and an offline save.');
  await backup();
  await page.goto('/creator/studio');
  await page.goto(productStudio);
  assert.equal(await title.inputValue(), 'Local-only draft');
  await page.reload();
  await recommendation.waitFor();
  assert.equal(await recommendation.inputValue(), 'Keep the draft through navigation and an offline save.');
  await context.setOffline(true);
  await button(page, 'Save product').click();
  await page.getByText('Could not reach Nanti. Try again.', { exact: true }).waitFor();
  await context.setOffline(false);
  await button(page, 'Import details').click();
  await page.getByText('Could not import retailer details. Enter them below or try again.', { exact: true }).waitFor();
  assert.equal(await title.inputValue(), 'Local-only draft');
  await setPhoto();
  await shownPhoto.waitFor();
  const previous = await shownPhoto.getAttribute('src');
  await setPhoto('broken.jpg', Buffer.from('Not an image'));
  await page.getByText('Could not process the replacement. Your previous photo is still selected.').waitFor();
  assert.equal(await shownPhoto.getAttribute('src'), previous);
  await button(page, 'Square crop').click();
  await page.waitForFunction(() => {
    const image = document.querySelector('.aw-edit-photo');
    return image?.naturalWidth > 0 && image.naturalWidth === image.naturalHeight;
  });
  if (screenshotDirectory) {
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    await page.screenshot({ path: join(screenshotDirectory, 'mobile-product-editor.png'), fullPage: true });
  }
  await audit(page, '.creator-product-form');
  await layout(page, 'Product editor');
  await page.locator('#catalog-price').fill('-7');
  await button(page, 'Save product').click();
  await page.getByText('Enter a price from 0 to 21,474,836.47.').waitFor();
  await page.locator('#catalog-price').fill('0');

  const saves = url => /^\/api\/account\/creator\/catalog\/products\/[^/]+$/u.test(url.pathname);
  await page.route(saves, route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 503, json: { error: 'Save temporarily unavailable.' } }) : route.continue());
  await button(page, 'Save product').click();
  await page.getByText('Could not save the product. Your draft is still here. Try again.', { exact: true }).waitFor().catch(async failure => {
    console.error('Product save status', await page.getByRole('alert').allTextContents(), page.url());
    throw failure;
  });
  assert.equal(await title.inputValue(), 'Local-only draft');
  await page.unroute(saves);
  await button(page, 'Save product').click();
  await row('Local-only draft').waitFor();
  await page.getByRole('searchbox', { name: 'Search products' }).fill('desk bag');
  assert.equal(await page.locator('tbody tr').count(), 1);
  await page.getByLabel('Source', { exact: true }).selectOption('other');
  await page.getByText('No products match your filters.').waitFor();
  await page.getByLabel('Source', { exact: true }).selectOption('all');
  await button(row('Everyday desk bag'), 'Duplicate Everyday desk bag').click();
  await affiliate.waitFor();
  assert.equal(await affiliate.inputValue(), affiliateUrl);
  await shownPhoto.waitFor();
  await title.fill('Second desk bag');
  await button(page, 'Save product').click();
  await row('Second desk bag').waitFor();
  assert.equal(await page.getByRole('searchbox', { name: 'Search products' }).inputValue(), 'desk bag');
  await page.getByRole('searchbox', { name: 'Search products' }).fill('');
  await row('Second desk bag').waitFor();
  await row('Second desk bag').getByText('Draft', { exact: true }).waitFor();

  await button(row('Everyday desk bag'), 'Feature Everyday desk bag').click();
  await row('Everyday desk bag').getByText('Featured', { exact: true }).waitFor();
  await button(page, 'Manage collections').click();
  await button(page, 'Create collection').click();
  await page.getByLabel('Collection name').fill('Desk favorites');
  await page.getByLabel('Description (optional)').fill('Useful gear for a calm workspace.');
  const picker = page.getByLabel('Add products');
  for (const label of ['Everyday desk bag', 'Second desk bag']) {
    await picker.selectOption({ label });
    await button(page, 'Add to collection').click();
  }
  await button(page, 'Move up Second desk bag').click();
  await page.getByLabel('Cover image').selectOption({ label: 'Second desk bag' });
  await page.getByLabel('Show collection on website').check();
  await audit(page, '.creator-collection-editor');
  await button(page, 'Save collection').click();
  await page.getByText('Collection saved.', { exact: true }).waitFor();
  await button(page, 'Back to products').click();
  await row('Local-only draft').getByRole('checkbox', { name: 'Select Local-only draft' }).check();
  await page.getByLabel('Collection for selected products').selectOption({ label: 'Desk favorites' });
  await button(page, 'Add selected to collection').click();
  await page.getByText('Selected products added to the collection.', { exact: true }).waitFor();
  await row('Local-only draft').getByRole('checkbox', { name: 'Select Local-only draft' }).check();
  await page.getByLabel('Collection for selected products').selectOption({ label: 'Desk favorites' });
  await button(page, 'Remove selected from collection').click();
  await page.getByText('Selected products removed from the collection.', { exact: true }).waitFor();

  await row('Everyday desk bag').getByRole('checkbox', { name: 'Select Everyday desk bag' }).check();
  await row('Second desk bag').getByRole('checkbox', { name: 'Select Second desk bag' }).check();
  await button(page, 'Publish').click();
  await row('Everyday desk bag').getByText('Ready to publish', { exact: true }).waitFor();
  await row('Second desk bag').getByText('Ready to publish', { exact: true }).waitFor();
  await layout(page, 'Product catalog');
  if (screenshotDirectory) {
    await page.setViewportSize({ width: 1440, height: 860 });
    await page.screenshot({ path: join(screenshotDirectory, 'desktop-product-catalog.png'), fullPage: true });
  }

  const headers = { 'X-Nanti-Request': '1' };
  const catalog = await (await page.request.get(catalogApi)).json();
  const privateProduct = catalog.products.find(item => item.title === 'Local-only draft');
  const first = catalog.products.find(item => item.title === 'Everyday desk bag');
  assert.equal(first.url, affiliateUrl);
  const saved = await page.request.put(catalogApi + '/content', { headers, data: {
    revision: catalog.contentRevision, about: [{
      id: randomUUID(), version: 1, type: 'featured', title: 'Things I recommend', hidden: false,
      productIds: [first.id, privateProduct.id],
    }],
  } });
  assert.equal(saved.status(), 200);
  await page.goto('/creator/studio?section=storefront');
  await button(page, 'Publish storefront').click();
  await page.getByText('Storefront published.', { exact: true }).waitFor();
  await visitor.goto(store + '/home');
  await visitor.getByRole('heading', { name: 'Featured products' }).waitFor();
  await visitor.getByRole('link', { name: 'View collection' }).click();
  await visitor.getByRole('button', { name: 'View product Second desk bag' }).waitFor();
  assert.equal(await visitor.getByRole('button', { name: 'View product Everyday desk bag' }).count(), 1);
  const rendered = await visitor.locator('.storefront-product h3').allTextContents();
  assert.deepEqual(rendered, ['Second desk bag', 'Everyday desk bag']);
  assert.equal(await visitor.getByText('Local-only draft').count(), 0);
  await button(visitor, 'View product Everyday desk bag').click();
  const productDialog = visitor.getByRole('dialog', { name: 'Everyday desk bag' });
  assert.equal(await productDialog.getByRole('link', { name: /Open retailer/u }).getAttribute('href'), affiliateUrl);
  assert.equal(await productDialog.getByText('A practical carry for work.', { exact: false }).textContent(),
    'A practical carry for work.\n\nFits a small laptop.');
  await visitor.keyboard.press('Escape');
  await visitor.goto(store + '/about');
  await visitor.getByRole('heading', { name: 'Things I recommend' }).waitFor();
  assert.equal(await visitor.getByText('Local-only draft').count(), 0);
  await audit(visitor, '.creator-website');
  await layout(visitor, 'Public About Me');

  if (screenshotDirectory) {
    await visitor.goto(store + '/home');
    await visitor.getByRole('heading', { name: 'Curated collections' }).waitFor();
    await visitor.setViewportSize({ width: 1440, height: 860 });
    await visitor.screenshot({ path: join(screenshotDirectory, 'desktop-public-collections.png'), fullPage: true });
    await writeFile(join(screenshotDirectory, 'product-entry-measurement.json'), JSON.stringify(measurements, null, 2) + '\n');
  }
  assert.deepEqual(errors, []);
  console.log('PASS product entry, drafts, duplication, catalog, collections and public integration at ' + widths.join(', ') + ' px');
  console.log(JSON.stringify(measurements));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await db.user.deleteMany({ where: { id: userId } });
  await db.$disconnect();
}
