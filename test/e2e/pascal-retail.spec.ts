/** Plan step 4, second increment: the retail panel (findings, real products, automatic layout) in Pascal's window, in English and Arabic. */
import { expect, test } from '@playwright/test';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchApp } from './launch';

const FIXTURE = resolve(import.meta.dirname, '../fixtures/m1-document.json');
const I18N = resolve(import.meta.dirname, '../../app/renderer/i18n');
const SLOW = 60_000; // SwiftShader draws WebGPU in software; the first load is slow.

type Tree = { [key: string]: string | Tree };
/** One string of en.json / ar.json by dotted key; {{n}} filled in. Throws when the key does not exist. */
function str(lang: 'en' | 'ar', key: string, n?: number): string {
  let node: string | Tree | undefined = JSON.parse(readFileSync(join(I18N, `${lang}.json`), 'utf8')) as Tree;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  if (typeof node !== 'string') throw new Error(`${lang}.json has no ${key}`);
  return n === undefined ? node : node.replace(/\{\{\s*n\s*\}\}/g, String(n));
}

let app: ElectronApplication | undefined;
let dir = '';
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'view3d-e2e-retail-'));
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

const panel = (p: Page): Locator => p.locator('[data-testid="retail-panel"]');
const host = (p: Page): Locator => p.locator('[data-testid="pascal-host"]');
const fixtureCount = async (p: Page): Promise<number> => Number(await host(p).getAttribute('data-fixtures'));
const undo = async (p: Page): Promise<void> => {
  await p.locator('[data-testid="retail-panel"]').click({ position: { x: 2, y: 2 } });
  await p.keyboard.press('Control+z');
};

test('English: the panel is left to right; findings are words; one real product is placed and undone', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const pascal = await openProjectInPascal(app, launched.page, 'en');
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11', { timeout: SLOW });

  await expect(panel(pascal)).toHaveAttribute('dir', 'ltr');
  await expect(panel(pascal)).toHaveAttribute('lang', 'en');

  const items = pascal.locator('[data-testid="retail-findings"] li');
  const expected = Number(await host(pascal).getAttribute('data-findings'));
  await expect.poll(() => items.count()).toBeGreaterThanOrEqual(expected);
  expect(await items.count()).toBeGreaterThan(0);
  for (const text of await items.allTextContents()) {
    expect(text.trim().length).toBeGreaterThan(0);
    expect(text).not.toMatch(/^\s*retail[._]/);
    expect(text).not.toContain('retail.findings');
  }

  const place = pascal.locator('[data-testid="retail-products"] [data-product="nhf-c"] button', { hasText: str('en', 'retail.place') });
  await expect(place).toBeEnabled({ timeout: SLOW });
  await place.click();
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '12');
  await undo(pascal);
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11');
});

test('Arabic: the panel is right to left and its Place button has the Arabic label', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  await launched.page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('ar');
  const pascal = await openProjectInPascal(app, launched.page, 'ar');
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11', { timeout: SLOW });

  await expect(panel(pascal)).toHaveAttribute('dir', 'rtl');
  await expect(panel(pascal)).toHaveAttribute('lang', 'ar');
  const place = pascal.locator('[data-testid="retail-products"] [data-product="nhf-c"] button');
  await expect(place).toHaveText(str('ar', 'retail.place'), { timeout: SLOW });
  for (const text of await pascal.locator('[data-testid="retail-findings"] li').allTextContents()) {
    expect(text.trim().length).toBeGreaterThan(0);
    expect(text).not.toContain('retail.findings');
  }
});

test('layout: two catalog products are proposed and applied as one undo step', async () => {
  test.setTimeout(300_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  // A layout needs an entrance (Pascal's test shop has no door): the owner's m1 project has one.
  const pascal = await openProjectInPascal(app, launched.page, 'en');
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11', { timeout: SLOW });

  const layout = pascal.locator('[data-testid="retail-layout"]');
  await layout.locator('input[type=number][data-product="nhf-g"][data-variant="default"]').fill('2');
  await layout.locator('input[type=number][data-product="nhf-s-1"][data-variant="default"]').fill('1');
  await layout.getByRole('button', { name: str('en', 'retail.propose'), exact: true }).click();
  const apply = layout.getByRole('button', { name: str('en', 'retail.applyOption', 1), exact: true });
  await expect(apply).toBeVisible({ timeout: SLOW });
  await apply.click();

  await expect.poll(() => fixtureCount(pascal)).toBeGreaterThan(0);
  const items = pascal.locator('[data-testid="retail-findings"] li');
  const none = str('en', 'retail.findings.none');
  const texts = (await items.allTextContents()).map((t) => t.trim());
  expect(texts.length === 0 || (texts.length === 1 && texts[0] === none)).toBe(true);

  await undo(pascal);
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11');
});

test('layout in a room without an entrance says why, and offers no option', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const opened = app.waitForEvent('window', { timeout: SLOW });
  await launched.page.getByRole('button', { name: 'Pascal editor (preview)', exact: true }).click();
  const pascal = await opened;
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '0', { timeout: SLOW });
  const layout = pascal.locator('[data-testid="retail-layout"]');
  await layout.locator('input[type=number][data-product="nhf-g"][data-variant="default"]').fill('1');
  await layout.getByRole('button', { name: str('en', 'retail.propose'), exact: true }).click();
  // The sentence up to its {{reasons}} placeholder, then the room check's own reason.
  await expect(panel(pascal).getByRole('alert')).toContainText(str('en', 'retail.noOption').split('{{')[0]!.trim());
  await expect(panel(pascal).getByRole('alert')).toContainText('entrance');
  await expect(panel(pascal).getByRole('alert')).not.toContainText('Error:');
  await expect(layout.getByRole('button', { name: str('en', 'retail.applyOption', 1), exact: true })).toHaveCount(0);
});

