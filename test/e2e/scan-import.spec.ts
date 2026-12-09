/**
 * Issue M2-11 (UI), restored on Pascal (decision 0009 point 5): import a RoomTrace scan, check what it did not know on
 * the start screen, decide the windows, then use the room: Pascal opens with the reviewed room.
 */
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchApp } from './launch';
import { Harness } from './editor-helpers';

const h = new Harness();
test.beforeEach(() => h.begin());
test.afterEach(() => h.end());

const FIRST = { timeout: 5000 };
const SLOW = 60_000; // SwiftShader draws WebGPU in software; the first load is slow.
const ROOT = resolve(import.meta.dirname, '../..');
const SAMPLE = join(ROOT, 'test/fixtures/scans/roomtrace-sample.json');

type Tree = { [key: string]: string | Tree };
/** One string of en.json / ar.json by dotted key. Throws, naming the key, when it does not exist. */
function str(lang: 'en' | 'ar', key: string): string {
  const path = join(ROOT, `app/renderer/i18n/${lang}.json`);
  if (!existsSync(path)) throw new Error(`${path} is missing`);
  let node: string | Tree | undefined = JSON.parse(readFileSync(path, 'utf8')) as Tree;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  if (typeof node !== 'string') throw new Error(`${lang}.json has no ${key}`);
  return node;
}
/** The fixed pieces of a template: everything between its {{placeholders}}. */
const pieces = (template: string): string[] => template.split(/\{\{[^}]*\}\}/).map((s) => s.trim()).filter((s) => s !== '');

async function stubOpen(path: string): Promise<void> {
  await h.app!.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog;
  }, path);
}
async function importScan(page: Page, path: string = SAMPLE, label = str('en', 'start.importScan')): Promise<void> {
  await stubOpen(path);
  const button = page.getByRole('button', { name: label, exact: true });
  await expect(button).toBeVisible(FIRST);
  await button.click();
}
/** The app with WebGPU (Pascal opens in this test) and the sample imported: the review is on screen. */
async function launchReview(path: string = SAMPLE): Promise<Page> {
  const launched = await launchApp({ userDataDir: h.dir, webgpu: true });
  h.app = launched.app;
  h.page = launched.page;
  await importScan(launched.page, path);
  await expect(launched.page.getByRole('heading', { name: str('en', 'scan.title') })).toBeVisible(FIRST);
  return launched.page;
}

const findings = (page: Page): Locator => page.getByRole('list', { name: str('en', 'scan.findingsLabel') });
const group = (page: Page, n: number): Locator => page.getByRole('group', { name: str('en', 'scan.window').replace('{{n}}', String(n)) });
const sill = (page: Page): Locator => page.getByRole('textbox', { name: str('en', 'scan.sill') });
const addWindow = (page: Page): Locator => page.getByRole('button', { name: str('en', 'scan.addWindow'), exact: true });
const leaveOut = (page: Page): Locator => page.getByRole('button', { name: str('en', 'scan.leaveOut'), exact: true });
const useRoom = (page: Page): Locator => page.getByRole('button', { name: str('en', 'scan.use'), exact: true });
const host = (p: Page): Locator => p.locator('[data-testid="pascal-host"]');

/** Clicks "Use this shop" and returns the Pascal window it opens. */
async function useAndOpen(page: Page): Promise<Page> {
  const opened = h.app!.waitForEvent('window', { timeout: SLOW });
  await useRoom(page).click();
  return opened;
}

type Node = { id: string; type: string; height?: number; position?: number[]; metadata?: { retail?: { import?: { source?: unknown } } } };

