/** Plan step 4, first increment: the owner's project opens in Pascal's window and saves from there. */
import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchApp } from './launch';

const FIXTURE = resolve(import.meta.dirname, '../fixtures/m1-document.json');
const EN = resolve(import.meta.dirname, '../../app/renderer/i18n/en.json');
const SLOW = 60_000; // SwiftShader draws WebGPU in software; the first load is slow.

// Worked out by hand from test/fixtures/m1-document.json: the outline has 5 corners (5 walls, no columns) and
// 11 placements f01..f11 (all four products are in the document, so all 11 become fixtures).
const WALLS = '5';
const FIXTURES = '11';
const IDS = Array.from({ length: 11 }, (_, i) => `item_f${String(i + 1).padStart(2, '0')}`);
// Legacy (x, y) um -> Pascal plan (x / 1e6, -y / 1e6): f01 is at (1.165, -4.05) m, f09 at (3.0, -4.6) m.
const F01 = [1.165, 0, -4.05];
const F09 = [3.0, 0, -4.6];
const PRODUCTS = ['test-counter-long', 'test-gondola-double', 'test-showcase', 'test-wall-shelf'];

type Node = { id: string; type: string; position?: number[]; metadata?: { retail?: unknown } };
type SavedScene = { format: string; version: number; scene: { nodes: Record<string, Node>; rootNodeIds: string[] } };

const openInPascalLabel = (): string => {
  const strings = JSON.parse(readFileSync(EN, 'utf8')) as { project?: { openInPascal?: unknown } };
  if (typeof strings.project?.openInPascal !== 'string') throw new Error('en.json has no project.openInPascal string');
  return strings.project.openInPascal;
};

let app: ElectronApplication | undefined;
let dir = '';
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'view3d-e2e-pascal-'));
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
const stubSave = (a: ElectronApplication, path: string): Promise<void> =>
  a.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: p })) as typeof dialog.showSaveDialog;
  }, path);

/** Opens the project file in the main window and presses "Open in Pascal"; returns the Pascal window. */
async function openInPascal(a: ElectronApplication, main: Page, path: string): Promise<Page> {
  await stubOpen(a, path);
  await main.getByRole('button', { name: 'Open a project' }).click();
  const button = main.getByRole('button', { name: openInPascalLabel(), exact: true });
  await expect(button).toBeVisible({ timeout: 10_000 });
  const opened = a.waitForEvent('window', { timeout: SLOW });
  await button.click();
  return opened;
}

test('the Arabic string for the button exists', () => {
  const ar = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../app/renderer/i18n/ar.json'), 'utf8')) as { project?: { openInPascal?: unknown } };
  expect(typeof ar.project?.openInPascal).toBe('string');
});

test('"Open in Pascal" opens the owner\'s project: walls, fixtures, findings', async () => {
  test.setTimeout(150_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const file = join(dir, 'shop.json');
  copyFileSync(FIXTURE, file);

  const pascal = await openInPascal(app, launched.page, file);
  const host = pascal.locator('[data-testid="pascal-host"]');
  await expect(host).toHaveAttribute('data-walls', WALLS, { timeout: SLOW });
  await expect(host).toHaveAttribute('data-fixtures', FIXTURES);
  await expect(host).toHaveAttribute('data-findings', /^\d+$/);
});

test('the Pascal window has only the narrow bridge', async () => {
  test.setTimeout(150_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const file = join(dir, 'shop.json');
  copyFileSync(FIXTURE, file);

  const pascal = await openInPascal(app, launched.page, file);
  await expect(pascal.locator('[data-testid="pascal-host"]')).toHaveAttribute('data-walls', WALLS, { timeout: SLOW });
  const shape = await pascal.evaluate(() => {
    const g = globalThis as unknown as { view3dPascal?: Record<string, unknown>; view3d?: unknown; require?: unknown; process?: unknown };
    return {
      keys: g.view3dPascal === undefined ? null : Object.keys(g.view3dPascal).sort(),
      types: g.view3dPascal === undefined ? null : Object.values(g.view3dPascal).map((v) => typeof v),
      view3d: typeof g.view3d,
      require: typeof g.require,
      process: typeof g.process,
    };
  });
  expect(shape.keys).toEqual(['loadCatalog', 'loadProject', 'saveQuotePdf', 'saveScene']);
  expect(shape.types).toEqual(['function', 'function', 'function', 'function']);
  expect(shape.view3d).toBe('undefined');
  expect(shape.require).toBe('undefined');
  expect(shape.process).toBe('undefined');

  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('view3d:'));
    return win === undefined ? null : (win.webContents as unknown as { getLastWebPreferences(): { contextIsolation?: boolean; nodeIntegration?: boolean; sandbox?: boolean } }).getLastWebPreferences();
  });
  expect(prefs).toMatchObject({ contextIsolation: true, nodeIntegration: false, sandbox: true });
});