test('a product whose size is unknown has a disabled Place button', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const opened = app.waitForEvent('window', { timeout: SLOW });
  await launched.page.getByRole('button', { name: 'Pascal editor (preview)', exact: true }).click();
  const pascal = await opened;
  await expect(host(pascal)).toHaveAttribute('data-walls', '6', { timeout: SLOW });

  const label = str('en', 'retail.place');
  const unknown = pascal.locator('[data-testid="retail-products"] [data-product="nhf-s"] button', { hasText: label });
  await expect(unknown).toBeDisabled({ timeout: SLOW });
  await expect(pascal.locator('[data-testid="retail-products"] [data-product="nhf-c"] button', { hasText: label })).toBeEnabled();
});

const doors = (p: Page): Locator => p.locator('[data-testid="retail-doors"]');
const m1Door = (p: Page): Locator => doors(p).locator('li[data-door="door_entrance"]'); // m1 opening "entrance" -> door node door_entrance

test('doors: the m1 entrance door is checked, unchecking it is one undo step', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const pascal = await openProjectInPascal(app, launched.page, 'en');
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11', { timeout: SLOW });

  await expect(doors(pascal).locator('li')).toHaveCount(1, { timeout: SLOW });
  const box = m1Door(pascal).getByRole('checkbox', { name: str('en', 'retail.entrance'), exact: true });
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(box).not.toBeChecked();
  await undo(pascal);
  await expect(box).toBeChecked();
});

test('doors: a room without a door says so', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const opened = app.waitForEvent('window', { timeout: SLOW });
  await launched.page.getByRole('button', { name: 'Pascal editor (preview)', exact: true }).click();
  const pascal = await opened;
  await expect(host(pascal)).toHaveAttribute('data-walls', '6', { timeout: SLOW });
  await expect(doors(pascal)).toContainText(str('en', 'retail.noDoors'), { timeout: SLOW });
  await expect(doors(pascal).locator('li')).toHaveCount(0);
});

test('layout options show their score and what could not be placed', async () => {
  test.setTimeout(300_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const pascal = await openProjectInPascal(app, launched.page, 'en');
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11', { timeout: SLOW });
  const layout = pascal.locator('[data-testid="retail-layout"]');
  const input = layout.locator('input[type=number][data-product="nhf-g"][data-variant="default"]');
  const propose = layout.getByRole('button', { name: str('en', 'retail.propose'), exact: true });
  const option1 = layout.locator('li[data-option="1"]');

  // Small quantity: everything fits, so no unplaced line.
  await input.fill('1');
  await propose.click();
  await expect(option1).toBeVisible({ timeout: SLOW });
  await expect(option1).toContainText(str('en', 'retail.score').split('{{')[0]!.trim());
  await expect(option1).toContainText(/\d/);
  await expect(option1).not.toContainText('Gondola 4 feet');
  // Pascal's verdict on the option (Usage Field and retail checks, owner question 23): a count, shown in words.
  await expect(option1).toHaveAttribute('data-findings', /^\d+$/);
  await expect(option1).toContainText(str('en', 'retail.optionFindings').split('{{')[0]!.trim());

  // Far too many for the room: something is left out and named.
  await input.fill('40');
  await propose.click();
  await expect(option1).toContainText(str('en', 'retail.score').split('{{')[0]!.trim(), { timeout: SLOW });
  await expect(option1).toContainText(/\d/);
  await expect(option1).toContainText('Gondola 4 feet');
  await expect(option1).toContainText('×');
  await expect(option1.getByRole('button', { name: str('en', 'retail.applyOption', 1), exact: true })).toBeVisible();
});

test('Arabic: the entrance checkbox has the Arabic label', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  await launched.page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('ar');
  const pascal = await openProjectInPascal(app, launched.page, 'ar');
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11', { timeout: SLOW });
  await expect(m1Door(pascal).getByRole('checkbox', { name: str('ar', 'retail.entrance'), exact: true })).toBeVisible({ timeout: SLOW });
});
