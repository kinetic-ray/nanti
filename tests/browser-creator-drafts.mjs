import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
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
const artifacts = process.env.NANTI_CREATOR_DRAFT_ARTIFACTS;
if (artifacts) await mkdir(artifacts, { recursive: true });
let browser;
let persistent;
let profilePath;
let page;
try {
  const launchOptions = { executablePath: process.env.NANTI_BROWSER_PATH ?? '/usr/bin/chromium' };
  browser = await chromium.launch(launchOptions);
  const context = await browser.newContext();
  page = await context.newPage();
  await page.route(url => url.pathname === '/api/account/creator/catalog/content' &&
    url.searchParams.get('creatorProfileId') === 'fixture-owner',
  route => route.fulfill({ json: { content: {} } }));
  page.on('pageerror', error => console.error(error.message));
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
    const opening = indexedDB.open('nanti-creator-drafts', 1);
    const db = await new Promise((resolve, reject) => {
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    const incompatibleKey = creatorDraftKey('newer-app', 'name');
    const legacyKey = creatorDraftKey('legacy-creator', 'product:create');
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('drafts', 'readwrite');
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore('drafts').put({ version: 99, revision: 'new-format', value: 'Keep this' },
        [incompatibleKey.owner, incompatibleKey.kind]);
      transaction.objectStore('drafts').put({
        version: 1, revision: 'legacy', value: { ...value, url: 'https://old-user:old-password@' },
      }, [legacyKey.owner, legacyKey.kind]);
    });
    const scrubbed = await readCreatorDraft(legacyKey);
    if (scrubbed.value.url !== 'https://' || scrubbed.value.title !== value.title || scrubbed.revision === 'legacy') {
      throw new Error('Legacy URL credentials were not cleared without losing the rest of the draft');
    }
    await new Promise((resolve, reject) => {
      const request = db.transaction('drafts').objectStore('drafts').get([legacyKey.owner, legacyKey.kind]);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => request.result.value.url === 'https://' ? resolve() : reject(new Error('Legacy credentials remain at rest'));
    });
    db.close();
    for (const operation of [
      () => readCreatorDraft(incompatibleKey),
      () => writeCreatorDraft(incompatibleKey, 'new-format', null),
    ]) {
      try {
        await operation();
        throw new Error('An unsupported schema was accepted');
      } catch (error) {
        if (error.message !== 'Creator draft format is unsupported') throw error;
      }
    }
  });
  await page.reload();
  assert.equal(await page.evaluate(async () => {
    const { creatorDraftKey, readCreatorDraft } = await import('/src/creator-drafts.ts');
    return (await readCreatorDraft(creatorDraftKey('creator-one', 'product:create'))).value;
  }), null);

  await context.addInitScript(() => localStorage.setItem('nanti.language', 'en'));
  const creator = randomUUID();
  let profile = creator;
  let sessionExpired = false;
  let name = 'Store name';
  let design = null;
  let savedProduct;
  const productRequests = [];
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path === '/api/account/creator') {
      if (sessionExpired) return route.fulfill({ status: 401, json: { error: 'Sign in to continue.' } });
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
  const backupNotice = currentPage => currentPage.getByText('Draft backed up on this device.', { exact: true })
    .and(currentPage.locator(':visible'));
  const backedUp = () => backupNotice(page).waitFor();
  const storedDraftValue = (key, field) => page.evaluate(async ([owner, kind, property]) => {
    const opening = indexedDB.open('nanti-creator-drafts', 1);
    const record = await new Promise((resolve, reject) => {
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        const request = db.transaction('drafts').objectStore('drafts').get([owner, kind]);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => { db.close(); resolve(request.result); };
      };
    });
    return record?.value?.[property];
  }, [key.owner, key.kind, field]);
  const holdDraftWrites = () => page.evaluate(async () => {
    const opening = indexedDB.open('nanti-creator-drafts', 1);
    const db = await new Promise((resolve, reject) => {
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => resolve(opening.result);
    });
    let held = true;
    window.releaseDraftWrites = () => { held = false; };
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('drafts', 'readwrite');
      const store = transaction.objectStore('drafts');
      let armed = false;
      transaction.onabort = () => reject(transaction.error);
      transaction.oncomplete = () => db.close();
      const keepOpen = () => {
        const request = store.get(['test-write-gate', 'name']);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          if (!held) return;
          keepOpen();
          if (!armed) { armed = true; resolve(); }
        };
      };
      keepOpen();
    });
  });
  const waitForInput = (input, value) => page.waitForFunction(([selector, expected]) =>
    document.querySelector(selector)?.value === expected, [input, value]);

  await page.goto(entry + 'products');
  await page.locator('.aw-filter-row input').waitFor();
  assert.equal(await page.locator('.aw-filter-row input').evaluate(element => getComputedStyle(element).minHeight), '40px');
  await page.setViewportSize({ width: 390, height: 850 });
  assert.equal(await page.locator('.aw-filter-row input').evaluate(element => getComputedStyle(element).minHeight), '44px');
  await page.setViewportSize({ width: 1280, height: 900 });
  await button('Add product').click();
  await page.evaluate(() => document.fonts.ready);
  const savePosition = () => button('Save product').evaluate(element => element.getBoundingClientRect().top + scrollY);
  const initialSavePosition = await savePosition();
  await page.locator('#catalog-product-name').fill('Layout checkpoint');
  await backedUp();
  assert.equal(await savePosition(), initialSavePosition, 'Durable status should not move the save button');
  const dimensions = async (selector, expected) => {
    const actual = await page.locator(selector).evaluate((element, keys) => {
      const style = getComputedStyle(element);
      return Object.fromEntries(keys.map(key => [key, style[key]]));
    }, Object.keys(expected));
    assert.deepEqual(actual, expected, selector);
  };
  const widths = [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920];
  async function noHorizontalOverflow(section) {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
      `${section} overflows at ${page.viewportSize().width}px`);
  }
  await page.locator('#catalog-url').fill('https://example.com/item?affiliate=' + 'a'.repeat(1800));
  await page.locator('#catalog-product-name').fill('Koleksi perlengkapan rumah dengan nama yang sangat panjang '.repeat(2));
  await page.getByText('Optional product details', { exact: true }).click();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await dimensions('#catalog-url', { minHeight: '48px', paddingInlineStart: '14px', fontSize: '16px', borderRadius: '8px' });
    await dimensions('#catalog-recommendation', { minHeight: '160px', fontSize: '16px' });
    await dimensions('label[for=catalog-url]', { fontWeight: '600' });
    await dimensions('.aw-fields:has(#catalog-price)', { gap: '24px' });
    await dimensions('.aw-field:has(> #catalog-price)', { gap: '8px' });
    await noHorizontalOverflow('New product');
    if (width <= 430) assert.ok((await button('Import details').boundingBox()).height >= 44, 'Mobile import target');
    if (artifacts && [320, 390, 1440].includes(width)) {
      await page.screenshot({ path: join(artifacts, `product-${width}.png`), fullPage: true });
    }
  }
  await page.locator('#catalog-url').focus();
  await page.keyboard.press('Tab');
  await dimensions('button:focus-visible', { outlineWidth: '3px' });
  console.log('PASS creator form measurements and no horizontal overflow across nine widths');
  await page.getByText('Optional product details', { exact: true }).click();
  await page.locator('#catalog-url').fill('https://example.com/item?affiliate=original');
  await button('Import details').click();
  await page.getByText('The retailer details are unavailable. You can enter them below.').waitFor();
  await page.locator('#catalog-product-name').fill('Recoverable product');
  await page.locator('#catalog-price').fill('12.50');
  await page.locator('#catalog-currency').selectOption('USD');
  await page.getByText('Optional product details', { exact: true }).click();
  await page.locator('#catalog-category').selectOption('new');
  await page.getByLabel('Category name').fill('New crafted collection');
  await page.getByLabel('Color', { exact: true }).fill('Blue');
  await page.getByLabel('Product type', { exact: true }).fill('Vase');
  await page.getByLabel('Recommendation (optional)', { exact: true }).fill('Handmade');
  const image = await sharp({ create: { width: 12, height: 12, channels: 3, background: '#113355' } }).png().toBuffer();
  await page.locator('#catalog-photo').setInputFiles({ name: 'draft.png', mimeType: 'image/png', buffer: image });
  await page.getByAltText('Product photo', { exact: true }).waitFor();
  await backedUp();
  await navigation('Overview').click();
  await navigation('Products').click();
  assert.equal(await page.locator('#catalog-product-name').inputValue(), 'Recoverable product');
  await page.reload();
  await waitForInput('#catalog-product-name', 'Recoverable product');
  assert.equal(await page.getByLabel('Category name').inputValue(), 'New crafted collection');
  assert.equal(await page.locator('#catalog-currency').inputValue(), 'USD');
  await page.getByAltText('Product photo', { exact: true }).waitFor();
  await button('Save product').click();
  await page.getByText('Could not reach Nanti. Try again.').waitFor();
  await page.reload();
  await waitForInput('#catalog-product-name', 'Recoverable product');
  await button('Save product').click();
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
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await noHorizontalOverflow('Edit product');
  }
  await page.reload();
  await waitForInput('#catalog-product-name', 'Edit on device');
  page.once('dialog', dialog => dialog.accept());
  await button('Cancel').click();
  await button('Add product').waitFor();

  await navigation('Storefront').click();
  await dimensions('input[name=name]', { minHeight: '48px', fontSize: '16px', paddingInlineStart: '14px' });
  await dimensions('#storefront-name-hint', { fontSize: '13px' });
  await page.getByLabel('Storefront name').fill('Name on device');
  await backedUp();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await noHorizontalOverflow('Storefront settings');
    if (artifacts && [390, 1440].includes(width)) {
      await page.screenshot({ path: join(artifacts, `settings-${width}.png`), fullPage: true });
    }
  }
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
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await noHorizontalOverflow('Appearance editor');
  }
  assert.equal(design, null);
  await page.reload();
  assert.equal(await bold.getAttribute('aria-pressed'), 'true');
  await button('Save draft').click();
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

  await page.locator('input[name=name]').evaluate(input => {
    const put = IDBObjectStore.prototype.put;
    window.checkpointWrites = 0;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'drafts') window.checkpointWrites++;
      return put.apply(this, args);
    };
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (let i = 0; i < 24; i++) {
      setValue.call(input, 'Rapid input ' + i);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await navigation('Overview').click();
  await navigation('Storefront').click();
  await backedUp();
  assert.ok(await page.evaluate(() => window.checkpointWrites) <= 2, 'Rapid input only writes the newest queued checkpoint');
  await page.reload();
  await waitForInput('input[name=name]', 'Rapid input 23');
  await button('Discard name changes').click();
  await waitForInput('input[name=name]', name);

  await page.goto(entry + 'products');
  await button('Add product').click();
  await page.locator('#catalog-product-name').fill('Initial product draft');
  await backedUp();
  await holdDraftWrites();
  await page.locator('#catalog-url').fill('https://draft-user:draft-password@example.com/product?affiliate=ok');
  await page.locator('#catalog-product-name').fill('Keep the title');
  await page.getByText('Backing up on this device…', { exact: true }).waitFor();
  assert.equal(await backupNotice(page).count(), 0, 'An older backup must not acknowledge newer input');
  await page.evaluate(() => window.releaseDraftWrites());
  await backedUp();
  assert.equal(await storedDraftValue({ owner: creator, kind: 'product:create' }, 'url'),
    'https://example.com/product?affiliate=ok');

  await page.locator('#catalog-photo').setInputFiles({
    name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('photo bytes unavailable'),
  });
  await page.getByText('Select the photo again or continue without it.', { exact: true }).waitFor();
  await backedUp();
  await page.reload();
  await waitForInput('#catalog-product-name', 'Keep the title');
  await page.getByText('Select the photo again or continue without it.', { exact: true }).waitFor();
  await page.locator('#catalog-photo').setInputFiles({ name: 'replacement.png', mimeType: 'image/png', buffer: image });
  await page.getByAltText('Product photo', { exact: true }).waitFor();
  await backedUp();
  await page.reload();
  await page.getByAltText('Product photo', { exact: true }).waitFor();

  await navigation('Storefront').click();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches && matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  await context.setOffline(true);
  await page.getByLabel('Storefront name').fill('Offline checkpoint');
  await backedUp();
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  await context.setOffline(false);
  sessionExpired = true;
  await page.reload();
  await page.getByRole('link', { name: 'Sign in to Nanti' }).waitFor();
  assert.equal(await page.locator('input[name=name]').count(), 0);
  sessionExpired = false;
  await page.reload();
  await waitForInput('input[name=name]', 'Offline checkpoint');

  const otherTab = await context.newPage();
  await otherTab.goto(entry + 'storefront');
  await otherTab.waitForFunction(() => document.querySelector('input[name=name]')?.value === 'Offline checkpoint');
  await otherTab.getByLabel('Storefront name').fill('Newer tab checkpoint');
  await backupNotice(otherTab).waitFor();
  await page.getByLabel('Storefront name').fill('Older tab changes');
  await page.getByText('The draft changed in another tab.', { exact: false }).waitFor();
  await page.reload();
  await waitForInput('input[name=name]', 'Newer tab checkpoint');
  await otherTab.close();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'drafts' && window.simulateQuota) throw new DOMException('Test storage quota', 'QuotaExceededError');
      return put.apply(this, args);
    };
    window.simulateQuota = true;
  });
  await page.getByLabel('Storefront name').fill('Retain after quota error');
  await page.getByText('Draft backup is unavailable on this device.', { exact: false }).waitFor();
  assert.equal(await backupNotice(page).count(), 0);
  await page.evaluate(() => { window.simulateQuota = false; });
  await button('Retry draft backup').click();
  await backedUp();
  await page.reload();
  await waitForInput('input[name=name]', 'Retain after quota error');

  const unavailable = await context.newPage();
  await unavailable.setViewportSize({ width: 390, height: 850 });
  await unavailable.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('Test blocked storage', 'SecurityError'); } });
  });
  await unavailable.goto(entry + 'storefront');
  await unavailable.getByText('Draft backup is unavailable on this device.', { exact: false }).waitFor();
  await unavailable.getByLabel('Storefront name').fill('Still editable');
  await unavailable.getByRole('button', { name: 'Save name', exact: true }).click();
  await unavailable.getByText('Storefront name saved.', { exact: true }).waitFor();
  assert.equal(await unavailable.getByText('Save to your account before leaving.', { exact: false }).count(), 0);
  await unavailable.close();
  console.log('PASS Studio draft, retry, isolation, offline, frozen-page, and storage-failure coverage');

  const temp = resolve(tmpdir());
  profilePath = await mkdtemp(join(temp, 'nanti-draft-browser-'));
  const storagePage = `http://127.0.0.1:${port}/draft-storage-test`;
  async function openPersistentStorage() {
    persistent = await chromium.launchPersistentContext(profilePath, launchOptions);
    await persistent.route(storagePage, route => route.fulfill({ contentType: 'text/html', body: '<title>Draft storage fixture</title>' }));
    const tab = persistent.pages()[0];
    await tab.goto(storagePage);
    return tab;
  }
  const opened = await openPersistentStorage();
  await opened.evaluate(async () => {
    const { creatorDraftKey, readCreatorDraft, writeCreatorDraft } = await import('/src/creator-drafts.ts');
    const key = creatorDraftKey('process-recovery', 'name');
    const { revision } = await readCreatorDraft(key);
    await writeCreatorDraft(key, revision, 'Ready after restart');
  });
  await persistent.close();
  const reopened = await openPersistentStorage();
  assert.equal(await reopened.evaluate(async () => {
    const { creatorDraftKey, readCreatorDraft } = await import('/src/creator-drafts.ts');
    return (await readCreatorDraft(creatorDraftKey('process-recovery', 'name'))).value;
  }), 'Ready after restart');
  const restartBrowser = await persistent.newCDPSession(reopened);
  const closed = persistent.waitForEvent('close', { timeout: 10000 });
  void restartBrowser.send('Browser.crash').catch(() => {});
  await closed;
  const afterCrash = await openPersistentStorage();
  assert.equal(await afterCrash.evaluate(async () => {
    const { creatorDraftKey, readCreatorDraft } = await import('/src/creator-drafts.ts');
    return (await readCreatorDraft(creatorDraftKey('process-recovery', 'name'))).value;
  }), 'Ready after restart');

  console.log('Creator draft storage and Studio browser checks passed');
} catch (error) {
  if (artifacts) await page?.screenshot({ path: join(artifacts, 'failure.png'), fullPage: true }).catch(() => {});
  throw error;
} finally {
  await persistent?.close();
  await browser?.close();
  await vite.close();
  if (profilePath && dirname(resolve(profilePath)) === resolve(tmpdir())) {
    await rm(profilePath, { recursive: true, force: true, maxRetries: 3 });
  }
}
