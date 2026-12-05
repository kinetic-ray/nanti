import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import sharp from 'sharp';
import { presets } from '../shared/creator-design.ts';

const baseline = process.env.NANTI_CREATOR_THEME_BASELINE === '1';
const themeModule = baseline ? undefined : await import('../shared/creator-theme.ts');
const destination = process.env.NANTI_CREATOR_THEME_SCREENSHOTS;
const manifest = {
  schemaVersion: 1,
  runId: process.env.NANTI_QA_RUN_ID ?? 'creator-themes',
  screenshots: []
};
if (destination) await mkdir(destination, { recursive: true });
const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const vite = await createServer({
  optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client', 'react/jsx-dev-runtime'] },
  server: { host: '127.0.0.1', port: 5199, strictPort: true },
});
await vite.listen();
const address = vite.httpServer.address();
const origin = 'http://127.0.0.1:' + address.port;
const photo = fileURLToPath(new URL('../src/assets/account-editorial.webp', import.meta.url));
const photos = await Promise.all([
  sharp(photo).resize(700, 820, { position: 'attention' }).webp().toBuffer(),
  sharp(photo).flop().resize(840, 630, { position: 'entropy' }).webp().toBuffer(),
]);
const imagePath = '/theme-fixture/photo.webp';
const secondImage = 'https://images.unsplash.com/theme-fixture.webp';
const products = Array.from({ length: 13 }, (_, index) => ({
  id: 'product-' + index, title: ['Studio headphones', 'Pocket camera', 'A compact everyday desk lamp with an adjustable shade'][index % 3] + (index > 2 ? ' ' + index : ''),
  url: 'https://example.com/item?ref=studio%2Btest&affiliate=25', description: 'Useful for everyday creative work.\n\nI keep it close at hand.',
  category: index % 2 === 0 ? 'Desk essentials' : 'Camera bag', priceMinor: index === 1 ? 0 : index % 3 === 0 ? 12900000 : null,
  currency: 'IDR', image: index % 3 === 2 ? null : imagePath, featured: index === 0,
}));
const legacyAbout = [
  { type: 'introduction', title: 'How I work', text: 'I use these products in a small studio where I photograph objects and write about the ones I keep using.' },
  { type: 'text', title: 'A few good things', text: 'I like things with a purpose.\n\nI write about the objects I use every day, from headphones to cameras and lighting.' },
  { type: 'gallery', title: 'Inside the studio', images: [{ src: secondImage, alt: 'Headphones and camera' }, { src: secondImage + '?other=1', alt: 'A second view of the studio desk' }] },
  { type: 'timeline', title: 'Notes from the studio', entries: [{ label: '2024', text: 'Started writing about everyday tools.' }] },
  { type: 'faq', title: 'Questions from readers', entries: [{ question: 'How do you choose products?', answer: 'I start with the ones I know from daily use.' }] },
  { type: 'links', title: 'Elsewhere', links: [{ url: 'https://example.com/newsletter', label: 'Studio notes' }] },
];
const normal = {
  name: 'Sore Studio', tagline: 'Tools I keep coming back to.', biography: 'I’m a photographer and writer. Sore Studio is where I share practical objects and the stories behind them.',
  socialLinks: [{ id: 'social', label: 'Instagram', url: 'https://example.com/instagram' }],
  about: legacyAbout, products: products.slice(0, 3),
  collections: [{ id: 'desk', name: 'The working desk', description: 'Tools for writing and making things.', cover: imagePath, productIds: ['product-0', 'product-1'] }],
};
const heavy = {
  ...normal, name: 'Sore Studio for Everyday Tools and Independent Photography',
  biography: (normal.biography + '\n\n').repeat(10), products,
  about: [...legacyAbout, { type: 'collaboration', id: 'a', version: 1, hidden: false, title: 'Work with the studio', text: 'I collaborate with makers whose products I use.', contact: { id: 'b', label: 'Get in touch', url: 'https://example.com/contact' } },
    { type: 'featured', id: 'c', version: 1, hidden: false, title: 'Tools I use most', productIds: ['product-0', 'product-1', 'product-2'] },
    { type: 'video', id: 'd', version: 1, hidden: false, title: 'A studio walk-through', url: 'https://youtu.be/abcdefghijk' },
    { type: 'story', id: 'hidden', version: 1, hidden: true, title: 'Private draft', text: 'Not public.' }],
};
const sparse = { name: 'Sore Studio', tagline: '', biography: '', about: [], products: [], socialLinks: [], collections: [] };
const unavailable = {
  ...sparse, name: '写真🌿'.repeat(64), biography: 'Cerita studio. '.repeat(250),
  products: [{ ...products[0], image: '/theme-fixture/broken.webp' }],
  about: [{ type: 'gallery', title: 'Studio photos', images: [{ src: secondImage + '?broken=1', alt: 'Studio camera' }] }],
};
const themes = ['editorial', 'monograph', 'noir', 'bloom'];
let browser;

