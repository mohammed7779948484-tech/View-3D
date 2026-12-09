/**
 * The owner's 3D speed proof on Pascal's viewer: the start screen's Diagnostics page opens Pascal's window with a
 * fixed test shop (60 fixtures); that window measures about 5 s and shows the result. Software WebGPU (SwiftShader)
 * stands in for the GPU here, so only the shape of the result is asserted, never a speed.
 */
import { expect, test } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchApp } from './launch';

const I18N = resolve(import.meta.dirname, '../../app/renderer/i18n');
const SLOW = 90_000; // SwiftShader draws WebGPU in software; loading 60 fixtures is slow.

type Tree = { [key: string]: string | Tree };
function str(lang: 'en' | 'ar', key: string): string {
  let node: string | Tree | undefined = JSON.parse(readFileSync(join(I18N, `${lang}.json`), 'utf8')) as Tree;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  if (typeof node !== 'string') throw new Error(`${lang}.json has no ${key}`);
  return node;
}

let app: ElectronApplication | undefined;
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
});

test('Diagnostics "Test 3D speed" opens Pascal with the 60-fixture test shop and shows the measured speed', async () => {
  test.setTimeout(300_000);
  const launched = await launchApp({ webgpu: true });
  app = launched.app;
  await launched.page.getByRole('button', { name: str('en', 'start.diagnostics'), exact: true }).click();
  const run = launched.page.getByRole('button', { name: str('en', 'diagnostics.run'), exact: true });
  await expect(run).toBeVisible({ timeout: 10_000 });
  const opened = app.waitForEvent('window', { timeout: SLOW });
  await run.click();
  const pascal = await opened;

  await expect(pascal.locator('[data-testid="pascal-host"]')).toHaveAttribute('data-fixtures', '60', { timeout: SLOW });

  const results = pascal.locator('[data-testid="speed-results"]');
  await expect(results).toBeVisible({ timeout: SLOW });
  const median = Number(await results.getAttribute('data-median-ms'));
  const p95 = Number(await results.getAttribute('data-p95-ms'));
  const frames = Number(await results.getAttribute('data-frames'));
  const gpu = (await results.getAttribute('data-gpu')) ?? '';
  expect(median).toBeGreaterThan(0);
  expect(Number.isFinite(median)).toBe(true);
  expect(p95).toBeGreaterThan(0);
  expect(Number.isFinite(p95)).toBe(true);
  expect(p95).toBeGreaterThanOrEqual(median); // the slowest 5 % are never faster than the typical frame
  expect(Number.isInteger(frames)).toBe(true);
  expect(frames).toBeGreaterThan(10);
  expect(gpu.trim()).not.toBe('');

  const text = (await results.innerText()).toLowerCase();
  expect(text).toContain(str('en', 'diagnostics.median').toLowerCase());
  expect(text).toContain(str('en', 'diagnostics.p95').toLowerCase());
  expect(text).toContain(gpu.toLowerCase());
});
