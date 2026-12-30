import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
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

const item = { id: 'lamp', name: 'Adjustable reading lamp with a folding arm, weighted base, and long cable for small desks and shared workspaces', url: null, quantity: 2, priceMinor: 50_000_025 };
const summary = { id: 'room', name: 'Reading room', currency: 'IDR' };
const list = { ...summary, items: [item], totalMinor: '100000050', unpriced: 0 };
const profile = {
  income: { items: [{ monthlyNet: '5000000' }], stability: 'steady', confirmed: true },
  expenses: { items: [{ monthlyAmount: '2000000', classification: 'essential' }], confirmed: true },
  debts: { status: 'none', items: [] },
  savings: { monthlyAmount: '500000' },
  readiness: { availableCash: '3000000', emergencyFund: '1000000' },
};
let financialProfile = profile;
let financialProfileError = false;

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.NANTI_BROWSER_PATH ?? (process.platform === 'win32'
      ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/chromium'),
    headless: true,
  });
  const page = await browser.newPage({
    baseURL: `http://127.0.0.1:${server.address().port}`,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  const profileWrites = [];
  page.on('pageerror', error => errors.push(error.stack));
  await page.addInitScript(() => localStorage.setItem('nanti.language', 'en'));
  await page.route('**/api/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/account/financial-profile' && request.method() !== 'GET') profileWrites.push(path);
    if (path === '/api/account/financial-profile' && financialProfileError) {
      return route.fulfill({ status: 503, json: {} });
    }
    return route.fulfill({ json: {
      '/api/session': [summary],
      '/api/account': { account: null, available: [] },
      '/api/wishlists/room': list,
      '/api/prices/alerts': { unread: 0, alerts: [] },
      '/api/recommendations/notifications': { notices: [] },
      '/api/account/financial-profile': financialProfile,
    }[path] ?? [] });
  });

  await page.goto('/app');
  await page.getByRole('heading', { name: item.name }).waitFor().catch(async error => {
    throw new Error(`${await page.locator('body').innerText()}\n${errors.join('\n')}`, { cause: error });
  });
  await page.getByRole('button', { name: `Purchase tools for ${item.name}` }).click();
  await page.getByRole('button', { name: 'Help me decide' }).click();
  const dialog = page.getByRole('dialog', { name: 'Help me decide' });
  const decision = dialog.locator('.decision-v2');
  const heading = decision.locator('h3');
  const button = name => decision.getByRole('button', { name, exact: true });
  const finishQuestions = async () => {
    for (let step = 0; step < 12 && !await decision.locator('.decision-v2-recommendation').count(); step++) {
      await decision.locator('.decision-v2-option').first().click();
    }
  };
  const focused = () => heading.evaluate(element => element === document.activeElement);
  const fit = async () => {
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await dialog.locator('.dialog-content').evaluate(element => element.scrollWidth <= element.clientWidth), true, `dialog overflow at ${width}px`);
      assert.equal(await page.locator('dialog[open]').count(), 1);
    }
  };

  assert.equal(await focused(), true);
  assert.match(await decision.locator('.decision-v2-product').innerText(), /1,000,000\.50/);
  assert.equal(await decision.locator('.product-media > span').innerText(), 'A');
  assert.equal(await heading.innerText(), 'What got you thinking about buying this?');
  assert.equal(await decision.locator('.decision-v2-option').count(), 5);
  await fit();
  await page.setViewportSize({ width: 320, height: 440 });
  const scrollPane = dialog.locator('.dialog-content');
  await page.waitForFunction(() => document.querySelector('dialog[open]').getBoundingClientRect().height <= window.innerHeight);
  const initialHeight = (await dialog.boundingBox()).height;
  await scrollPane.evaluate(element => { element.scrollTop = element.scrollHeight; });
  assert.ok(await scrollPane.evaluate(element => element.scrollTop > 0));
  const motivation = button('I need it for something');
  await motivation.focus();
  await page.keyboard.press('Enter');
  await decision.getByText('Question 2', { exact: true }).waitFor();
  assert.equal(await focused(), true);
  assert.equal(await scrollPane.evaluate(element => element.scrollTop), 0);
  assert.equal((await dialog.boundingBox()).height, initialHeight);
  await page.setViewportSize({ width: 390, height: 844 });
  const firstQuestion = await heading.innerText();
  const revalidation = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.evaluate(() => {
    const currentTime = Date.now;
    let visibility = 'hidden';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    document.dispatchEvent(new Event('visibilitychange'));
    Date.now = () => currentTime() + 301_000;
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    Date.now = currentTime;
    delete document.visibilityState;
  });
  await revalidation;
  await decision.getByRole('heading', { name: firstQuestion, exact: true }).waitFor();
  await decision.locator('.decision-v2-option').first().click();
  await decision.getByText('Question 3', { exact: true }).waitFor();
  assert.equal(await focused(), true);
  await button('Back').click();
  assert.equal(await heading.innerText(), firstQuestion);
  assert.equal(await focused(), true);
  assert.equal(await button('Solve a problem that gets in my way').getAttribute('aria-pressed'), 'true');
  await button('Back').click();
  assert.equal(await motivation.getAttribute('aria-pressed'), 'true');
  await button('I need to replace what I have').click();
  assert.equal(await heading.innerText(), 'How is your current item holding up?');
  await button('I’m worried it may be unsafe').click();
  assert.equal(await heading.innerText(), 'What is the risk of using what you have now?');
  await button('Back').click();
  assert.equal(await button('I’m worried it may be unsafe').getAttribute('aria-pressed'), 'true');
  await button('It’s broken').click();
  await button('No suitable option yet').click();
  assert.equal(await heading.innerText(), 'What happens if you wait?');
  await fit();

  await finishQuestions();
  const payment = decision.getByLabel('Payment method');
  await payment.waitFor();
  assert.equal(await focused(), true);
  await payment.selectOption('cash');
  assert.equal(await heading.innerText(), 'Worth buying');
  assert.match(await decision.locator('.decision-v2-recommendation').innerText(), /replacing it makes sense/);
  // Exercise the independent recommendation panel in a completed assessment.
  const recommendationPath = '**/api/recommendations/alternatives/v2';
  let recommendationRequests = 0;
  const cards = [{ id: '2', title: 'Synthetic comparison product ' + 'X'.repeat(95), priceMinor: 250000,
    currency: 'IDR', reason: 'Meets your requirement for at least 16 GB of RAM.', note: 'Misses a preference (color).',
    destination: '/api/recommendations/products/2/open', financialStatus: 'within_assessed_budget' }];
  await page.route(recommendationPath, async route => {
    recommendationRequests++;
    assert.equal(route.request().postDataJSON().method,'cash');
    return recommendationRequests === 1 ? route.fulfill({status:503,json:{}}) :
      route.fulfill({json:{outcome:'ranked',alternatives:cards}});
  });
  await button('Compare alternatives').click();
  await decision.getByText('Alternatives couldn’t be loaded.').waitFor();
  assert.equal(await heading.innerText(), 'Worth buying');
  await button('Try again').click();
  await decision.getByText(cards[0].reason).waitFor();
  await fit();
  assert.equal(await decision.getByRole('link',{name:'View product'}).getAttribute('href'),cards[0].destination);
  assert.equal(recommendationRequests,2);
  // Discard an in-flight result when the payment context changes.
  await payment.selectOption('unknown');
  await payment.selectOption('cash');
  let finishRequest;
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const release = new Promise(resolve => { finishRequest = resolve; });
  await page.unroute(recommendationPath);
  await page.route(recommendationPath, async route => {
    markStarted();
    await release;
    await route.fulfill({json:{outcome:'ranked',alternatives:cards}}).catch(() => {});
  });
  await button('Compare alternatives').click();
  await started;
  await decision.getByText('Comparing alternatives…').waitFor();
  await payment.selectOption('unknown');
  finishRequest();
  await button('Compare alternatives').waitFor();
  assert.equal(await decision.getByText(cards[0].reason).count(),0);
  await payment.selectOption('cash');
  await page.unroute(recommendationPath);
  await page.route(recommendationPath, route => route.fulfill({
    headers:{'X-Nanti-Session-Scope':'different-account'},
    json:{outcome:'ranked',alternatives:cards},
  }));
  const foreignResponse = page.waitForResponse(response => response.url().endsWith('/alternatives/v2'));
  await button('Compare alternatives').click();
  await foreignResponse;
  await button('Compare alternatives').waitFor();
  assert.equal(await decision.getByText(cards[0].reason).count(),0);
  await page.unroute(recommendationPath);
  const impact = decision.locator('.decision-v2-financial-impact');
  assert.match(await impact.innerText(), /Estimated total payment\s+IDR\s+1,000,001\.00/);
  assert.match(await impact.innerText(), /1,999,999\.00/);
  const laptopGoal = {
    id: 'laptop', name: 'Laptop', targetAmount: '6000000', savedAmount: '2000000', targetDate: null,
  };
  const laptopTradeoff = decision.getByText('If you use savings set aside for “Laptop”, reaching that goal could take longer.', { exact: true });
  const courseTradeoff = decision.getByText('If you use savings set aside for “Course”, reaching that goal could take longer.', { exact: true });
  assert.equal(await laptopTradeoff.count(), 0);
  financialProfile = { ...profile, additional: { payday: null, goals: [laptopGoal] } };
  await button('Refresh data').click();
  await laptopTradeoff.waitFor();
  assert.equal(await laptopTradeoff.count(), 1);
  assert.equal(await heading.innerText(), 'Worth buying');
  financialProfile = { ...profile, additional: { payday: null, goals: [{ ...laptopGoal, name: 'Course' }] } };
  await button('Refresh data').click();
  await courseTradeoff.waitFor();
  assert.equal(await laptopTradeoff.count(), 0);
  financialProfile = { ...profile, additional: { payday: null, goals: [] } };
  await button('Refresh data').click();
  await courseTradeoff.waitFor({ state: 'hidden' });
  await decision.getByRole('heading', { name: 'Financial Profile Complete' }).waitFor();
  financialProfile = {
    ...profile,
    income: { ...profile.income, items: [{ monthlyNet: '3000000' }] },
    readiness: { ...profile.readiness, availableCash: '1600000' },
  };
  await button('Refresh data').click();
  await decision.getByRole('heading', { name: 'Best to wait', exact: true }).waitFor();
  const resilienceReason = decision.getByText(
    'After paying, you could have little money left for essentials and unexpected expenses.',
    { exact: true },
  );
  assert.equal(await resilienceReason.count(), 1);
  assert.equal(await decision.getByText('Based on your profile, this payment leaves some funds available.').count(), 0);
  financialProfile = profile;
  await button('Refresh data').click();
  await decision.getByRole('heading', { name: 'Worth buying', exact: true }).waitFor();
  assert.equal(await resilienceReason.count(), 0);
  await payment.selectOption('installment');
  const provider = decision.getByLabel('Financing provider');
  const tier = decision.getByLabel('Account tier');
  const term = decision.getByLabel('Term (months)');
  const credit = decision.getByRole('region', { name: /Installment estimate|Installment details from your offer/ });
  await decision.getByRole('heading', { name: 'Financial Profile Complete' }).waitFor();
  assert.equal(await decision.getByRole('link', { name: 'Update profile' }).count(), 0);
  await provider.selectOption('gopay');
  assert.equal(await tier.count(), 0);
  await term.selectOption('3');
  assert.match(await credit.innerText(), /Estimated monthly installment\s+From IDR\s+353,333\.51/);
  assert.match(await credit.innerText(), /This is an estimate\. Check the final amount/);
  assert.match(await impact.innerText(), /Estimated total payment\s+From IDR\s+1,060,000\.53/);
  financialProfile = {
    ...profile,
    income: { ...profile.income, items: [{ monthlyNet: '2200000' }] },
    additional: { payday: null, goals: [laptopGoal] },
  };
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', {
    key: 'nanti:financial-profile-changed', newValue: 'fixture-save-in-another-tab',
  })));
  await decision.getByRole('heading', { name: 'Best to wait', exact: true }).waitFor();
  const recommendation = decision.locator('.decision-v2-recommendation');
  assert.match(await recommendation.innerText(), /The estimated installment exceeds what you have left each month/);
  assert.match(await recommendation.innerText(), /Check the final installment in the provider’s app/);
  const installmentTradeoff = decision.getByText(
    'If you use part of the money you plan to save each month for these installments, reaching “Laptop” could take longer.',
    { exact: true },
  );
  assert.equal(await installmentTradeoff.count(), 1);
  financialProfile = profile;
  await button('Refresh data').click();
  await decision.getByRole('heading', { name: 'Financial Profile Complete' }).waitFor();
  assert.equal(await installmentTradeoff.count(), 0);
  await decision.getByText('Rates and sources', { exact: true }).click();
  assert.match(await decision.getByRole('link', { name: 'View source', exact: true }).getAttribute('href'), /gopay\.co\.id/);
  await provider.selectOption('shopee');
  await tier.selectOption('classic');
  await term.selectOption('12');
  assert.match(await credit.innerText(), /Estimated monthly installment\s+IDR.*– IDR/);
  await tier.selectOption('starter');
  assert.equal(await term.inputValue(), '');
  assert.equal(await term.locator('option[value="12"]').count(), 0);
  assert.equal(await credit.count(), 0);
  await term.selectOption('3');
  await button('Enter actual installment').click();
  const actual = decision.getByLabel('Actual monthly installment (Rp)');
  await actual.fill('1');
  await decision.getByRole('alert').filter({ hasText: 'The installments do not cover the item price.' }).waitFor();
  assert.equal(await credit.count(), 0);
  assert.equal(await actual.getAttribute('aria-invalid'), 'true');
  assert.equal(await decision.getByRole('heading', { name: 'Financial Profile Complete' }).count(), 1);
  await decision.getByText('Promotional discount', { exact: true }).click();
  await decision.getByLabel('Transaction discount (Rp)').fill('999998');
  assert.equal(await credit.count(), 0);
  await decision.getByLabel('This discount is shown in the offer.').check();
  assert.match(await impact.innerText(), /Price difference\s+-IDR\s+999,997\.50/);
  assert.equal(await impact.locator('.credit-difference-negative').count(), 1);
  await term.selectOption('1');
  assert.equal(await actual.inputValue(), '');
  await term.selectOption('3');
  await actual.fill('500000');
  assert.doesNotMatch(await credit.innerText(), /This is an estimate/);
  assert.equal(await decision.getByLabel('Down payment (Rp)').inputValue(), '0');
  assert.equal(await actual.inputValue(), '500,000');
  assert.match(await impact.innerText(), /Total payment\s+IDR\s+1,500,000\n/);
  assert.match(await impact.innerText(), /Price difference\s+\+IDR\s+499,999\.50/);
  assert.match(await impact.innerText(), /2,000,000\n/);
  assert.equal(await impact.locator('.credit-difference-positive').count(), 1);
  assert.equal(await decision.getByText(/After repayment|Monthly overview|Monthly projection details|Projection assumptions/).count(), 0);
  await actual.fill('600000');
  assert.match(await impact.innerText(), /1,800,000\n/);
  await actual.fill('3500000');
  assert.equal(await heading.innerText(), 'Best to hold off on buying');
  assert.match(await decision.locator('.decision-v2-recommendation').innerText(), /The installment exceeds what you have left each month/);
  await actual.fill('600000');
  assert.equal(await decision.getByRole('heading', { name: 'Complete your payment plan' }).count(), 0);
  await fit();
  await decision.getByText('Assessment details', { exact: true }).click();
  assert.equal(await decision.locator('details').filter({ hasText: 'Assessment details' }).getAttribute('open'), '');

  await button('Back to questions').click();
  assert.equal(await focused(), true);
  await decision.locator('.decision-v2-option').first().click();
  await button('Done').click();
  const productHeading = page.getByRole('dialog', { name: item.name }).getByRole('heading', { name: item.name });
  await productHeading.waitFor();
  await page.waitForFunction(name => document.activeElement?.textContent === name, item.name);

  financialProfile = { ...profile, income: { ...profile.income, stability: null } };
  await page.getByRole('button', { name: 'Help me decide' }).click();
  await button('I need it for something').click();
  await button('Solve a problem that gets in my way').click();
  await button('No').click();
  await button('No suitable option yet').click();
  await finishQuestions();
  await payment.selectOption('installment');
  await decision.getByText('Your budget details are incomplete').waitFor();
  await decision.getByText(/You can still review why you want the item/).waitFor();
  await provider.selectOption('akulaku');
  await term.fill('6');
  await actual.fill('250000');
  assert.match(await impact.innerText(), /Total payment\s+IDR\s+1,500,000\n/);
  await decision.getByText('Assessment details', { exact: true }).click();
  await decision.getByText('Income stability', { exact: true }).waitFor();
  assert.equal(await decision.getByText(/Missing profile information.*Monthly income/).count(), 0);
  financialProfile = profile;
  const popupEvent = page.waitForEvent('popup');
  await decision.getByRole('link', { name: 'Update profile' }).click();
  await (await popupEvent).close();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await decision.getByRole('heading', { name: 'Financial Profile Complete' }).waitFor();
  assert.equal(await decision.getByText('Income stability', { exact: true }).count(), 0);
  financialProfile = null;
  await button('Refresh data').click();
  assert.match(await impact.innerText(), /Monthly money left after the new installment\s+Unknown/);
  await decision.getByText(/Missing profile information.*Monthly income/).waitFor();
  financialProfileError = true;
  await button('Refresh data').click();
  await decision.getByRole('alert').filter({ hasText: 'We couldn’t load your budget details' }).waitFor();
  assert.equal(await actual.inputValue(), '250,000');
  financialProfileError = false;
  await button('Try again').click();
  await decision.getByText('Your budget details are incomplete').waitFor();

  await button('Done').click();
  const runScenario = async (width, answers, verifyResult, needsPayment = true) => {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole('button', { name: 'Help me decide' }).click();
    assert.equal(await decision.locator('.decision-v2-option').count(), 5);
    for (const answer of answers) {
      assert.equal(await focused(), true);
      await button(answer).click();
    }
    await decision.locator('.decision-v2-recommendation').waitFor();
    assert.equal(await payment.count(), Number(needsPayment));
    assert.equal(await focused(), true);
    assert.equal(await dialog.locator('.dialog-content').evaluate(element => element.scrollWidth <= element.clientWidth), true);
    await verifyResult?.();
    await button('Done').click();
  };
  financialProfile = profile;
  await runScenario(1280, [
    'I need to replace what I have', 'It’s broken', 'No suitable option yet',
    'An important activity would be disrupted', 'It misses an essential requirement',
  ], async () => {
    await payment.selectOption('cash');
    assert.equal(await heading.innerText(), 'This item does not meet your needs');
    const recommendation = decision.locator('.decision-v2-recommendation');
    assert.match(await recommendation.innerText(), /You need a replacement.*this item does not meet your needs/i);
    assert.match(await recommendation.innerText(), /Compare other items that meet your needs/);
  });
  await runScenario(390, [
    'I need to replace what I have', 'I’m worried it may be unsafe', 'No incident yet, but there’s a clear risk',
    'Yes, a cheaper option that meets my needs', 'It misses an essential requirement',
  ]);
  await runScenario(1280, [
    'I want an upgrade', 'Comfort or safety', 'Relief from discomfort',
    'No suitable option yet', 'An important activity would be disrupted', 'Almost every day', 'Meets my needs without unnecessary extras',
  ]);
  const interest = 'I like it or want to give it as a gift';
  await runScenario(390, [
    interest, 'I like the item itself', 'It helps me feel confident', 'Meets my needs without unnecessary extras',
  ], async () => {
    assert.equal(await heading.innerText(), 'Worth considering');
    assert.match(await decision.locator('.decision-v2-recommendation').innerText(), /offers something you value/);
  });
  await runScenario(1280, [
    interest, 'It’s for a hobby or collection', 'A new hobby I’d like to try', 'I’m not sure', 'Less than a month, before today',
    'It fits, with more features than I need',
  ], async () => {
    assert.equal(await heading.innerText(), 'More information would help');
  }, false);
  await runScenario(1280, [
    interest, 'It’s for a hobby or collection', 'It adds to my collection', 'Meets my needs without unnecessary extras',
  ]);
  await runScenario(390, [
    interest, 'It’s a gift', 'It suits their tastes', 'Soon', 'It meets their needs without unnecessary extras',
  ]);
  await runScenario(1280, [
    interest, 'A deal, trend, or recommendation', 'A deal or discount', 'I’m not sure',
    'No, the discount is what drew me in',
  ], async () => {
    assert.equal(await heading.innerText(), 'No need to buy');
    await button('Check your budget if you’re still considering it').click();
    await payment.waitFor();
    assert.equal(await decision.getByRole('heading', { name: 'Check your payment plan' })
      .evaluate(element => element === document.activeElement), true);
  }, false);
  await runScenario(390, [
    'I’m not sure why yet', 'I’m not sure',
  ], async () => {
    assert.equal(await heading.innerText(), 'More information would help');
  }, false);

  await runScenario(320, [
    'I need to replace what I have', 'It’s broken', 'Yes, a free option with the same benefit',
  ], async () => {
    assert.equal(await heading.innerText(), 'No need to buy');
    assert.equal(await button('Compare alternatives').count(), 0);
  }, false);

  await page.keyboard.press('Escape');
  financialProfile = { ...profile, additional: { payday: null, goals: [laptopGoal] } };
  await page.getByRole('button', { name: 'Ganti ke Bahasa Indonesia' }).first().click();
  await page.getByRole('button', { name: `Bantu putuskan untuk ${item.name}` }).click();
  await page.getByRole('button', { name: 'Pertimbangkan beli' }).click();
  const localized = page.getByRole('dialog', { name: 'Pertimbangkan beli' }).locator('.decision-v2');
  await localized.getByRole('heading', { name: 'Apa yang bikin kamu kepikiran beli barang ini?' }).waitFor();
  await localized.getByRole('button', { name: 'Barang yang sekarang perlu diganti' }).click();
  await localized.getByRole('heading', { name: 'Gimana kondisi barang yang sekarang?' }).waitFor();
  await localized.getByRole('button', { name: 'Kurang nyaman' }).click();
  await localized.getByRole('heading', { name: 'Ada pilihan lain yang bisa memenuhi kebutuhanmu?' }).waitFor();
  await localized.getByRole('button', { name: 'Kembali', exact: true }).click();
  for (const answer of ['Sudah tidak bisa dipakai', 'Belum ada yang sesuai', 'Aktivitas penting terganggu', 'Ada syarat penting yang tidak terpenuhi']) {
    await localized.getByRole('button', { name: answer, exact: true }).click();
  }
  await localized.getByLabel('Cara bayar').selectOption('cash');
  await localized.getByRole('heading', { name: 'Barang ini belum sesuai kebutuhanmu' }).waitFor();
  await localized.getByText('Kamu perlu barang pengganti, tapi barang ini belum sesuai dengan kebutuhanmu.').waitFor();
  await localized.getByText('Kalau kamu memakai tabungan untuk “Laptop”, kamu mungkin butuh waktu lebih lama untuk mencapai tujuan itu.', { exact: true }).waitFor();

  await page.route('**/api/recommendations/alternatives/v2', route => route.fulfill({
    json:{outcome:'insufficient_product_evidence',message:'Informasi produknya belum cukup untuk menyarankan pengganti.',alternatives:[]},
  }));
  await localized.getByRole('button',{name:'Bandingkan pilihan lain'}).click();
  await localized.getByText('Informasi produknya belum cukup untuk menyarankan pengganti.').waitFor();
  assert.equal(await localized.getByRole('link',{name:'Lihat produk'}).count(),0);

  assert.deepEqual(profileWrites, []);
  assert.deepEqual(errors, []);
  console.log('PASS guided purchase decision, financial impact and responsive dialog');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
