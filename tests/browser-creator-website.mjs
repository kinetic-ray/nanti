import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { presets } from '../shared/creator-design.ts';

const vite = await createServer({
  optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client', 'react/jsx-dev-runtime'] },
  server: { host: '127.0.0.1', port: 0 },
});
await vite.listen();
const base = `http://127.0.0.1:${vite.httpServer.address().port}`;
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.NANTI_BROWSER_PATH ??
    (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/chromium') });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.addInitScript(() => localStorage.setItem('nanti.language', 'en'));
  page.setDefaultTimeout(8000);
  const published = {
    name: 'Field Studio',
    design: presets.editorial,
    products: [
      { id: 'lamp', title: 'Desk lamp', category: 'Desk', url: 'https://example.com/lamp?aff=field&utm_source=studio&ref=x%2By',
        description: 'A small lamp.', priceMinor: 1200, currency: 'USD', image: null },
      { id: 'bottle', title: 'Water bottle', category: 'Travel', url: 'https://example.com/bottle',
        description: '', image: null },
    ],
  };
  let reads = 0;
  let failOnce = true;
  const accountRequests = [];
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/account/creator/storefront/')) {
      accountRequests.push(path);
      return route.fulfill({ status: 404 });
    }
    reads++;
    if (path.endsWith('/missing')) return route.fulfill({ status: 404, json: { error: 'This creator resource could not be found.' } });
    if (path.endsWith('/failure') && failOnce) {
      failOnce = false;
      return route.fulfill({ status: 503, json: { error: 'Please retry.' } });
    }
    return route.fulfill({ json: path.endsWith('/story') ? { ...published, about: [
      { type: 'text', title: 'Making useful things', text: 'I work from a small studio.' },
      { type: 'text', title: 'Empty block', text: ' ' },
      { type: 'links', title: 'Unsafe links', links: [{ label: 'Do not show', url: 'javascript:alert(1)' }] },
    ] } : published });
  });

  const heading = name => page.getByRole('heading', { name, exact: true, level: 1 });
  const nav = name => page.getByRole('navigation', { name: 'Creator navigation', exact: true })
    .getByRole('link', { name, exact: true });
  const active = async name => assert.equal(await nav(name).getAttribute('aria-current'), 'page');
  await page.goto(base + '/store/field');
  await heading('Field Studio').waitFor();
  await active('Shop');
  assert.equal(await nav('About Me').count(), 0);
  const search = page.getByRole('searchbox');
  await search.fill('Desk lamp');
  await page.getByRole('button', { name: 'View product Desk lamp' }).click();
  const detail = page.getByRole('dialog', { name: 'Desk lamp' });
  assert.equal(await detail.getByRole('link', { name: /Open retailer/ }).getAttribute('href'), published.products[0].url);
  await page.keyboard.press('Escape');
  await nav('Home').click();
  await active('Home');
  assert.equal(await page.getByRole('link', { name: 'Explore the shop' }).count(), 1);
  assert.equal(await page.getByRole('link', { name: 'About Me' }).count(), 0);
  await nav('Shop').click();
  assert.equal(await search.inputValue(), 'Desk lamp');
  assert.equal(reads, 1);
  await page.reload();
  assert.equal(await search.inputValue(), 'Desk lamp');
  await page.goBack();
  await active('Home');
  await page.goForward();
  await active('Shop');
  assert.equal(await search.inputValue(), 'Desk lamp');
  await nav('Home').click();
  await page.getByRole('link', { name: 'View product Water bottle' }).click();
  await page.getByRole('dialog', { name: 'Water bottle' }).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await search.inputValue(), 'Desk lamp');

  await page.goto(base + '/store/field/home');
  await page.getByRole('link', { name: /Travel/ }).click();
  await active('Shop');
  assert.equal(await page.getByRole('button', { name: 'View product Water bottle' }).count(), 1);
  assert.equal(await page.getByRole('button', { name: 'View product Desk lamp' }).count(), 0);
  await search.fill('Desk lamp');
  await page.getByText('No matching products. Try another code or collection name.').waitFor();
  await page.getByRole('button', { name: 'Clear search' }).click();
  assert.equal(await page.getByRole('button', { name: 'Travel', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.goto(base + '/store/field/about');
  await heading('About Me').waitFor();
  assert.equal(await nav('About Me').count(), 0);
  await page.getByText('No About Me content has been published yet.').waitFor();
  await page.goto(base + '/store/story/about');
  await active('About Me');
  await page.getByText('I work from a small studio.').waitFor();
  assert.equal(await page.getByText('Empty block').count(), 0);
  assert.equal(await page.getByRole('link', { name: 'Do not show' }).count(), 0);

  await page.setViewportSize({ width: 390, height: 844 });
  const menu = page.getByRole('button', { name: 'Open menu' });
  await menu.press('Enter');
  const mobileNav = page.getByRole('navigation', { name: 'Mobile creator navigation' });
  await mobileNav.getByRole('link', { name: 'About Me' }).waitFor();
  await page.keyboard.press('Tab');
  assert.equal(await mobileNav.getByRole('link', { name: 'Home' }).evaluate(link => link === document.activeElement), true);
  await page.keyboard.press('Escape');
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  assert.equal(await menu.evaluate(button => button === document.activeElement), true);
  await menu.press('Enter');
  await mobileNav.getByRole('link', { name: 'Home' }).press('Enter');
  await heading('Field Studio').waitFor();
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.getByRole('main').evaluate(main => main === document.activeElement), true);
  await page.getByRole('link', { name: 'View product Desk lamp' }).click();
  await detail.waitFor();
  await page.keyboard.press('Escape');
  await page.goto(base + '/store/missing/shop');
  await heading('Storefront unavailable').waitFor();
  await page.goto(base + '/store/failure/shop');
  await page.getByRole('button', { name: 'Try again' }).click();
  await heading('Field Studio').waitFor();
  assert.deepEqual(accountRequests, []);
  console.log('PASS public creator routes, navigation, catalog context, content availability, and retailer link');
} finally {
  await browser?.close();
  await vite.close();
}
