import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import axe from 'axe-core';
import { chromium } from 'playwright-core';

const root = new URL('../dist/web/', import.meta.url);
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  const type = { js: 'text/javascript', css: 'text/css', woff2: 'font/woff2' }[pathname.split('.').at(-1)];
  try {
    const file = await readFile(new URL(pathname.startsWith('/assets/') ? pathname.slice(1) : 'index.html', root));
    response.writeHead(200, { 'Content-Type': type ?? 'text/html; charset=utf-8' }).end(file);
  } catch {
    response.writeHead(404).end();
  }
});
const summary = { id: 'room', name: 'Fixture wishlist', currency: 'IDR' };
const footwear = { id: 'older-entry', name: 'Running shoes', url: null, quantity: 1, priceMinor: null, productPreferenceCategory: 'footwear' };
const items = { guest: [footwear], owner: [], other: [{ ...footwear, name: 'Other account item' }] };
const creates = [];
const writes = [];
let actor = 'guest';
let failCreate = false;
let failPreference = false;
let releaseSave;
let holdSave;
let holdWishlist;
let wishlistReads = 0;
const listPath = '/api/wishlists/' + summary.id;

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.NANTI_BROWSER_PATH ?? (process.platform === 'win32'
      ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/chromium'),
    headless: true,
  });
  const page = await browser.newPage({ baseURL: 'http://127.0.0.1:' + server.address().port,
    viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(6000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.addInitScript(axe.source);
  await page.addInitScript(() => localStorage.setItem('nanti.language', 'en'));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const currentActor = actor;
    const headers = currentActor === 'guest' ? {} : {
      'X-Nanti-Session-Scope': currentActor, 'X-Nanti-Session-Expires': String(Date.now() + 60_000),
    };
    if (path === '/api/account') return route.fulfill({ headers, json: {
      account: currentActor === 'guest' ? null : { email: currentActor + '@example.test', providers: [], role: 'member' },
      available: [],
    } });
    if (path === '/api/session') return route.fulfill({ headers, json: [summary] });
    if (path === listPath) {
      wishlistReads++;
      if (holdWishlist) await holdWishlist;
      return route.fulfill({ headers, json: { ...summary, items: items[currentActor], totalMinor: '2500000', unpriced: 0 } });
    }
    if (path === '/api/products/import') return route.fulfill({ json: {
      status: 'ready', merchant: 'tokopedia', name: 'Imported headphones',
      originalUrl: request.postDataJSON().url, price: { priceMinor: 2_500_000, currency: 'IDR' },
    } });
    if (path === listPath + '/items') {
      const { name, url, priceMinor, quantity } = request.postDataJSON();
      const id = request.headers()['idempotency-key'];
      assert.ok(id);
      creates.push({ id, name });
      if (failCreate) {
        failCreate = false;
        return route.fulfill({ status: 503, json: { error: 'Could not reach Nanti. Try again.' } });
      }
      if (!items[currentActor].some(item => item.id === id)) items[currentActor].push({
        id, name, url, priceMinor, quantity, ...(url && { productPreferenceCategory: 'electronics' }),
      });
      return route.fulfill({ status: 201 });
    }
    if (path.endsWith('/preferences')) {
      const item = items[currentActor].find(({ id }) => path === listPath + '/items/' + id + '/preferences');
      if (!item) return route.fulfill({ status: 404, json: {} });
      const payload = request.postDataJSON();
      writes.push({ actor: currentActor, id: item.id, ...payload });
      if (failPreference) {
        failPreference = false;
        return route.fulfill({ status: 503, json: { error: 'Could not reach Nanti. Try again.' } });
      }
      if (holdSave) await holdSave;
      item.productPreferences = payload;
      return route.fulfill({ json: payload });
    }
    if (path.endsWith('/image')) return route.fulfill({ status: 404 });
    return route.fulfill({ json: {
      '/api/prices/alerts': { unread: 0, alerts: [] },
      '/api/recommendations/notifications': { notices: [] },
    }[path] ?? [] });
  });

  const dialog = page.getByRole('dialog');
  const button = name => dialog.getByRole('button', { name, exact: true });
  const heading = name => dialog.getByRole('heading', { name, exact: true });
  const choice = (name, role = 'checkbox') => dialog.getByRole(role, { name, exact: true });
  const product = name => page.getByRole('heading', { name, exact: true });
  const add = async (name) => {
    await page.getByRole('button', { name: 'Add product', exact: true }).click();
    await button('Enter details myself').click();
    await dialog.getByLabel('Product name').fill(name);
    await button('Save product').click();
  };
  const editPreferences = async name => {
    await page.getByRole('button', { name: 'Purchase tools for ' + name, exact: true }).click();
    await button('Edit preferences').click();
    await heading('What do you like about this product?').waitFor();
  };
  const confirm = async () => {
    await heading('Your preferences are saved!').waitFor();
    await button('Back to wishlist').click();
    await dialog.waitFor({ state: 'hidden' });
  };
  const layout = async () => {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.locator('dialog[open]').count(), 1);
      assert.equal(await dialog.locator('.dialog-content').evaluate(element => element.scrollWidth <= element.clientWidth), true);
      assert.equal(await dialog.evaluate(element => element.getBoundingClientRect().width <= innerWidth), true);
    }
  };
  const switchAccount = async next => {
    actor = next;
    await Promise.all([page.waitForEvent('load'),
      page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'nanti:account-changed' })))]);
  };

  await page.goto('/app');
  await product(footwear.name).waitFor();
  failCreate = true;
  await add('Retryable lamp');
  await dialog.getByRole('alert').waitFor();
  assert.equal(await heading('Product added!').count(), 0);
  assert.equal(items.guest.length, 1);
  await button('Save product').click();
  await heading('Product added!').waitFor();
  assert.equal(creates[0].id, creates[1].id);
  await layout();
  assert.equal(await heading('Product added!').evaluate(element => element === document.activeElement), true);
  assert.equal(await dialog.locator('.product-media > span').innerText(), 'R');
  await button('Maybe later').click();
  await product('Retryable lamp').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Add product', exact: true }).evaluate(element => element === document.activeElement), true);
  assert.equal(writes.length, 0);

  await add('Dismissed product');
  await heading('Product added!').waitFor();
  await page.keyboard.press('Escape');
  await product('Dismissed product').waitFor();
  assert.equal(writes.length, 0);

  await add('Single preference');
  await button('Why do you like this product?').click();
  assert.equal(await button('Continue').isDisabled(), true);
  await choice('Design').check();
  await button('Continue').click();
  await confirm();
  assert.deepEqual(writes.at(-1).selected, ['design']);
  assert.equal(writes.at(-1).primary, 'design');

  await editPreferences(footwear.name);
  await choice('Fit').check();
  await choice('Comfort').check();
  await choice('Design').check();
  await button('Continue').click();
  await choice('Fit', 'radio').check();
  await button('Back').click();
  assert.equal(await choice('Fit').isChecked(), true);
  assert.equal(await choice('Comfort').isChecked(), true);
  await choice('Fit').uncheck();
  await button('Continue').click();
  assert.equal(await choice('Fit', 'radio').count(), 0);
  assert.equal(await button('Save preferences').isDisabled(), true);
  await choice('Comfort', 'radio').check();
  await layout();
  assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document.querySelector('dialog[open]'), {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
  })).violations.map(({ id }) => id)), []);
  failPreference = true;
  await button('Save preferences').click();
  await dialog.getByRole('alert').getByText('Could not save your preferences. Try saving again.').waitFor();
  assert.equal(await choice('Comfort', 'radio').isChecked(), true);
  const writesBeforeRetry = writes.length;
  holdSave = new Promise(resolve => { releaseSave = resolve; });
  await dialog.locator('form').evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
  await button('Saving…').waitFor();
  assert.equal(await button('Saving…').isDisabled(), true);
  await page.keyboard.press('Escape');
  assert.equal(await dialog.isVisible(), true);
  releaseSave();
  holdSave = undefined;
  await confirm();
  assert.equal(writes.length, writesBeforeRetry + 1);
  assert.equal(items.guest.filter(item => item.id === footwear.id).length, 1);
  await page.reload();
  await page.getByRole('button', { name: 'Purchase tools for ' + footwear.name, exact: true }).click();
  await dialog.getByRole('img', { name: 'Top priority', exact: true }).waitFor();
  assert.equal(await dialog.getByText('Top priority', { exact: true }).count(), 0);
  const preferenceSummary = dialog.locator('.product-preference-summary');
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const geometry = await preferenceSummary.evaluate(list => ({
      columns: getComputedStyle(list).gridTemplateColumns.trim().split(/\s+/).length,
      overflow: list.scrollWidth > list.clientWidth || [...list.children].some(item => item.scrollWidth > item.clientWidth + 1),
      badgeAligned: [...list.querySelectorAll('.product-preference-primary')].every(badge => {
        const label = badge.parentElement.querySelector('.product-preference-label').getBoundingClientRect();
        const badgeBox = badge.getBoundingClientRect();
        return label.right <= badgeBox.left && badgeBox.right <= badge.parentElement.getBoundingClientRect().right;
      }),
    }));
    assert.equal(geometry.columns, 2, `Expected two preference columns at ${width}px`);
    assert.equal(geometry.overflow, false, `Preference summary overflowed at ${width}px`);
    assert.equal(geometry.badgeAligned, true, `Priority badge overlapped its label at ${width}px`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Edit preferences').click();
  await button('Continue').click();
  assert.equal(await choice('Comfort', 'radio').isChecked(), true);
  await choice('Design', 'radio').check();
  await button('Save preferences').click();
  await confirm();
  assert.equal(writes.at(-1).primary, 'design');

  await editPreferences(footwear.name);
  const unsure = 'I’m interested, but I’m not sure why yet';
  await choice(unsure).check();
  assert.equal(await choice('Design').isChecked(), false);
  await choice('Fit').check();
  assert.equal(await choice(unsure).isChecked(), false);
  await choice(unsure).check();
  await button('Save preferences').click();
  await confirm();
  assert.deepEqual(writes.at(-1).selected, ['unsure']);
  assert.equal(writes.at(-1).primary, null);

  await editPreferences(footwear.name);
  await button('Clear preferences').click();
  await heading('Clear product preferences?').waitFor();
  await button('Clear preferences').click();
  await confirm();
  assert.deepEqual(writes.at(-1).selected, []);
  await page.getByRole('button', { name: 'Purchase tools for ' + footwear.name, exact: true }).click();
  await dialog.getByText('No product preferences saved yet.', { exact: true }).waitFor();
  await button('Close').click();

  await switchAccount('owner');
  await page.getByRole('button', { name: 'Add product', exact: true }).click();
  await dialog.getByLabel('Paste a product link').fill('https://www.tokopedia.com/shop/headphones');
  await button('Check product link').click();
  await dialog.getByLabel('Product name').waitFor();
  let releaseWishlist;
  holdWishlist = new Promise(resolve => { releaseWishlist = resolve; });
  await button('Save product').click();
  await heading('Product added!').waitFor();
  await button('Why do you like this product?').click();
  await heading('What do you like about this product?').waitFor();
  await dialog.getByText('Loading saved product details…', { exact: true }).waitFor({ state: 'attached' });
  assert.equal(await choice('Design').count(), 0);
  releaseWishlist();
  holdWishlist = undefined;
  await choice('Technical specifications').check();
  const beforeRefresh = wishlistReads;
  await button('Continue').click();
  await confirm();
  await product('Imported headphones').waitFor();
  assert.ok(wishlistReads > beforeRefresh);
  await page.getByRole('button', { name: 'Purchase tools for Imported headphones', exact: true }).click();
  await dialog.getByRole('listitem').filter({ hasText: 'Technical specifications' }).waitFor();
  await button('Edit preferences').click();
  await choice('Technical specifications').uncheck();
  await choice('Quality').check();
  holdSave = new Promise(resolve => { releaseSave = resolve; });
  const started = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/preferences'));
  await button('Save preferences').click();
  await started;
  await switchAccount('other');
  releaseSave();
  holdSave = undefined;
  await product('Other account item').waitFor();
  assert.equal(await product('Imported headphones').count(), 0);
  assert.equal(await dialog.count(), 0);
  assert.deepEqual(pageErrors, []);
  console.log('Product preference browser flow passed at 320px, 360px, 390px, and 1280px');
} finally {
  await browser?.close();
  server.close();
}
