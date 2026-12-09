/**
 * Owner decision 2026-12-09: the legacy project editor is retired. The main window keeps only its start screen,
 * and every room (new, opened, scanned) is handed to Pascal's window.
 */
import { expect, test } from '@playwright/test';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchApp } from './launch';

const ROOT = resolve(import.meta.dirname, '../..');
const I18N = join(ROOT, 'app/renderer/i18n');
const FIXTURE = join(ROOT, 'test/fixtures/m1-document.json');
const SCAN = join(ROOT, 'test/fixtures/scans/roomtrace-sample.json');
const L_SHOP = join(ROOT, 'app/renderer/pascal/l-shop.json');
const SLOW = 60_000; // SwiftShader draws WebGPU in software; the first load is slow.

type Tree = { [key: string]: string | Tree };
/** One string of en.json / ar.json by dotted key. Throws, naming the key, when it does not exist. */
function str(lang: 'en' | 'ar', key: string): string {
  let node: string | Tree | undefined = JSON.parse(readFileSync(join(I18N, `${lang}.json`), 'utf8')) as Tree;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  if (typeof node !== 'string') throw new Error(`${lang}.json has no ${key}`);
  return node;
}

let app: ElectronApplication | undefined;
let dir = '';
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'view3d-e2e-start-'));
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  rmSync(dir, { recursive: true, force: true });
});

const stubOpen = (a: ElectronApplication, path: string): Promise<void> =>
  a.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog;
  }, path);
const host = (p: Page): Locator => p.locator('[data-testid="pascal-host"]');