try {
  browser = await chromium.launch({ executablePath: process.env.NANTI_BROWSER_PATH ??
    (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(12000);
  await page.addInitScript(() => localStorage.setItem('nanti.language', 'en'));
  await page.addInitScript({ path: axe });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(url => url.pathname.includes('/theme-fixture'), route => route.fulfill({
    contentType: 'image/webp', body: route.request().url().endsWith('/broken.webp')
      ? Buffer.alloc(0) : photos[new URL(route.request().url()).search ? 1 : 0],
  }));
  await page.route('https://images.unsplash.com/**', route => route.fulfill({
    contentType: 'image/webp', body: route.request().url().endsWith('?broken=1') ? Buffer.alloc(0) : photos[0],
  }));
  let dataReads = 0;
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.includes('/creator/storefront/')) return route.fulfill({ status: 404 });
    dataReads++;
    const [theme, density] = path.split('/').at(-1).split('-');
    const fixture = density === 'sparse' ? sparse : density === 'heavy' ? heavy : density === 'unavailable' ? unavailable : normal;
    const design = themeModule && themeModule.isWebsiteTheme(theme)
      ? themeModule.applyWebsiteTheme(presets.editorial, theme) : presets.editorial;
    return route.fulfill({ json: { ...fixture, design } });
  });

  async function load(theme, density, section) {
    await page.goto(origin + '/store/' + theme + '-' + density + '/' + section, { waitUntil: 'domcontentloaded' });
    await page.locator('.creator-website').getByRole('heading', { level: 1 }).waitFor();
  }

  async function capture(name) {
    if (!destination) return;
    await page.locator('img').evaluateAll(async images => {
      await Promise.all(images.filter(image => image.checkVisibility()).map(image => {
        image.loading = 'eager';
        return image.decode().catch(() => {});
      }));
    });
    const file = name + '.png';
    const url = new URL(page.url());
    url.search = '';
    url.hash = '';

    const viewport = page.viewportSize();
    const capturedAt = new Date().toISOString();

    await page.screenshot({
      path: join(destination, file),
      fullPage: true,
      animations: 'disabled'
    });

    const section = name.startsWith('appearance-')
      ? 'Appearance'
      : name.replace(/^(editorial|monograph|noir|bloom)-/, '')
            .replace(/-(desktop|mobile)$/, '');

    manifest.screenshots.push({
      file,
      url: url.toString(),
      section,
      test: name,
      viewport,
      capturedAt
    });

    await writeFile(
      join(destination, 'bug-notes-manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf8'
    );
  }

  if (baseline) {
    for (const [mode, width] of [['desktop', 1440], ['mobile', 390]]) {
      await page.setViewportSize({ width, height: 860 });
      for (const section of ['home', 'about', 'shop']) {
        await load('editorial', 'heavy', section);
        await capture('before-' + section + '-' + mode);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(origin + '/tests/fixtures/creator-design-studio.html', { waitUntil: 'domcontentloaded' });
    await page.locator('.studio-preview-frame').waitFor();
    await capture('before-appearance');
    console.log('Captured baseline Home, About, Shop, and Appearance.');
  } else {
    await page.setViewportSize({ width: 320, height: 720 });
    await load('bloom', 'unavailable', 'home');
    await page.locator('.cw-hero[data-media="false"]').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await load('bloom', 'unavailable', 'shop');
    const productTrigger = page.getByRole('button', { name: 'View product Studio headphones' });
    await productTrigger.click();
    await page.locator('.storefront-live-photo').waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
    assert.ok(await productTrigger.evaluate(button => document.activeElement === button));
    await load('bloom', 'unavailable', 'about');
    const galleryTrigger = page.getByRole('button', { name: 'Enlarge photo Studio camera' });
    await galleryTrigger.click();
    const gallery = page.getByRole('dialog', { name: 'Photo gallery' });
    await gallery.getByText('Photo unavailable').waitFor();
    await page.keyboard.press('Escape');
    assert.ok(await galleryTrigger.evaluate(button => document.activeElement === button));
    await load('editorial', 'sparse', 'shop');
    assert.equal(await page.getByRole('searchbox').count(), 0, 'Empty shops have no unusable search controls');
    let storefrontAttempts = 0;
    await page.route('**/api/account/creator/storefront/editorial-retry', route => {
      if (++storefrontAttempts === 1) return route.abort('failed');
      return route.fulfill({ json: { ...sparse, design: presets.editorial } });
    });
    await page.goto(origin + '/store/editorial-retry/home');
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.getByRole('heading', { name: sparse.name, exact: true }).waitFor();
    assert.equal(storefrontAttempts, 2);
    const widths = [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920];
    for (const theme of themes) {
      for (const density of ['sparse', 'normal', 'heavy']) {
        for (const section of ['home', 'about', 'shop']) {
          await load(theme, density, section);
          assert.equal(await page.locator('.creator-website').getAttribute('data-creator-direction'), theme);
          const canvas = await page.locator('.creator-website').evaluate(element => getComputedStyle(element).getPropertyValue('--cw-canvas').trim());
          assert.equal(canvas, themeModule.websiteThemes[theme].palette.canvas);
          assert.equal(await page.getByText('Private draft').count(), 0);
          for (const width of widths) {
            await page.setViewportSize({ width, height: 900 });
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
              theme + ' ' + density + ' ' + section + ' overflow at ' + width);
          }
          if (density === 'heavy') {
            for (const [mode, width] of [['desktop', 1440], ['mobile', 390]]) {
              await page.setViewportSize({ width, height: 860 });
              const violations = await page.evaluate(async () => (await window.axe.run('.creator-website', {
                runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
              })).violations.map(({ id, nodes }) => ({ id, elements: nodes.map(node => node.target) })));
              assert.deepEqual(violations, [], theme + ' ' + section + ' ' + mode);
              await capture(theme + '-' + section + '-' + mode);
            }
          }
          if (density === 'sparse' && section === 'home') await capture(theme + '-sparse-home');
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await load('editorial', 'heavy', 'shop');
    await page.getByRole('link', { name: 'The working desk', exact: true }).click();
    await page.getByRole('button', { name: 'View product Studio headphones' }).waitFor();
    await capture('editorial-collection');
    await page.getByRole('button', { name: 'View product Studio headphones' }).click();
    const dialog = page.getByRole('dialog', { name: 'Studio headphones' });
    assert.equal(await dialog.getByRole('link', { name: /Open retailer/u }).getAttribute('href'), products[0].url);
    await capture('editorial-product-detail');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 844, height: 390 });
    await load('bloom', 'heavy', 'home');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Landscape mobile overflow');
    await page.setViewportSize({ width: 1440, height: 900 });
    await load('noir', 'normal', 'home');
    const publicStyle = await page.locator('.creator-website').evaluate(element => {
      const style = getComputedStyle(element);
      return [style.backgroundColor, style.color, style.getPropertyValue('--cw-font-heading')];
    });
    await page.goto(origin + '/tests/fixtures/creator-design-studio.html', { waitUntil: 'domcontentloaded' });
    await page.locator('.studio-preview-frame').waitFor();
    const editor = page.locator('.studio');
    assert.equal(await editor.getByRole('button', { name: /save draft/i }).count(), 1,
      'Appearance exposes one account save action');
    const themeCards = editor.locator('.studio-theme-options > button');
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await themeCards.evaluateAll(cards => cards.length === 4 && cards.every((card, index) => {
        const rect = card.getBoundingClientRect();
        return rect.width > 0 && card.scrollWidth <= card.clientWidth + 1 &&
          card.scrollHeight <= card.clientHeight + 1 && cards.slice(index + 1).every(other => {
            const next = other.getBoundingClientRect();
            return rect.right <= next.left || next.right <= rect.left ||
              rect.bottom <= next.top || next.bottom <= rect.top;
          });
      })), 'Theme cards clip or overlap at ' + width);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await themeCards.evaluateAll(cards => cards.forEach(card => card.click()));
    await editor.locator('[data-creator-direction="bloom"]').waitFor();
    await editor.getByRole('button', { name: 'Noir', exact: true }).click();
    await editor.locator('[data-creator-direction="noir"]').waitFor();
    const readsBeforePreview = dataReads;
    await editor.getByRole('button', { name: 'Home', exact: true }).click();
    await editor.locator('[data-creator-direction="noir"] .cw-hero').waitFor();
    assert.deepEqual(await editor.locator('[data-creator-direction="noir"]').evaluate(element => {
      const style = getComputedStyle(element);
      return [style.backgroundColor, style.color, style.getPropertyValue('--cw-font-heading')];
    }), publicStyle);
    await capture('appearance-desktop-preview');
    await editor.getByRole('button', { name: 'About Me', exact: true }).click();
    await editor.locator('[data-creator-direction="noir"] .cw-about-header').waitFor();
    await editor.getByRole('button', { name: 'Mobile', exact: true }).click();
    await capture('appearance-mobile-preview');
    assert.equal(dataReads, readsBeforePreview, 'Preview never reads the anonymous storefront');
    assert.deepEqual(errors, []);
    console.log('PASS 4 themes × 3 content densities × 3 routes × 9 widths, desktop/mobile axe, collection, detail, and private preview.');
  }
} finally {
  await browser?.close();
  await vite.close();
}
