/** Issue M2-10: open, save, save as, save a copy, undo and redo, and the unsaved-changes prompt. */
import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchApp } from './launch';

const FIXTURE = resolve(import.meta.dirname, '../fixtures/m1-document.json');
const FIXTURE_BYTES = readFileSync(FIXTURE);

let app: ElectronApplication | undefined;
let dir = '';
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'view3d-e2e-'));
});
test.afterEach(async () => {
  // Quitting skips the unsaved-changes prompt, so teardown never hangs; the app may already be gone.
  await app?.close().catch(() => undefined);
  app = undefined;
  rmSync(dir, { recursive: true, force: true });
});

/** A copy of the fixture in this test's own folder. */
function projectCopy(name = 'shop.json'): string {
  const path = join(dir, name);
  copyFileSync(FIXTURE, path);
  return path;
}
const readJson = (path: string): { id: string; name: string } => JSON.parse(readFileSync(path, 'utf8')) as { id: string; name: string };

type Counters = { __open?: number; __save?: number };
const stubOpen = (a: ElectronApplication, path: string | null): Promise<void> =>
  a.evaluate(({ dialog }, p) => {
    const g = globalThis as unknown as Counters;
    g.__open = 0;
    dialog.showOpenDialog = (async () => {
      g.__open = (g.__open ?? 0) + 1;
      return p === null ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [p] };
    }) as typeof dialog.showOpenDialog;
  }, path);
const stubSave = (a: ElectronApplication, path: string | null): Promise<void> =>
  a.evaluate(({ dialog }, p) => {
    const g = globalThis as unknown as Counters;
    g.__save = 0;
    dialog.showSaveDialog = (async () => {
      g.__save = (g.__save ?? 0) + 1;
      return p === null ? { canceled: true } : { canceled: false, filePath: p };
    }) as typeof dialog.showSaveDialog;
  }, path);
const calls = (a: ElectronApplication, which: '__open' | '__save'): Promise<number> =>
  a.evaluate((_electron, key) => (globalThis as unknown as Counters)[key] ?? 0, which);

async function start(): Promise<{ app: ElectronApplication; page: Page }> {
  const launched = await launchApp();
  app = launched.app;
  return launched;
}
async function openProject(page: Page, a: ElectronApplication, path: string): Promise<void> {
  await stubOpen(a, path);
  await page.getByRole('button', { name: 'Open a project' }).click();
  await expect(page.getByRole('textbox', { name: 'Project name' })).toBeVisible();
}
async function rename(page: Page, name: string): Promise<void> {
  const box = page.getByRole('textbox', { name: 'Project name' });
  await box.fill(name);
  await box.press('Enter');
}
const title = (page: Page) => expect.poll(() => page.title());
const closeFirstWindow = (a: ElectronApplication): Promise<void> =>
  a.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]!.close();
  });

test('the bridge is narrow and the page has no Node', async () => {
  const { page } = await start();
  const shape = await page.evaluate(() => {
    const bridge = (globalThis as unknown as { view3d?: Record<string, unknown> }).view3d;
    return {
      keys: bridge === undefined ? null : Object.keys(bridge).sort(),
      types: bridge === undefined ? null : Object.values(bridge).map((v) => typeof v),
      require: typeof (globalThis as { require?: unknown }).require,
    };
  });
  expect(shape.keys).toEqual(['closeWindow', 'loadCatalog', 'onCloseRequested', 'openPascal', 'openProject', 'openScan', 'saveCatalog', 'saveProject']);
  expect(shape.types).toEqual(Array<string>(8).fill('function'));
  expect(shape.require).toBe('undefined');
});

test('a cancelled open leaves the start screen', async () => {
  const { page, app: a } = await start();
  await stubOpen(a, null);
  await page.getByRole('button', { name: 'Open a project' }).click();
  await expect.poll(() => calls(a, '__open')).toBe(1);
  await expect(page.getByRole('button', { name: 'Open a project' })).toBeVisible();
  expect(await page.title()).toBe('View-3D');
});