/** The start screen must be all the main window ever shows once a room is open in Pascal: no project screen, no 2D plan, no review screen. */
async function expectStartScreenOnly(main: Page): Promise<void> {
  await expect(main.getByRole('button', { name: str('en', 'start.open'), exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
  await expect(main.locator('svg[aria-label="Plan"]')).toHaveCount(0);
  await expect(main.getByRole('heading', { name: 'Check the scan' })).toHaveCount(0);
}

test('the start screen shows New shop, Open, Import a scan, Catalog and Diagnostics, and nothing else', async () => {
  const launched = await launchApp();
  app = launched.app;
  // The four room buttons and the Diagnostics link are the only buttons on the page (5 in all).
  const names = [str('en', 'start.newShop'), str('en', 'start.open'), str('en', 'start.importScan'), str('en', 'start.catalog'), str('en', 'start.diagnostics')];
  for (const name of names) await expect(launched.page.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(launched.page.getByRole('button')).toHaveCount(names.length);
  expect(names).toEqual(['New shop', 'Open a project', 'Import a shop scan', 'Catalog', 'Diagnostics']);
  for (const gone of ['Type the walls', 'Draw the shop', 'Pascal editor (preview)']) {
    await expect(launched.page.getByRole('button', { name: gone, exact: true })).toHaveCount(0);
  }
});

test('New shop opens Pascal with an empty scene', async () => {
  test.setTimeout(150_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const opened = app.waitForEvent('window', { timeout: SLOW });
  await launched.page.getByRole('button', { name: str('en', 'start.newShop'), exact: true }).click();
  const pascal = await opened;
  // Empty: no walls and no fixtures (not the 6-wall L-shaped test shop).
  await expect(host(pascal)).toHaveAttribute('data-walls', '0', { timeout: SLOW });
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '0');
  await expectStartScreenOnly(launched.page);
});

test('Open a project with a design document opens that room in Pascal, and the main window stays on the start screen', async () => {
  test.setTimeout(150_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const file = join(dir, 'shop.json');
  copyFileSync(FIXTURE, file);
  await stubOpen(app, file);
  const opened = app.waitForEvent('window', { timeout: SLOW });
  await launched.page.getByRole('button', { name: str('en', 'start.open'), exact: true }).click();
  const pascal = await opened;
  // Worked out by hand from test/fixtures/m1-document.json: the outline has 5 corners (5 walls, no columns)
  // and 11 placements f01..f11, all four products are in the document, so 11 fixtures.
  await expect(host(pascal)).toHaveAttribute('data-walls', '5', { timeout: SLOW });
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '11');
  await expectStartScreenOnly(launched.page);
});

test('Open a project with a saved scene file opens it in Pascal directly', async () => {
  test.setTimeout(150_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  // A scene file as Pascal's save writes it ({ format, version, scene }), made from the L-shaped test shop scene:
  // 6 walls (hand-counted in app/renderer/pascal/l-shop.json) and no fixtures.
  const scene = JSON.parse(readFileSync(L_SHOP, 'utf8')) as unknown;
  const file = join(dir, 'scene.json');
  writeFileSync(file, `${JSON.stringify({ format: 'view3d-scene', version: 1, scene }, null, 2)}\n`);
  await stubOpen(app, file);
  const opened = app.waitForEvent('window', { timeout: SLOW });
  await launched.page.getByRole('button', { name: str('en', 'start.open'), exact: true }).click();
  const pascal = await opened;
  await expect(host(pascal)).toHaveAttribute('data-walls', '6', { timeout: SLOW });
  await expect(host(pascal)).toHaveAttribute('data-fixtures', '0');
  await expectStartScreenOnly(launched.page);
});

test('a file that is not a project shows the translated alert and the start screen stays', async () => {
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const broken = join(dir, 'broken.json');
  writeFileSync(broken, 'not json at all'); // invalid JSON: its first (only) line is line 1
  await stubOpen(app, broken);
  await launched.page.getByRole('button', { name: str('en', 'start.open'), exact: true }).click();
  await expect(launched.page.getByRole('alert')).toContainText('line 1');
  const extra = await app.waitForEvent('window', { timeout: 2_000 }).catch(() => null);
  expect(extra).toBeNull();
  expect(app.windows().length).toBe(1);
  await expectStartScreenOnly(launched.page);
});

test('Import a shop scan shows the review on the start screen first; "Use this shop" then opens Pascal with the scanned room', async () => {
  test.setTimeout(150_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  await stubOpen(app, SCAN);
  await launched.page.getByRole('button', { name: str('en', 'start.importScan'), exact: true }).click();
  // The review step: "Check the scan" with the findings and the one pending window; Pascal has not opened.
  await expect(launched.page.getByRole('heading', { name: str('en', 'scan.title') })).toBeVisible({ timeout: 5_000 });
  await expect(launched.page.getByRole('list', { name: str('en', 'scan.findingsLabel') }).getByRole('listitem')).toHaveCount(5);
  await expect(launched.page.getByRole('group', { name: 'Window 1' })).toBeVisible();
  expect(app.windows().length).toBe(1);
  // The sample's one window has no sill height: leave it out, then use the room.
  await launched.page.getByRole('button', { name: str('en', 'scan.leaveOut'), exact: true }).click();
  const opened = app.waitForEvent('window', { timeout: SLOW });
  await launched.page.getByRole('button', { name: str('en', 'scan.use'), exact: true }).click();
  const pascal = await opened;
  // The RoomTrace sample has 7 corners (see CORNERS in the old scan-import spec), so 7 walls, and no window (left out).
  await expect(host(pascal)).toHaveAttribute('data-walls', '7', { timeout: SLOW });
  await expect(host(pascal)).toHaveAttribute('data-windows', '0');
  // Back on the start screen once Pascal has the room: the review is gone.
  await expectStartScreenOnly(launched.page);
});

test('in Arabic the New shop button has the Arabic label and the page is right to left', async () => {
  const launched = await launchApp();
  app = launched.app;
  await launched.page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('ar');
  await expect(launched.page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(launched.page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(launched.page.getByRole('button', { name: str('ar', 'start.newShop'), exact: true })).toBeVisible();
  expect(str('ar', 'start.newShop')).toBe('متجر جديد');
  await expect(launched.page.getByRole('button', { name: 'New shop', exact: true })).toHaveCount(0);
});
