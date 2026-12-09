/** Issue M2-11 (UI): import a RoomTrace scan, check what it did not know, decide the windows, use the room. */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Harness } from './editor-helpers';

const h = new Harness();
test.beforeEach(() => h.begin());
test.afterEach(() => h.end());

const FIRST = { timeout: 5000 };
const ROOT = resolve(import.meta.dirname, '../..');
const SAMPLE = join(ROOT, 'test/fixtures/scans/roomtrace-sample.json');
const ARABIC = 'العربية';

/** The corners and the window the Vitest suite expects from the sample (um); the app may differ by 2 um. */
const CORNERS = [
  { x: 0, y: 0 },
  { x: 4436121, y: 0 },
  { x: 4436121, y: 3163824 },
  { x: 3636733, y: 3025436 },
  { x: 2831120, y: 3025437 },
  { x: 2362624, y: 3075643 },
  { x: 0, y: 3291713 },
];

async function stubOpen(path: string): Promise<void> {
  await h.app!.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog;
  }, path);
}
async function importScan(page: Page, path: string = SAMPLE, label = 'Import a shop scan'): Promise<void> {
  await stubOpen(path);
  const button = page.getByRole('button', { name: label });
  await expect(button).toBeVisible(FIRST);
  await button.click();
}
async function review(page: Page, path: string = SAMPLE): Promise<void> {
  await importScan(page, path);
  await expect(page.getByRole('heading', { name: 'Check the scan' })).toBeVisible(FIRST);
}

const findings = (page: Page) => page.getByRole('list', { name: 'What the scan did not know' });
const sill = (page: Page) => page.getByRole('textbox', { name: 'Window sill height' });
const addWindow = (page: Page) => page.getByRole('button', { name: 'Add the window' });
const leaveOut = (page: Page) => page.getByRole('button', { name: 'Leave the window out' });
const useRoom = (page: Page) => page.getByRole('button', { name: 'Use this shop' });

type Tree = { [key: string]: string | Tree };
function arabic(key: string): string {
  const path = join(ROOT, 'app/renderer/i18n/ar.json');
  if (!existsSync(path)) throw new Error(`${path} is missing`);
  let node: string | Tree | undefined = JSON.parse(readFileSync(path, 'utf8')) as Tree;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  if (typeof node !== 'string') throw new Error(`no string for key ${key} in ar.json`);
  return node;
}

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
