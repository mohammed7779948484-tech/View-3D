/** Pascal's exports (floor-plan PDF, GLB) are saved through a native save dialog in the main process, offline. */
import { expect, test } from '@playwright/test';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchApp, openFileInPascal } from './launch';

const FIXTURE = resolve(import.meta.dirname, '../fixtures/m1-document.json');
const SLOW = 60_000; // SwiftShader draws WebGPU in software; the first load is slow.
const M1_WALLS = '5'; // test/fixtures/m1-document.json: the m1 room has 5 walls.

let app: ElectronApplication | undefined;
let dir = ''; // the project copy lives in dir/project; saved exports go to dir/out
let out = '';
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'view3d-e2e-exports-'));
  out = join(dir, 'out');
  mkdirSync(out);
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  rmSync(dir, { recursive: true, force: true });
});

const host = (p: Page): Locator => p.locator('[data-testid="pascal-host"]');

async function openProjectInPascal(a: ElectronApplication, main: Page): Promise<Page> {
  const file = join(dir, 'shop.json');
  copyFileSync(FIXTURE, file);
  const pascal = await openFileInPascal(a, main, file);
  await expect(host(pascal)).toHaveAttribute('data-walls', M1_WALLS, { timeout: SLOW });
  return pascal;
}

/** Pascal's Settings panel (icon rail button "Settings"), where the Export section lives. */
async function openSettings(p: Page): Promise<void> {
  const full = p.getByRole('button', { name: 'Full floor plan', exact: true });
  if (!(await full.isVisible())) await p.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(full).toBeVisible({ timeout: SLOW });
}

/** Stubs the native save dialog in the main process: records the options of every call, answers `answer`. */
async function stubSaveDialog(a: ElectronApplication, answer: string): Promise<void> {
  await a.evaluate(({ dialog }, path) => {
    const calls: { defaultPath: string }[] = [];
    (globalThis as { __saveCalls?: typeof calls }).__saveCalls = calls;
    (dialog as unknown as { showSaveDialogSync: unknown }).showSaveDialogSync = (...args: unknown[]) => {
      const options = args[args.length - 1] as { defaultPath?: string };
      calls.push({ defaultPath: options.defaultPath ?? '' });
      return path;
    };
  }, answer);
}
const saveCalls = (a: ElectronApplication): Promise<{ defaultPath: string }[]> =>
  a.evaluate(() => (globalThis as { __saveCalls?: { defaultPath: string }[] }).__saveCalls ?? []);

async function waitForFile(path: string): Promise<Buffer> {
  await expect.poll(() => existsSync(path) && statSync(path).size > 0, { timeout: 60_000 }).toBe(true);
  return readFileSync(path);
}

test('Full floor plan is saved as a PDF through the save dialog', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const pascal = await openProjectInPascal(app, launched.page);
  const target = join(out, 'floor-plan.pdf');
  await stubSaveDialog(app, target);
  await openSettings(pascal);
  await pascal.getByRole('button', { name: 'Full floor plan', exact: true }).click();
  await expect(pascal.getByRole('status').filter({ hasText: 'Preparing floor-plan PDF' })).toBeVisible({ timeout: SLOW });

  const bytes = await waitForFile(target);
  const calls = await saveCalls(app);
  expect(calls).toHaveLength(1);
  expect(calls[0]!.defaultPath).toMatch(/\.pdf$/i);
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('%PDF');
  expect(bytes.length).toBeGreaterThan(1024);
});

test('cancelling the save dialog writes nothing and Pascal keeps working', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const pascal = await openProjectInPascal(app, launched.page);
  await stubSaveDialog(app, '');
  await openSettings(pascal);
  await pascal.getByRole('button', { name: 'Full floor plan', exact: true }).click();
  await expect(pascal.getByRole('status').filter({ hasText: 'Preparing floor-plan PDF' })).toBeVisible({ timeout: SLOW });

  // The dialog was asked (so the download reached the main process), and answered with a cancel.
  await expect.poll(async () => (await saveCalls(app!)).length, { timeout: 60_000 }).toBe(1);
  await expect(pascal.getByRole('status').filter({ hasText: 'Preparing floor-plan PDF' })).toHaveCount(0, { timeout: SLOW });
  expect(readdirSync(out)).toEqual([]);
  expect(readdirSync(dir).sort()).toEqual(['out', 'shop.json']);
  await expect(host(pascal)).toHaveAttribute('data-walls', M1_WALLS);
});

test('Export GLB is saved as a binary glTF', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const pascal = await openProjectInPascal(app, launched.page);
  const target = join(out, 'scene.glb');
  await stubSaveDialog(app, target);
  await openSettings(pascal);
  await pascal.getByRole('button', { name: 'Export GLB', exact: true }).click();

  const bytes = await waitForFile(target);
  expect((await saveCalls(app)).length).toBe(1);
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('glTF');
});

test('no request leaves the computer while the floor-plan PDF is made', async () => {
  test.setTimeout(240_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  const pascal = await openProjectInPascal(app, launched.page);
  const target = join(out, 'offline.pdf');
  await stubSaveDialog(app, target);
  await openSettings(pascal);

  await app.evaluate(({ session }) => {
    const seen: { url: string; error?: string }[] = [];
    (globalThis as { __requests?: typeof seen }).__requests = seen;
    const filter = { urls: ['<all_urls>'] };
    session.defaultSession.webRequest.onCompleted(filter, (d) => void seen.push({ url: d.url }));
    session.defaultSession.webRequest.onErrorOccurred(filter, (d) => void seen.push({ url: d.url, error: d.error }));
  });
  await pascal.getByRole('button', { name: 'Full floor plan', exact: true }).click();
  await waitForFile(target); // the PDF is really made: otherwise "no request" would prove nothing

  const requests = await app.evaluate(() => (globalThis as { __requests?: { url: string }[] }).__requests ?? []);
  const outside = requests.map((r) => r.url).filter((u) => !/^(view3d|file|data|blob|devtools):/i.test(u));
  expect(outside).toEqual([]);
});


