import { _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Containers run as root, and Chromium refuses to start as root without --no-sandbox.
const rootArgs = process.getuid?.() === 0 ? ['--no-sandbox'] : [];
// Tests only: CI and containers have no GPU, and without this switch Electron has no WebGL at all.
// It makes Chromium fall back to SwiftShader (software WebGL2). The shipped app never sets it.
const softwareArgs = ['--enable-unsafe-swiftshader'];
// Tests only: CI has no GPU either for WebGPU. These two switches give Chromium a SwiftShader WebGPU adapter even with no GPU
// (requestAdapter() returns vendor google, architecture swiftshader). The shipped app never sets them: without a real
// WebGPU adapter it shows a message and the 2D editor stays usable.
// --ignore-gpu-blocklist: the Windows CI runner's only GPU is "Microsoft Basic Render Driver", which Chromium blocklists;
// it then runs its GPU part in-process with no graphics backend, and no SwiftShader WebGPU adapter appears (CI log of
// 2026-11-13; reproduced on the owner's laptop with --disable-gpu --in-process-gpu).
const webgpuArgs = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'];
const REPO_ROOT = resolve(import.meta.dirname, '../..');

/**
 * Starts the app. With VIEW3D_EXE set (installed or packaged executable) it runs that;
 * otherwise it runs the build output through package.json `main` (out/main/index.js).
 */
export async function launchApp(options: { userDataDir?: string; webgl?: boolean; webgpu?: boolean } = {}): Promise<{ app: ElectronApplication; page: Page }> {
  const exe = process.env['VIEW3D_EXE'];
  // --user-data-dir keeps Electron's userData (and so catalog.json) in a folder the test owns.
  const extra = options.userDataDir === undefined ? [] : [`--user-data-dir=${options.userDataDir}`];
  // webgl false is the no-WebGL case. Leaving the SwiftShader switch out is not enough: a visible Electron 45
  // window still falls back to software WebGL. Only --disable-gpu with --disable-software-rasterizer removes it
  // (getContext('webgl2') returns null), on Linux and Windows alike.
  const glArgs = options.webgl === false ? ['--disable-gpu', '--disable-software-rasterizer'] : softwareArgs;
  const gpuArgs = options.webgpu === true ? webgpuArgs : [];
  const args = [...glArgs, ...gpuArgs, ...rootArgs, ...extra];
  const app = await electron.launch(exe ? { executablePath: exe, args } : { args: [REPO_ROOT, ...args] });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}

/**
 * The start screen hands every room to Pascal (owner, 2026-12-09): "Open a project" with `path` opens Pascal's
 * window directly. Returns that window. `openLabel` is the start screen's open button in the page's language.
 */
export async function openFileInPascal(app: ElectronApplication, main: Page, path: string, openLabel = 'Open a project'): Promise<Page> {
  await app.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog;
  }, path);
  const opened = app.waitForEvent('window', { timeout: 60_000 });
  await main.getByRole('button', { name: openLabel, exact: true }).click();
  return opened;
}

/**
 * The L-shaped test shop of the Windows trial (app/renderer/pascal/l-shop.json: six walls, one zone, no door, no
 * product), written as a saved scene file into `dir` and opened in Pascal through the start screen.
 */
export function openLShopInPascal(app: ElectronApplication, main: Page, dir: string): Promise<Page> {
  const scene = JSON.parse(readFileSync(resolve(REPO_ROOT, 'app/renderer/pascal/l-shop.json'), 'utf8')) as unknown;
  const file = join(dir, 'l-shop.view3d.json');
  writeFileSync(file, `${JSON.stringify({ format: 'view3d-scene', version: 1, scene }, null, 2)}\n`);
  return openFileInPascal(app, main, file);
}
