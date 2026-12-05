import { requireTestDatabaseUrl } from './test-database-url.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

requireTestDatabaseUrl();

const baseURL = process.env.NANTI_BROWSER_BASE_URL ?? 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(baseURL).hostname)) {
  throw new Error('Run this fixture only against the disposable local MySQL browser server.');
}
const artifacts = process.env.NANTI_BROWSER_ARTIFACTS;
if (artifacts) await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.NANTI_BROWSER_PATH,
  args: ['--disable-background-networking'],
  headless: true,
});
const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
await context.addInitScript({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') });
const page = await context.newPage();
const listing = 'https://tokopedia.link/fixture-helmet?ref=e2e';
const imageUrl = 'https://images.tokopedia.net/fixtures/charger.jpg';
const previewPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF1sAAAAASUVORK5CYII=', 'base64');
let list;
let navigationList;

try {
  await page.route(imageUrl, route => route.fulfill({ contentType: 'image/png', body: previewPng }));
  const readiness = await page.request.get('/api/health');
  assert.equal(readiness.ok(), true);
  assert.equal((await readiness.json()).status, 'ready');
  await page.goto('/app');
  await page.getByRole('button', { name: 'Buat wishlist', exact: true }).click();
  const category = page.getByRole('dialog', { name: 'Kategori wishlist baru', exact: true });
  await category.getByLabel('Nama kategori wishlist').fill('Tokopedia import E2E fixture');
  await category.getByRole('button', { name: 'Simpan wishlist', exact: true }).click();
  await page.getByRole('heading', { name: 'Tokopedia import E2E fixture', exact: true }).waitFor();
  list = (await (await page.request.get('/api/wishlists')).json())
    .find(item => item.name === 'Tokopedia import E2E fixture');
  assert.ok(list?.id);

  await page.getByRole('button', { name: 'Tambah produk', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Tambah produk', exact: true });
  await form.getByLabel('Tempel tautan produk').fill(listing);
  await form.getByRole('button', { name: 'Cek link produk', exact: true }).click();
  await form.getByText('Charger INNERGIE 180W fixture', { exact: true }).waitFor();
  await form.locator('.import-preview img').evaluate(image => image.decode());
  assert.match(await form.getByLabel(/Harga satuan/u).inputValue(), /1[.,\s]?735[.,\s]?000/u);
  await form.getByText('Dari halaman toko · belum terverifikasi', { exact: true }).first().waitFor();
  if (artifacts) await page.screenshot({ path: join(artifacts, 'tokopedia-preview.png'), fullPage: true });
  await form.getByRole('button', { name: 'Simpan produk', exact: true }).click();
  const added = page.getByRole('dialog', { name: 'Barang sudah ditambahkan!', exact: true });
  await added.getByText('Charger INNERGIE 180W fixture', { exact: true }).waitFor();
  await added.locator('.product-media img').evaluate(image => image.decode());
  await added.getByRole('button', { name: 'Kenapa kamu suka barang ini?', exact: true }).click();
  const preferences = page.getByRole('dialog', { name: 'Apa yang bikin kamu suka barang ini?', exact: true });
  await preferences.getByRole('checkbox', { name: 'Desainnya', exact: true }).check();
  await preferences.getByRole('button', { name: 'Lanjut', exact: true }).click();
  const confirmed = page.getByRole('dialog', { name: 'Preferensimu sudah tersimpan!', exact: true });
  await confirmed.getByText('Prioritas utama', { exact: true }).waitFor();
  await confirmed.getByRole('button', { name: 'Kembali ke wishlist', exact: true }).click();

  const title = page.getByRole('heading', { name: 'Charger INNERGIE 180W fixture', exact: true });
  await title.waitFor();
  const saved = await (await page.request.get(`/api/wishlists/${list.id}`)).json();
  const item = saved.items.find(entry => entry.name === 'Charger INNERGIE 180W fixture');
  assert.ok(item?.id);
  assert.equal(item.priceMinor, 173_500_000);
  assert.deepEqual(item.productPreferences, { selected: ['design'], primary: 'design' });
  assert.match(item.imageKey, /^mysql\//u);
  assert.equal(item.url, listing);
  const row = page.locator('.products li').filter({ has: title });
  await row.getByText(/1\.735\.000/u).waitFor();
  const photo = row.locator('.product-media img');
  await photo.waitFor({ state: 'visible' });
  await photo.evaluate(image => image.decode());
  assert.equal(new URL(await photo.getAttribute('src'), baseURL).pathname,
    `/api/wishlists/${list.id}/items/${item.id}/uploaded-image`);
  if (artifacts) await page.screenshot({ path: join(artifacts, 'tokopedia-saved-wishlist.png'), fullPage: true });

  const storedPhoto = await page.request.get(await photo.getAttribute('src'));
  assert.equal(storedPhoto.status(), 200);
  assert.match(storedPhoto.headers()['content-type'] ?? '', /image\/jpeg/u);
  assert.equal(storedPhoto.headers()['cache-control'], 'private, no-store');
  const bytes = await storedPhoto.body();
  assert.deepEqual([...bytes.subarray(0, 2)], [0xff, 0xd8]);

  const stranger = await browser.newContext({ baseURL });
  try {
    await stranger.request.post('/api/session', { headers: { 'X-Nanti-Request': '1' }, data: {} });
    assert.equal((await stranger.request.get(`/api/wishlists/${list.id}/items/${item.id}/uploaded-image`)).status(), 404);
  } finally {
    await stranger.close();
  }
  assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
  })).violations.map(({ id }) => id)), []);

  const mutation = { 'X-Nanti-Request': '1' };
  const listPath = `/api/wishlists/${list.id}`;
  const seedItem = async (name, url) => {
    const id = crypto.randomUUID();
    const response = await page.request.post(`${listPath}/items`, {
      headers: { ...mutation, 'Idempotency-Key': id }, data: { name, url, quantity: 1, priceMinor: null },
    });
    assert.equal(response.status(), 201);
    return id;
  };
  const recoverableName = 'Saved without a photo';
  const recoveryId = await seedItem(recoverableName, listing);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const card = name => page.locator('.products li').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const recoveryCard = card(recoverableName);
  const recoveryImage = recoveryCard.locator('.product-media img');
  await recoveryImage.waitFor({ state: 'visible' });
  await recoveryImage.evaluate(image => image.decode());
  assert.match(await recoveryImage.getAttribute('src'), /\/image$/u);
  const readItem = async id => (await (await page.request.get(listPath)).json()).items.find(entry => entry.id === id);
  const recoveredKey = (await readItem(recoveryId)).imageKey;
  assert.match(recoveredKey, /^mysql\//u);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await recoveryCard.scrollIntoViewIfNeeded();
  await recoveryImage.evaluate(image => image.decode());
  assert.match(await recoveryImage.getAttribute('src'), /\/uploaded-image\?v=/u);
  await recoveryCard.getByRole('button', { name: recoverableName, exact: true }).click();
  const questionnaire = page.getByRole('dialog', { name: 'Pertimbangkan beli', exact: true });
  const questionnairePhoto = questionnaire.locator('.product-media img');
  await questionnairePhoto.waitFor({ state: 'visible' });
  await questionnairePhoto.evaluate(image => image.decode());
  await page.keyboard.press('Escape');
  await questionnaire.waitFor({ state: 'hidden' });

  await recoveryCard.locator('button:has(.icon-edit-pencil)').click();
  const edit = page.getByRole('dialog', { name: 'Edit produk', exact: true });
  await edit.getByLabel('Upload product image').setInputFiles({ name: 'manual.png', mimeType: 'image/png', buffer: previewPng });
  await edit.locator('img[src^="data:image/jpeg"]').waitFor({ state: 'visible' });
  await edit.getByRole('button', { name: 'Simpan produk', exact: true }).click();
  await edit.waitFor({ state: 'hidden' });
  const manualKey = (await readItem(recoveryId)).imageKey;
  assert.notEqual(manualKey, recoveredKey);
  await recoveryCard.scrollIntoViewIfNeeded();
  await recoveryImage.evaluate(image => image.decode());
  assert.equal(new URL(await recoveryImage.getAttribute('src'), baseURL).searchParams.get('v'), manualKey);

  const failureName = 'Unavailable photo fixture';
  const failureId = await seedItem(failureName, 'https://shopee.co.id/product/123/789');
  const failurePath = `${listPath}/items/${failureId}/image`;
  const navigationName = 'Navigation while photo is pending';
  const navigationResponse = await page.request.post('/api/wishlists', {
    headers: mutation, data: { name: navigationName, currency: 'IDR' },
  });
  assert.equal(navigationResponse.status(), 201);
  navigationList = await navigationResponse.json();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const holdImage = async route => {
    started.resolve();
    await release.promise;
    await route.continue().catch(() => {});
  };
  await page.route(failurePath, holdImage);
  const failureMedia = card(failureName).locator('.product-media');
  const chooseWishlist = async name => {
    await page.locator('.wishlist-picker-trigger').click();
    await page.getByRole('option', { name: new RegExp(name, 'u') }).click();
    await page.getByRole('heading', { name, exact: true }).waitFor({ timeout: 4000 });
  };
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await failureMedia.scrollIntoViewIfNeeded();
    await Promise.race([started.promise, page.waitForTimeout(4000).then(() => assert.fail('The photo request never started'))]);
    const before = await failureMedia.evaluate(element => [element.offsetWidth, element.offsetHeight]);
    await chooseWishlist(navigationName);
    release.resolve();
    await page.unroute(failurePath, holdImage);
    await chooseWishlist(list.name);
    await failureMedia.scrollIntoViewIfNeeded();
    await failureMedia.locator('img').waitFor({ state: 'detached' });
    assert.equal(await failureMedia.locator('span').innerText(), 'U');
    assert.deepEqual(await failureMedia.evaluate(element => [element.offsetWidth, element.offsetHeight]), before);
  } finally { release.resolve(); }
  console.log('PASS Tokopedia import, owner-only JPEGs, desktop recovery, mobile reload and questionnaire rendering, manual replacement, and fallback during navigation');
} catch (error) {
  if (artifacts) await page.screenshot({ path: join(artifacts, 'tokopedia-failure.png'), fullPage: true }).catch(() => undefined);
  throw error;
} finally {
  if (navigationList?.id) await page.request.delete(`/api/wishlists/${navigationList.id}`, {
    headers: { 'X-Nanti-Request': '1' }, data: {},
  });
  if (list?.id) await page.request.delete(`/api/wishlists/${list.id}`, {
    headers: { 'X-Nanti-Request': '1' }, data: {},
  });
  await browser.close();
}
