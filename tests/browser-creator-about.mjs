import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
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
  preview: async () => null, secret: 'about-browser-test', secureCookies: false,
  webRoot: fileURLToPath(new URL('../dist/web/', import.meta.url)) });
const server = createServer(app).listen(0, '127.0.0.1');
await once(server, 'listening');
const baseURL = 'http://127.0.0.1:' + server.address().port;
const screenshots = process.env.NANTI_CREATOR_ABOUT_SCREENSHOTS;
if (screenshots) await mkdir(screenshots, { recursive: true });
const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const contentApi = '/api/account/creator/catalog/content';
const publicationApi = '/api/account/creator/catalog/publication';
const aboutStudio = '/creator/studio?section=about';
const fixtureImage = 'https://images.unsplash.com/photo-test';
const editorialImage = fileURLToPath(new URL('../src/assets/account-editorial.webp', import.meta.url));
const galleryImages = await Promise.all([
  sharp(editorialImage).resize(720, 540, { position: 'attention' }).webp().toBuffer(),
  sharp(editorialImage).flop().resize(720, 540, { position: 'entropy' }).webp().toBuffer(),
]);
const errors = [];
let browser;

try {
  const user = await db.user.create({ data: { id: userId, creatorProfile: { create: { name: 'Field Studio' } },
    sessions: { create: { tokenHash: tokenHash(token), verifiedAt: new Date(), expiresAt: new Date(Date.now() + 300000) } } },
  include: { creatorProfile: true } });
  const profile = user.creatorProfile;
  const shop = '/store/' + profile.handle;
  await db.creatorProduct.createMany({ data: ['Public product', 'Private product'].map((title, index) => ({
    id: randomUUID(), profileId: profile.id, title, url: 'https://example.com/product', description: '',
    category: '', published: index === 0,
  })) });
  browser = await chromium.launch({ executablePath: process.env.NANTI_BROWSER_PATH ??
    (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined) });
  const studio = await browser.newContext({ baseURL, viewport: { width: 390, height: 860 } });
  const guest = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  await studio.addCookies([{ name: 'nanti-user', value: token, url: baseURL }]);
  for (const context of [studio, guest]) {
    await context.addInitScript(() => localStorage.setItem('nanti.language', 'en'));
    await context.addInitScript({ path: axe });
    await context.route('https://images.unsplash.com/**', route => route.fulfill({
      contentType: 'image/webp', body: galleryImages[Number(route.request().url().endsWith('1'))],
    }));
  }
  const page = await studio.newPage();
  const publicPage = await guest.newPage();
  for (const target of [page, publicPage]) {
    target.on('pageerror', error => errors.push(error.message));
    target.setDefaultTimeout(12000);
  }
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  const namedBlock = (name, index = 0) => page.getByRole('region', { name, exact: true }).nth(index);
  const headers = { 'X-Nanti-Request': '1' };
  const identity = { tagline: 'Considered everyday finds', biography: 'A saved biography.', socialLinks: [] };
  const saved = await page.request.put(contentApi, { headers, data: { revision: null, content: identity } });
  assert.equal(saved.status(), 200);
  const { publicationRevision } = await (await page.request.get(publicationApi.replace(/\/publication$/, ''))).json();
  assert.equal((await page.request.put(publicationApi, { headers, data: { published: true, publicationRevision } })).status(), 204);
  await page.goto(aboutStudio);
  const add = async name => {
    await button(page, 'Add block').click();
    await button(page.getByRole('dialog', { name: 'Choose a block' }), name).click();
    await namedBlock(name).waitFor();
  };
  const headingField = root => root.getByLabel('Heading (optional)', { exact: true });
  const expand = async root => {
    const toggle = root.locator('.about-block-toggle');
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  };
  const backedUp = () => page.getByText('Draft backed up on this device.', { exact: true }).waitFor();
  const capture = async (target, filename) => {
    await target.locator('.cw-about-photo img').evaluateAll(images => Promise.all(images.filter(image => image.checkVisibility()).map(image => {
      image.loading = 'eager';
      return image.decode();
    })));
    await target.screenshot({ path: join(screenshots, filename), fullPage: true });
  };

  await add('Introduction');
  const intro = namedBlock('Introduction');
  assert.ok(await headingField(intro).evaluate(field => field === document.activeElement));
  await headingField(intro).fill('Meet the creator');
  await intro.getByLabel('Introduction text').fill('Useful things.\n\nA more thoughtful home.');
  await add('Story');
  const story = namedBlock('Story');
  await headingField(story).fill('The long way here');
  await story.getByLabel('Story text').fill('First paragraph.\n\nSecond paragraph.');
  await button(story, 'Move block up').press('Enter');
  assert.equal(await page.locator('.about-block h3').first().textContent(), ' Story');
  await story.locator('.about-block-more summary').press('Enter');
  await button(story, 'Duplicate').click();
  const copy = namedBlock('Story', 1);
  assert.notEqual(await headingField(story).getAttribute('id'), await headingField(copy).getAttribute('id'));
  await headingField(copy).fill('Private notes');
  await button(copy, 'Hide block').click();
  await button(copy, 'Show block').click();
  await button(copy, 'Hide block').click();
  await copy.locator('.about-block-more summary').press('Enter');
  await button(copy, 'Remove block').click();
  await backedUp();
  await page.goto('/creator/studio');
  await page.goto(aboutStudio);
  await button(page, 'Undo removal').click();
  assert.equal(await headingField(namedBlock('Story', 1)).inputValue(), 'Private notes');
  assert.equal(await button(namedBlock('Story', 1), 'Show block').isVisible(), true);

  await add('Gallery');
  const gallery = namedBlock('Gallery');
  await headingField(gallery).fill('On the desk');
  for (let index = 0; index < 2; index++) {
    await button(gallery, 'Add photo').click();
    await gallery.getByLabel('Photo address').fill(fixtureImage + index);
    await gallery.getByLabel('Image description').fill('Desk photo ' + (index + 1));
  }
  await add('FAQ');
  const faq = namedBlock('FAQ');
  await headingField(faq).fill('Common questions');
  await button(faq, 'Add question').click();
  await faq.getByRole('textbox', { name: 'Question', exact: true }).fill('How do you choose products?');
  await faq.getByLabel('Answer').fill('I start with everyday use.');
  await add('Timeline');
  const timeline = namedBlock('Timeline');
  await button(timeline, 'Add milestone').click();
  await timeline.getByLabel('Label or date').fill('2024');
  await timeline.getByLabel('Description').fill('Started writing about practical products.');
  await add('Links');
  const links = namedBlock('Links');
  await button(links, 'Add link').click();
  await links.getByLabel('Link label').fill('Reading list');
  await links.getByLabel('HTTPS address').fill('https://user:password@example.com/?from=about&ref=creator');
  await backedUp();
  await page.reload();
  await links.getByLabel('HTTPS address').waitFor();
  assert.equal(await links.getByLabel('HTTPS address').inputValue(), 'https://example.com/?from=about&ref=creator');
  await add('Collaboration');
  const collaboration = namedBlock('Collaboration');
  await collaboration.getByLabel('Heading', { exact: true }).fill('Work with me');
  await collaboration.getByLabel('Collaboration description').fill('Open to partnerships with independent makers.');
  await add('Featured products');
  const featured = namedBlock('Featured products');
  await featured.getByRole('checkbox', { name: 'Public product' }).check();
  await featured.getByRole('checkbox', { name: /Private product/ }).check();
  await add('Video');
  const video = namedBlock('Video');
  await video.getByLabel('YouTube link').fill('https://youtu.be/abcdefghijk');
  await backedUp();

  await button(page, 'Preview').click();
  await page.getByText('Private preview', { exact: true }).waitFor();
  await page.locator('.about-preview').getByText('Useful things.', { exact: false }).waitFor();
  await button(page, 'Mobile').click();
  assert.equal(await page.locator('.about-preview-site').getAttribute('data-preview-mobile'), 'true');
  await button(page, 'Desktop').click();
  if (screenshots) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await capture(page, 'studio-preview-desktop.png');
  }
  await button(page, 'Back to editing').click();

  const widths = [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Studio overflow at ' + width);
  }
  await page.setViewportSize({ width: 390, height: 860 });
  await expand(intro);
  assert.ok(await intro.getByLabel('Introduction text').evaluate(field => parseFloat(getComputedStyle(field).fontSize) >= 16));
  assert.ok(await button(page, 'Save changes').evaluate(control => control.getBoundingClientRect().height >= 44));
  const audit = async (target, selector) => {
    const violations = await target.evaluate(async selector => (await window.axe.run(selector, { runOnly: {
      type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'],
    } })).violations.map(({ id, nodes }) => ({ id, elements: nodes.map(node => node.target) })), selector);
    assert.deepEqual(violations, []);
  };
  await audit(page, '.about-editor');
  if (screenshots) await page.screenshot({ path: join(screenshots, 'studio-editor-mobile.png'), fullPage: true });

  const route = '**/api/account/creator/catalog/content?*';
  await page.route(route, request => request.request().method() === 'PUT' ? request.abort() : request.continue());
  await button(page, 'Save changes').click();
  await page.getByText(/The save could not be confirmed/u).waitFor();
  await page.unroute(route);
  await page.reload();
  await expand(intro);
  assert.equal(await intro.getByLabel('Introduction text').inputValue(), 'Useful things.\n\nA more thoughtful home.');
  await button(page, 'Save changes').click();
  await page.getByText('Changes saved. Publish them from Storefront.').waitFor();
  await publicPage.goto(shop + '/about');
  await publicPage.getByText('A saved biography.').waitFor();
  assert.equal(await publicPage.getByText('Meet the creator').count(), 0);
  await page.goto('/creator/studio?section=storefront');
  await button(page, 'Publish saved changes').click();
  await page.getByText('Storefront published.').waitFor();

  await publicPage.reload();
  await publicPage.getByRole('heading', { name: 'Meet the creator' }).waitFor();
  assert.equal(await publicPage.getByText('Private notes').count(), 0);
  assert.equal(await publicPage.getByText('Private product').count(), 0);
  assert.equal(await publicPage.getByRole('link', { name: 'Reading list' }).getAttribute('href'), 'https://example.com/?from=about&ref=creator');
  const photo = button(publicPage, 'Enlarge photo Desk photo 1');
  await photo.press('Enter');
  const lightbox = publicPage.getByRole('dialog', { name: 'Photo gallery' });
  await lightbox.waitFor();
  await publicPage.keyboard.press('ArrowRight');
  await lightbox.getByRole('img', { name: 'Desk photo 2' }).waitFor();
  await publicPage.keyboard.press('Escape');
  await lightbox.waitFor({ state: 'hidden' });
  assert.ok(await photo.evaluate(element => element === document.activeElement));
  await publicPage.getByText('How do you choose products?', { exact: true }).press('Enter');
  await publicPage.getByText('I start with everyday use.').waitFor();
  assert.equal(await publicPage.locator('iframe').count(), 0);
  await publicPage.route('https://www.youtube-nocookie.com/**', request => request.fulfill({ body: '' }));
  await button(publicPage, 'Play YouTube video').click();
  assert.equal(await publicPage.locator('iframe').getAttribute('src'), 'https://www.youtube-nocookie.com/embed/abcdefghijk');
  await publicPage.reload();
  await publicPage.getByRole('heading', { name: 'Meet the creator' }).waitFor();
  for (const width of widths) {
    await publicPage.setViewportSize({ width, height: 900 });
    assert.ok(await publicPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Public overflow at ' + width);
  }
  await audit(publicPage, '.creator-website');
  if (screenshots) {
    await publicPage.setViewportSize({ width: 390, height: 860 });
    await capture(publicPage, 'public-about-mobile.png');
    await publicPage.setViewportSize({ width: 1440, height: 900 });
    await capture(publicPage, 'public-about-desktop.png');
  }

  await page.goto(aboutStudio);
  await expand(intro);
  await intro.getByLabel('Introduction text').fill('Local introduction edit');
  await backedUp();
  let serverContent = await (await page.request.get(contentApi)).json();
  assert.equal((await page.request.put(contentApi, { headers, data: {
    revision: serverContent.revision, content: { ...identity, tagline: 'A newer identity' },
  } })).status(), 200);
  await button(page, 'Save changes').click();
  await page.getByText('Changes saved. Publish them from Storefront.').waitFor();
  serverContent = await (await page.request.get(contentApi)).json();
  assert.equal(serverContent.content.tagline, 'A newer identity');
  assert.equal(serverContent.content.about.find(block => block.type === 'introduction').text, 'Local introduction edit');

  await intro.getByLabel('Introduction text').fill('Another local edit');
  await backedUp();
  assert.equal((await page.request.put(contentApi, { headers, data: {
    revision: serverContent.revision, about: serverContent.content.about.map(block => block.type === 'introduction'
      ? { ...block, text: 'A newer About Me edit' } : block),
  } })).status(), 200);
  await page.reload();
  await button(page, 'Use my draft').waitFor();
  await expand(intro);
  assert.equal(await intro.getByLabel('Introduction text').inputValue(), 'Another local edit');
  assert.equal(await button(page, 'Save changes').isDisabled(), true);
  await page.getByText('Review the saved version', { exact: true }).click();
  await page.getByText('A newer About Me edit', { exact: true }).waitFor();
  await button(page, 'Use my draft').click();
  await button(page, 'Save changes').click();
  await page.getByText('Changes saved. Publish them from Storefront.').waitFor();
  await button(page, 'Add block').click();
  await button(page.getByRole('dialog', { name: 'Choose a block' }), 'Gallery').click();
  const denseGallery = namedBlock('Gallery', 1);
  await denseGallery.waitFor();
  await headingField(denseGallery).fill('A larger photo set');
  for (let index = 0; index < 12; index++) {
    await button(denseGallery, 'Add photo').click();
    await page.waitForFunction(position => document.activeElement?.id.endsWith(`-images-${position}-src`), index);
    await denseGallery.getByLabel('Photo address').fill(fixtureImage + index % 2);
    await denseGallery.getByLabel('Image description').fill('Photo ' + (index + 1));
    if ([1, 5, 10, 12].includes(index + 1)) {
      assert.equal(await denseGallery.locator('.about-row').count(), index + 1);
      assert.equal(await denseGallery.locator('.about-row[data-expanded="true"]').count(), 1);
    }
  }
  assert.equal(await button(denseGallery, 'Add photo').isDisabled(), true);
  await button(denseGallery, 'Remove item').click();
  assert.equal(await denseGallery.locator('.about-row').count(), 11);
  await button(denseGallery, 'Undo item removal').click();
  assert.equal(await denseGallery.locator('.about-row').count(), 12);
  assert.equal(await denseGallery.getByLabel('Image description').inputValue(), 'Photo 12');
  await denseGallery.locator('.about-row-toggle').first().click();
  await denseGallery.getByLabel('Image description').fill('');
  await denseGallery.locator('.about-row-toggle').first().click();
  await button(page, 'Save changes').click();
  await page.getByText('Check the highlighted fields before saving.').waitFor();
  assert.ok(await denseGallery.getByLabel('Image description').evaluate(field => field === document.activeElement));
  await denseGallery.getByLabel('Image description').fill('Photo 1');
  await button(page, 'Save changes').click();
  await page.getByText('Changes saved. Publish them from Storefront.').waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS About Me editor and publication at ' + widths.join(', ') + ' px');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await db.user.deleteMany({ where: { id: userId } });
  await db.$disconnect();
}