test('without a project the start-screen button still opens the L-shaped test shop', async () => {
  test.setTimeout(150_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const opened = app.waitForEvent('window', { timeout: SLOW });
  await launched.page.getByRole('button', { name: 'Pascal editor (preview)', exact: true }).click();
  const pascal = await opened;
  const host = pascal.locator('[data-testid="pascal-host"]');
  await expect(host).toHaveAttribute('data-walls', '6', { timeout: SLOW });
  await expect(host).toHaveAttribute('data-fixtures', '0');
});

test('the save button writes the scene, and that file opens again as is', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const file = join(dir, 'shop.json');
  copyFileSync(FIXTURE, file);

  const pascal = await openInPascal(app, launched.page, file);
  await expect(pascal.locator('[data-testid="pascal-host"]')).toHaveAttribute('data-fixtures', FIXTURES, { timeout: SLOW });

  const target = join(dir, 'shop-scene.json');
  await stubSave(app, target);
  await pascal.locator('[data-testid="pascal-save"]').click();
  await expect.poll(() => existsSync(target), { timeout: 10_000 }).toBe(true);

  const saved = JSON.parse(readFileSync(target, 'utf8')) as SavedScene;
  expect(saved.format).toBe('view3d-scene');
  expect(saved.version).toBe(1);
  expect(saved.scene.rootNodeIds).toEqual(['site_v3d']);
  const nodes = saved.scene.nodes;
  const items = Object.values(nodes).filter((n) => n.type === 'item' && n.metadata?.retail !== undefined);
  expect(items.map((n) => n.id).sort()).toEqual(IDS);
  expect(Object.values(nodes).filter((n) => n.type === 'wall')).toHaveLength(Number(WALLS));
  expect(nodes['item_f01']!.position).toEqual(F01);
  expect(nodes['item_f09']!.position).toEqual(F09);
  const products = (nodes['site_v3d']!.metadata!.retail as { products: { productId: string }[] }).products;
  expect(products.map((p) => p.productId).sort()).toEqual(PRODUCTS);

  // Open the saved file in a fresh start of the app and in a fresh Pascal window: the scene comes back as it
  // was saved. (The project screen has no "Open a project"; the owner reopens a file from the start screen.)
  await app.close();
  const relaunched = await launchApp({ webgpu: true });
  app = relaunched.app;
  const again = await openInPascal(app, relaunched.page, target);
  const host = again.locator('[data-testid="pascal-host"]');
  await expect(host).toHaveAttribute('data-walls', WALLS, { timeout: SLOW });
  await expect(host).toHaveAttribute('data-fixtures', FIXTURES);

  const second = join(dir, 'shop-scene-2.json');
  await stubSave(app, second);
  await again.locator('[data-testid="pascal-save"]').click();
  await expect.poll(() => existsSync(second), { timeout: 10_000 }).toBe(true);
  const reopened = JSON.parse(readFileSync(second, 'utf8')) as SavedScene;
  const ids = Object.values(reopened.scene.nodes).filter((n) => n.type === 'item' && n.metadata?.retail !== undefined).map((n) => n.id).sort();
  expect(ids).toEqual(IDS);
  expect(reopened.scene.nodes['item_f01']!.position).toEqual(F01);
  expect(reopened.scene.nodes['item_f09']!.position).toEqual(F09);
});