test('a file that is not a readable RoomTrace scan is explained and the start screen stays', async () => {
  const page = await h.launch();
  const broken = join(h.dir, 'broken.json');
  writeFileSync(broken, 'not json');
  await importScan(page, broken);
  await expect(page.getByRole('alert')).toBeVisible(FIRST);
  await expect(page.getByRole('button', { name: 'Import a shop scan' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Check the scan' })).toBeHidden();

  const newer = join(h.dir, 'newer.json');
  const sample = JSON.parse(readFileSync(SAMPLE, 'utf8')) as Record<string, unknown>;
  writeFileSync(newer, JSON.stringify({ ...sample, schemaVersion: 3 }));
  await importScan(page, newer);
  await expect(page.getByRole('alert')).toBeVisible(FIRST);
  await expect(page.getByRole('alert')).not.toContainText('line 1');
  await expect(page.getByRole('button', { name: 'Import a shop scan' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Check the scan' })).toBeHidden();
});

test('the bridge has openScan and nothing unexpected', async () => {
  const page = await h.launch();
  const keys = await page.evaluate(() => {
    const bridge = (globalThis as unknown as { view3d?: Record<string, unknown> }).view3d;
    return bridge === undefined ? null : Object.keys(bridge).sort();
  });
  expect(keys).toEqual(['closeWindow', 'loadCatalog', 'onCloseRequested', 'openPascal', 'openProject', 'openScan', 'saveCatalog', 'saveProject']);
});

test('the sample: the review lists what the scan did not know and has one group for its one window', async () => {
  test.setTimeout(60_000);
  const page = await launchReview();
  const items = findings(page).getByRole('listitem');
  // Worked out by hand from the sample: two gaps (811 mm on wall 3, 471 mm on wall 5), one window with no sill on
  // wall 2, no doors, axes assumed = 5 findings.
  await expect(items).toHaveCount(5, FIRST);
  const text = (await items.allInnerTexts()).join('\n');
  expect(text).toContain('81.1 cm');
  expect(text).toContain('47.1 cm');
  for (const code of ['gap-filled', 'window-sill-unknown', 'no-doors', 'axes-assumed']) {
    for (const piece of pieces(str('en', `scan.findings.${code}`))) expect(text, `${code}: ${piece}`).toContain(piece);
  }
  await expect(group(page, 1)).toBeVisible();
  await expect(group(page, 2)).toHaveCount(0);
  await expect(useRoom(page)).toBeDisabled();
  // Review only: Pascal has not opened yet.
  expect(h.app!.windows().length).toBe(1);
});

test('a scan that lists doors says so: the doors-not-read sentence replaces "no doors"', async () => {
  test.setTimeout(60_000);
  const sample = JSON.parse(readFileSync(SAMPLE, 'utf8')) as { rooms: { doors: unknown[] }[] };
  sample.rooms[0]!.doors = [{}, {}]; // two doors the version cannot read
  const withDoors = join(h.dir, 'with-doors.json');
  writeFileSync(withDoors, JSON.stringify(sample));
  const page = await launchReview(withDoors);
  const items = findings(page).getByRole('listitem');
  await expect(items).toHaveCount(5, FIRST);
  const text = (await items.allInnerTexts()).join('\n');
  expect(text).toContain('The scan lists 2 doors, which this version cannot read. Add them in the editor.');
  expect(text).not.toContain('The scan has no doors.');
});

test('the sample: decide the window (sill 900 mm), use the room, and the saved scene keeps the source and the sill', async () => {
  test.setTimeout(240_000);
  const page = await launchReview();
  await sill(page).fill('90'); // the start screen shows centimetres: 90 cm = 900 mm
  await addWindow(page).click();
  await expect(group(page, 1)).toHaveCount(0);
  await expect(useRoom(page)).toBeEnabled();
  const pascal = await useAndOpen(page);

  // The sample has 7 corners (hand-counted in the scan), so 7 walls; the decided window is the one window.
  await expect(host(pascal)).toHaveAttribute('data-walls', '7', { timeout: SLOW });
  await expect(host(pascal)).toHaveAttribute('data-windows', '1');

  const target = join(h.dir, 'scan-scene.json');
  await h.app!.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: p })) as typeof dialog.showSaveDialog;
  }, target);
  await pascal.locator('[data-testid="pascal-save"]').click();
  await expect.poll(() => existsSync(target), { timeout: 10_000 }).toBe(true);
  const saved = JSON.parse(readFileSync(target, 'utf8')) as { scene: { nodes: Record<string, Node> } };
  const nodes = Object.values(saved.scene.nodes);
  const site = nodes.find((n) => n.type === 'site')!;
  expect(site.metadata?.retail?.import?.source).toEqual({ kind: 'roomtrace', fileName: 'roomtrace-sample.json' });
  const windows = nodes.filter((n) => n.type === 'window');
  expect(windows).toHaveLength(1);
  // Pascal's window node stores its centre height, not the sill: position[1] = sill + height / 2
  // = 0.900 + 1.293709 / 2 = 0.900 + 0.6468545 = 1.5468545 m (the sample's window is 1293709 um high); 1 mm tolerance.
  expect(windows[0]!.height).toBeCloseTo(1.293709, 3);
  expect(windows[0]!.position![1]).toBeCloseTo(1.5468545, 3);
});

test('leaving the window out gives a room with no windows', async () => {
  test.setTimeout(240_000);
  const page = await launchReview();
  await expect(useRoom(page)).toBeDisabled();
  await leaveOut(page).click();
  await expect(group(page, 1)).toHaveCount(0);
  await expect(useRoom(page)).toBeEnabled();
  const pascal = await useAndOpen(page);
  await expect(host(pascal)).toHaveAttribute('data-walls', '7', { timeout: SLOW });
  await expect(host(pascal)).toHaveAttribute('data-windows', '0');
});

test('a window that would reach above the ceiling is refused and stays pending', async () => {
  test.setTimeout(60_000);
  const page = await launchReview();
  await sill(page).fill('150'); // 150 cm = 1500 mm; 1500 + 1293.709 = 2793.709 mm, above the 2256 mm ceiling
  await addWindow(page).click();
  await expect(page.getByRole('alert')).toContainText(/reaches .+ above the floor, higher than the .+ ceiling/);
  await expect(group(page, 1)).toBeVisible();
  await expect(sill(page)).toBeVisible();
  await expect(useRoom(page)).toBeDisabled();
  expect(h.app!.windows().length).toBe(1);

  await sill(page).fill('90'); // 900 + 1293.709 = 2193.709 mm, under the ceiling
  await addWindow(page).click();
  await expect(group(page, 1)).toHaveCount(0);
  await expect(useRoom(page)).toBeEnabled();
});

test('in Arabic the review heading and the findings are in Arabic', async () => {
  test.setTimeout(60_000);
  const launched = await launchApp({ userDataDir: h.dir, webgpu: true });
  h.app = launched.app;
  const page = launched.page;
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('ar');
  await expect(page.getByRole('combobox', { name: str('ar', 'language.label'), exact: true })).toBeVisible(FIRST);
  await importScan(page, SAMPLE, str('ar', 'start.importScan'));
  await expect(page.getByRole('heading', { name: str('ar', 'scan.title') })).toBeVisible(FIRST);
  await expect(page.getByRole('heading', { name: str('en', 'scan.title') })).toHaveCount(0);
  const items = page.getByRole('list', { name: str('ar', 'scan.findingsLabel') }).getByRole('listitem');
  await expect(items).toHaveCount(5, FIRST);
  const all = (await items.allInnerTexts()).join('\n');
  expect(all).toMatch(/[\u0600-\u06FF]/);
  // Each finding is the Arabic template for its code: every fixed piece of it is on screen, and no English one is.
  for (const code of ['gap-filled', 'window-sill-unknown', 'no-doors', 'axes-assumed']) {
    for (const piece of pieces(str('ar', `scan.findings.${code}`))) expect(all, `${code}: ${piece}`).toContain(piece);
    expect(all).not.toContain(pieces(str('en', `scan.findings.${code}`))[0]!);
  }
  await expect(page.getByRole('group', { name: str('ar', 'scan.window').replace('{{n}}', '1') })).toBeVisible();
  await expect(page.getByRole('button', { name: str('ar', 'scan.use'), exact: true })).toBeDisabled();
});
