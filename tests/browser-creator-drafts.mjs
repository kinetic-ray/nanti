import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import sharp from 'sharp';

const vite = await createServer({
  optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client', 'react/jsx-dev-runtime'] },
  server: { host: '127.0.0.1', port: 0 },
});
await vite.listen();
const { port } = vite.httpServer.address();
let browser;
let persistent;
let profilePath;
try {
  const launchOptions = { executablePath: process.env.NANTI_BROWSER_PATH ?? '/usr/bin/chromium' };
  browser = await chromium.launch(launchOptions);
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/tests/fixtures/creator-design-studio.html`);
  await page.evaluate(async () => {
    const { creatorDraftKey, readCreatorDraft, writeCreatorDraft } = await import('/src/creator-drafts.ts');
    const key = creatorDraftKey('creator-one', 'product:create');
    const empty = await readCreatorDraft(key);
    const value = {
      id: crypto.randomUUID(), title: 'My product', photo: new Blob(['image'], { type: 'image/jpeg' }),
      url: '', description: '', category: '', color: '', productType: '', price: '', currency: 'IDR',
    };
    const revision = await writeCreatorDraft(key, empty.revision, value);
    const stored = await readCreatorDraft(key);
    if (stored.revision !== revision || stored.value.id !== value.id || await stored.value.photo.text() !== 'image') {
      throw new Error('The draft and image did not round-trip');
    }
    if ((await readCreatorDraft(creatorDraftKey('creator-two', 'product:create'))).value !== null) {
      throw new Error('The draft crossed creator identities');
    }
    const newer = await writeCreatorDraft(key, revision, { ...value, title: 'Latest' });
    for (const staleValue of [value, null]) {
      try {
        await writeCreatorDraft(key, revision, staleValue);
        throw new Error('A stale operation replaced a newer draft');
      } catch (error) {
        if (error.name !== 'DraftConflictError') throw error;
      }
    }
    await writeCreatorDraft(key, newer, null);
    if ((await readCreatorDraft(key)).value !== null) throw new Error('Discard retained the payload');
    try {
      await writeCreatorDraft(key, empty.revision, value);
      throw new Error('A stale checkpoint resurrected the discarded draft');
    } catch (error) {
      if (error.name !== 'DraftConflictError') throw error;
    }
  });
  await page.reload();
  assert.equal(await page.evaluate(async () => {
    const { creatorDraftKey, readCreatorDraft } = await import('/src/creator-drafts.ts');
    return (await readCreatorDraft(creatorDraftKey('creator-one', 'product:create'))).value;
  }), null);

  const context = page.context();
  await context.addInitScript(() => localStorage.setItem('nanti.language', 'en'));
  const creator = randomUUID();
  let profile = creator;
  let name = 'Store name';
  let design = null;
  let savedProduct;
  const productRequests = [];
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path === '/api/account/creator') {
      return route.fulfill({ json: { profile: { id: profile, name }, continued: true } });
    }
    if (path === '/api/account/creator/design') {
      if (method === 'PUT') {
        design = route.request().postDataJSON().design;
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: { design } });
    }
    if (path === '/api/account/creator/catalog/settings') {
      name = route.request().postDataJSON().name;
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/account/creator/catalog') {
      return route.fulfill({ json: { name, handle: profile, publishedDesign: null, products: savedProduct ? [savedProduct] : [] } });
    }
    if (path.startsWith('/api/account/creator/catalog/products/') && method === 'PUT') {
      const id = path.split('/').at(-1);
      const data = route.request().postDataJSON();
      productRequests.push({ id, data });
      savedProduct = { ...data, id, published: false, image: null };
      // Simulate a committed create whose acknowledgement never reaches the browser.
      if (productRequests.length === 1) return route.abort();
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/products/import') return route.fulfill({ json: { status: 'manual_required' } });
    return route.fulfill({ status: 404 });
  });

  const entry = `http://127.0.0.1:${port}/creator/studio?section=`;
  await page.setViewportSize({ width: 1280, height: 900 });
  page.setDefaultTimeout(10000);
  const button = label => page.getByRole('button', { name: label, exact: true });
  const navigation = label => page.getByRole('navigation', { name: 'Workspace navigation' })
    .getByRole('link', { name: label, exact: true });
  const backedUp = () => page.getByText('Draft backed up on this device.', { exact: true }).waitFor();
  const waitForInput = (input, value) => page.waitForFunction(([selector, expected]) =>
    document.querySelector(selector)?.value === expected, [input, value]);

  await page.goto(entry + 'products');
  await button('Add product').click();
  await page.locator('#catalog-url').fill('https://example.com/item?affiliate=original');
  await button('Import details').click();
  await page.getByText('The retailer details are unavailable. You can enter them below.').waitFor();
  await page.locator('#catalog-product-name').fill('Recoverable product');
  await page.locator('#catalog-price').fill('12.50');
  await page.locator('#catalog-currency').selectOption('USD');
  await page.locator('#catalog-category').selectOption('new');
  await page.getByLabel('Collection name').fill('New crafted collection');
  await page.getByText('Optional product details', { exact: true }).click();
  await page.getByLabel('Color', { exact: true }).fill('Blue');
  await page.getByLabel('Product type', { exact: true }).fill('Vase');
  await page.getByLabel('Description', { exact: true }).fill('Handmade');
  const image = await sharp({ create: { width: 12, height: 12, channels: 3, background: '#113355' } }).png().toBuffer();
  await page.locator('#catalog-photo').setInputFiles({ name: 'draft.png', mimeType: 'image/png', buffer: image });
  await backedUp();
  await navigation('Overview').click();
  await navigation('Products').click();
  assert.equal(await page.locator('#catalog-product-name').inputValue(), 'Recoverable product');
  await page.reload();
  await waitForInput('#catalog-product-name', 'Recoverable product');
  assert.equal(await page.getByLabel('Collection name').inputValue(), 'New crafted collection');
  assert.equal(await page.locator('#catalog-currency').inputValue(), 'USD');
  await page.getByAltText('Product photo', { exact: true }).waitFor();
  await button('Save draft').click();
  await page.getByText('Could not reach Nanti. Try again.').waitFor();
  await page.reload();
  await waitForInput('#catalog-product-name', 'Recoverable product');
  await button('Save draft').click();
  await page.getByText('Product saved.', { exact: true }).waitFor();
  assert.equal(productRequests.length, 2);
  assert.deepEqual(productRequests[0], productRequests[1]);
  assert.equal(productRequests[1].data.url, 'https://example.com/item?affiliate=original');
  assert.equal(productRequests[1].data.description, 'Handmade');
  assert.equal(productRequests[1].data.color, 'Blue');
  assert.equal(productRequests[1].data.productType, 'Vase');
  assert.ok(productRequests[1].data.photo.startsWith('/9j/'));
  assert.equal(productRequests[1].data.priceMinor, 1250);
  await page.reload();
  await button('Add product').waitFor();

  await button('Edit Recoverable product').click();
  await page.locator('#catalog-product-name').fill('Edit on device');
  await backedUp();
  await page.reload();
  await waitForInput('#catalog-product-name', 'Edit on device');
  page.once('dialog', dialog => dialog.accept());
  await button('Cancel').click();
  await button('Add product').waitFor();

  await navigation('Storefront').click();
  await page.getByLabel('Storefront name').fill('Name on device');
  await backedUp();
  await navigation('Overview').click();
  await navigation('Storefront').click();
  assert.equal(await page.getByLabel('Storefront name').inputValue(), 'Name on device');
  await page.reload();
  await waitForInput('input[name=name]', 'Name on device');
  await button('Save name').click();
  await page.getByText('Storefront name saved.', { exact: true }).waitFor();
  assert.equal(name, 'Name on device');

  await navigation('Appearance').click();
  const bold = page.locator('.studio-layout-option').filter({ hasText: 'Bold & Distinctive' });
  await bold.click();
  await backedUp();
  assert.equal(design, null);
  await page.reload();
  assert.equal(await bold.getAttribute('aria-pressed'), 'true');
  await button('Apply & save draft').click();
  await page.getByText('Design draft saved to your account.', { exact: false }).waitFor();
  assert.equal(design.layoutPreset, 'bold');

  await navigation('Storefront').click();
  await page.getByLabel('Storefront name').fill('Draft for first creator');
  await backedUp();
  profile = randomUUID();
  await page.reload();
  await waitForInput('input[name=name]', name);
  profile = creator;
  await page.reload();
  await waitForInput('input[name=name]', 'Draft for first creator');
  await button('Discard name changes').click();
  await waitForInput('input[name=name]', name);
  await page.reload();
  await waitForInput('input[name=name]', name);

  const temp = resolve(tmpdir());
  profilePath = await mkdtemp(join(temp, 'nanti-draft-browser-'));
  persistent = await chromium.launchPersistentContext(profilePath, launchOptions);
  const opened = persistent.pages()[0];
  await opened.goto(`http://127.0.0.1:${port}/`);
  await opened.evaluate(async () => {
    const { creatorDraftKey, readCreatorDraft, writeCreatorDraft } = await import('/src/creator-drafts.ts');
    const key = creatorDraftKey('process-recovery', 'name');
    const { revision } = await readCreatorDraft(key);
    await writeCreatorDraft(key, revision, 'Ready after restart');
  });
  await persistent.close();
  persistent = await chromium.launchPersistentContext(profilePath, launchOptions);
  const reopened = persistent.pages()[0];
  await reopened.goto(`http://127.0.0.1:${port}/`);
  assert.equal(await reopened.evaluate(async () => {
    const { creatorDraftKey, readCreatorDraft } = await import('/src/creator-drafts.ts');
    return (await readCreatorDraft(creatorDraftKey('process-recovery', 'name'))).value;
  }), 'Ready after restart');

  console.log('Creator draft storage and Studio browser checks passed');
} finally {
  await persistent?.close();
  await browser?.close();
  await vite.close();
  if (profilePath && dirname(resolve(profilePath)) === resolve(tmpdir())) {
    await rm(profilePath, { recursive: true, force: true, maxRetries: 3 });
  }
}
