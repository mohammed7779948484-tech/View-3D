/** Plan step 5: the quote in Pascal's window and as a PDF (Electron printToPDF), English and Arabic. */
import { expect, test } from '@playwright/test';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchApp } from './launch';

const FIXTURE = resolve(import.meta.dirname, '../fixtures/m1-document.json');
const I18N = resolve(import.meta.dirname, '../../app/renderer/i18n');
const SLOW = 60_000; // SwiftShader draws WebGPU in software; the first load is slow.

// Worked out by hand from test/fixtures/m1-document.json: 11 placements, 4 products, one variant ("default") each.
//   test-showcase f01,f02 = 2; test-counter-long f03 = 1; test-wall-shelf f04..f08 = 5; test-gondola-double f09..f11 = 3.
// Every product has priceCents null, so every line is "price unknown", the known total is $0.00,
// the bill is not complete (notFinal is shown) and 11 units are without a price.
const LINES: { product: string; quantity: number; name: string }[] = [
  { product: 'test-showcase', quantity: 2, name: 'TEST glass showcase' },
  { product: 'test-counter-long', quantity: 1, name: 'TEST long counter' },
  { product: 'test-wall-shelf', quantity: 5, name: 'TEST wall shelving unit' },
  { product: 'test-gondola-double', quantity: 3, name: 'TEST double-sided gondola' },
];
const UNPRICED_UNITS = 11;

type Tree = { [key: string]: string | Tree };
/** One string of en.json / ar.json by dotted key; {{count}} filled in. Throws when the key does not exist. */
function str(lang: 'en' | 'ar', key: string, count?: number): string {
  let node: string | Tree | undefined = JSON.parse(readFileSync(join(I18N, `${lang}.json`), 'utf8')) as Tree;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  if (typeof node !== 'string') throw new Error(`${lang}.json has no ${key}`);
  return count === undefined ? node : node.replace(/\{\{\s*count\s*\}\}/g, String(count));
}

let app: ElectronApplication | undefined;
let dir = '';
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'view3d-e2e-quote-'));
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  rmSync(dir, { recursive: true, force: true });
});

async function openProjectInPascal(a: ElectronApplication, main: Page, lang: 'en' | 'ar'): Promise<Page> {
  const file = join(dir, 'shop.json');
  copyFileSync(FIXTURE, file);
  await a.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog;
  }, file);
  await main.getByRole('button', { name: lang === 'ar' ? str('ar', 'start.open') : 'Open a project' }).click();
  const button = main.getByRole('button', { name: str(lang, 'project.openInPascal'), exact: true });
  await expect(button).toBeVisible({ timeout: 10_000 });
  const opened = a.waitForEvent('window', { timeout: SLOW });
  await button.click();
  return opened;
}

const quote = (p: Page): Locator => p.locator('[data-testid="retail-quote"]');
const host = (p: Page): Locator => p.locator('[data-testid="pascal-host"]');
const stubSave = (a: ElectronApplication, path: string): Promise<void> =>
  a.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: p })) as typeof dialog.showSaveDialog;
  }, path);

async function expectPdf(path: string): Promise<void> {
  await expect.poll(() => existsSync(path) && statSync(path).size > 0, { timeout: 30_000 }).toBe(true);
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('%PDF');
  expect(bytes.length).toBeGreaterThan(1024);
}

test('English: the quote lists each product of m1 with its count; no price is known, so it is not final', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const pascal = await openProjectInPascal(app, launched.page, 'en');
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11', { timeout: SLOW });

  const items = quote(pascal).locator('li[data-product][data-variant]');
  await expect(items).toHaveCount(LINES.length, { timeout: SLOW });
  for (const line of LINES) {
    const li = quote(pascal).locator(`li[data-product="${line.product}"][data-variant="default"]`);
    await expect(li).toHaveCount(1);
    const text = (await li.innerText()).trim();
    expect(text, `${line.product} quantity`).toMatch(new RegExp(`(^|\\D)${line.quantity}(\\D|$)`));
    expect(text).toContain(line.name);
    // Every line is a dollar amount or the unknown-price text; m1 has no price, so it is the text.
    expect(text.includes(str('en', 'retail.quote.priceUnknown')) || /\$[\d,]+\.\d{2}/.test(text)).toBe(true);
    expect(text).toContain(str('en', 'retail.quote.priceUnknown'));
    expect(text).not.toMatch(/\$\d/);
    expect(text).not.toContain('retail.quote');
  }

  const total = pascal.locator('[data-testid="quote-total"]');
  await expect(total).toContainText('$0.00');
  await expect(total).toContainText(str('en', 'retail.quote.notFinal'));
  await expect(total).toContainText(str('en', 'retail.quote.unpriced', UNPRICED_UNITS));
});

test('English: Save quote as PDF writes a real PDF to the chosen path', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const pascal = await openProjectInPascal(app, launched.page, 'en');
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11', { timeout: SLOW });

  const target = join(dir, 'quote.pdf');
  await stubSave(app, target);
  await quote(pascal).getByRole('button', { name: str('en', 'retail.quote.savePdf'), exact: true }).click();
  await expectPdf(target);
});

test('Arabic: the quote is right to left, the button has the Arabic label, and the PDF is written', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  await launched.page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('ar');
  const pascal = await openProjectInPascal(app, launched.page, 'ar');
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11', { timeout: SLOW });

  await expect(quote(pascal)).toHaveAttribute('dir', 'rtl', { timeout: SLOW });
  const button = quote(pascal).getByRole('button', { name: str('ar', 'retail.quote.savePdf'), exact: true });
  await expect(button).toBeVisible();

  const target = join(dir, 'quote-ar.pdf');
  await stubSave(app, target);
  await button.click();
  await expectPdf(target);
});

test('no request leaves the computer while the quote is printed', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const pascal = await openProjectInPascal(app, launched.page, 'en');
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11', { timeout: SLOW });

  // Collected after loading, so only what printing asks for is seen (as in pascal.spec.ts, onCompleted/onErrorOccurred are free).
  await app.evaluate(({ session }) => {
    const seen: { url: string; error?: string }[] = [];
    (globalThis as { __requests?: typeof seen }).__requests = seen;
    const filter = { urls: ['<all_urls>'] };
    session.defaultSession.webRequest.onCompleted(filter, (d) => void seen.push({ url: d.url }));
    session.defaultSession.webRequest.onErrorOccurred(filter, (d) => void seen.push({ url: d.url, error: d.error }));
  });
  const target = join(dir, 'quote-offline.pdf');
  await stubSave(app, target);
  await quote(pascal).getByRole('button', { name: str('en', 'retail.quote.savePdf'), exact: true }).click();
  await expectPdf(target);

  const requests = await app.evaluate(() => (globalThis as { __requests?: { url: string }[] }).__requests ?? []);
  expect(requests.map((r) => r.url).filter((u) => /^(https?|wss?):/i.test(u))).toEqual([]);
});
