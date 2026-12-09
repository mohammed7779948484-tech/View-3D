/** Issue M2-9: the app in Arabic, right to left, and back to English. */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { lShapeWithColumn } from '../fixtures/rooms';
import { Harness } from './editor-helpers';

const h = new Harness();
test.beforeEach(() => h.begin());
test.afterEach(() => h.end());

const FIRST = { timeout: 5000 };
const ROOT = resolve(import.meta.dirname, '../..');
const I18N = join(ROOT, 'app/renderer/i18n');
const ARABIC = 'العربية';
const EASTERN_DIGITS = /[٠-٩]/;

type Tree = { [key: string]: string | Tree };
function loadTree(file: string): Tree {
  const path = join(I18N, file);
  if (!existsSync(path)) throw new Error(`${path} is missing: the Arabic strings have not been written yet`);
  return JSON.parse(readFileSync(path, 'utf8')) as Tree;
}
function lookup(tree: Tree, key: string): string {
  let node: string | Tree | undefined = tree;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  if (typeof node !== 'string') throw new Error(`no string for key ${key}`);
  return node;
}
function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (_m, name: string) => String(vars[name] ?? `{{${name}}}`));
}
/** The Arabic string for `key`, read from ar.json at test time. */
const ar = (key: string, vars: Record<string, string | number> = {}): string => fill(lookup(loadTree('ar.json'), key), vars);

const languageBox = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true });
async function toArabic(page: Page): Promise<void> {
  await expect(languageBox(page, 'Language')).toBeVisible(FIRST);
  await languageBox(page, 'Language').selectOption({ label: ARABIC });
  await expect(languageBox(page, 'اللغة')).toBeVisible(FIRST);
}
async function toEnglish(page: Page): Promise<void> {
  await languageBox(page, 'اللغة').selectOption({ label: 'English' });
  await expect(languageBox(page, 'Language')).toBeVisible(FIRST);
}
const html = (page: Page) => page.locator('html');

/** The plan's svg box, and where a world point (mm, y up) is on screen, whatever the language. */
async function planBox(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  return (await page.locator('svg:has(g[data-world])').boundingBox())!;
}
function world(page: Page, xMm: number, yMm: number): Promise<{ x: number; y: number }> {
  return page.evaluate(`(() => {
    const g = document.querySelector('svg g[data-world]');
    if (g === null) throw new Error('no <g data-world> in an svg');
    const p = new DOMPoint(${xMm}, ${yMm}).matrixTransform(g.getScreenCTM());
    return { x: p.x, y: p.y };
  })()`) as Promise<{ x: number; y: number }>;
}
const bodyText = (page: Page): Promise<string> => page.evaluate('document.body.innerText') as Promise<string>;
const lines = (text: string): string[] => text.split('\n').map((l) => l.trim()).filter((l) => l !== '');

async function typeL(page: Page, lang: 'en' | 'ar'): Promise<void> {
  const name = (key: string, en: string, n?: number) => (lang === 'ar' ? ar(key, n === undefined ? {} : { n }) : en);
  const lengths = ['900', '400', '300', '300', '600', '700'];
  const angles = ['90', '90', '270', '90', '90', '90'];
  await page.getByRole('button', { name: name('start.typeWalls', 'Type the walls'), exact: true }).click();
  await expect(page.getByRole('textbox', { name: name('room.ceiling', 'Ceiling height'), exact: true })).toBeVisible(FIRST);
  await page.getByRole('textbox', { name: name('room.ceiling', 'Ceiling height'), exact: true }).fill('300');
  for (let i = 4; i < lengths.length; i++) await page.getByRole('button', { name: name('walls.add', 'Add a wall'), exact: true }).click();
  for (let i = 0; i < lengths.length; i++) {
    await page.getByRole('textbox', { name: name('walls.length', `Wall ${i + 1} length`, i + 1), exact: true }).fill(lengths[i]!);
    await page.getByRole('textbox', { name: name('walls.angle', `Wall ${i + 1} end angle`, i + 1), exact: true }).fill(angles[i]!);
  }
}

test('the language box switches the page between English left to right and Arabic right to left', async () => {
  const page = await h.launch();
  await expect(languageBox(page, 'Language')).toBeVisible(FIRST);
  await expect(languageBox(page, 'Language').locator('option')).toHaveText(['English', ARABIC]);
  await expect(html(page)).toHaveAttribute('lang', 'en');
  await expect(html(page)).toHaveAttribute('dir', 'ltr');

  await languageBox(page, 'Language').selectOption({ label: ARABIC });
  await expect(html(page)).toHaveAttribute('lang', 'ar');
  await expect(html(page)).toHaveAttribute('dir', 'rtl');
  await expect(languageBox(page, 'اللغة')).toBeVisible();
  for (const key of ['start.newShop', 'start.open', 'start.importScan', 'start.catalog']) {
    await expect(page.getByRole('button', { name: ar(key), exact: true })).toBeVisible();
  }

  await languageBox(page, 'اللغة').selectOption({ label: 'English' });
  await expect(html(page)).toHaveAttribute('lang', 'en');
  await expect(html(page)).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('button', { name: 'New shop', exact: true })).toBeVisible();
});

function flattenValues(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    const path = prefix === '' ? k : `${prefix}.${k}`;
    if (typeof v === 'string') out.set(path, v);
    else for (const [p, leaf] of flattenValues(v, path)) out.set(p, leaf);
  }
  return out;
}

for (const lang of ['en', 'ar'] as const) {
  test(`screenshots for the owner in ${lang === 'ar' ? 'Arabic' : 'English'}`, async () => {
    const dir = join(ROOT, 'test-results', 'screens');
    mkdirSync(dir, { recursive: true });
    const page = await h.launch();
    await expect(languageBox(page, 'Language')).toBeVisible(FIRST);
    const shot = async (name: string) => {
      const path = join(dir, `${lang}-${name}.png`);
      // Right after launch the window may not have drawn a frame yet, and Chromium then cannot capture
      // one (CI, Ubuntu: "Unable to capture screenshot" on the English start screen). Wait for two frames.
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      await page.screenshot({ path });
      expect(existsSync(path) && statSync(path).size > 0, `${path} was not written`).toBe(true);
    };
    if (lang === 'ar') await toArabic(page);
    await shot('start');
  });
}
