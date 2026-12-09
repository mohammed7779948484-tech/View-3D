/** Issue M2-9: every string has an Arabic twin, and every key the code uses exists. */
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../../../..');
const RENDERER = join(ROOT, 'app/renderer');
const I18N = join(RENDERER, 'i18n');

type Tree = { [key: string]: string | Tree };

function load(file: string): Tree {
  const path = join(I18N, file);
  if (!existsSync(path)) throw new Error(`${path} does not exist yet`);
  return JSON.parse(readFileSync(path, 'utf8')) as Tree;
}

function flatten(tree: Tree, prefix = ''): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const [k, v] of Object.entries(tree)) {
    const path = prefix === '' ? k : `${prefix}.${k}`;
    if (typeof v === 'object' && v !== null) for (const [p, leaf] of flatten(v, path)) out.set(p, leaf);
    else out.set(path, v);
  }
  return out;
}

const placeholders = (s: string): string[] => [...new Set([...s.matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)].map((m) => m[1]!))].sort();

const en = flatten(load('en.json'));

describe('en.json and ar.json', () => {
  it('have exactly the same keys', () => {
    const ar = flatten(load('ar.json'));
    expect([...ar.keys()].sort()).toEqual([...en.keys()].sort());
  });

  it('have no empty value and no value that is not text', () => {
    for (const file of ['en.json', 'ar.json']) {
      for (const [key, value] of flatten(load(file))) {
        expect(typeof value, `${file} ${key}`).toBe('string');
        expect((value as string).trim().length, `${file} ${key} is empty`).toBeGreaterThan(0);
      }
    }
  });

  it('use the same {{placeholders}} for every key', () => {
    const ar = flatten(load('ar.json'));
    for (const [key, value] of en) {
      const twin = ar.get(key);
      expect(typeof twin, `ar.json is missing ${key}`).toBe('string');
      expect(placeholders(twin as string), `placeholders of ${key}`).toEqual(placeholders(value as string));
    }
  });

  it('write digits 0-9 in Arabic too, never Eastern Arabic digits (owner ruling)', () => {
    for (const [key, value] of flatten(load('ar.json'))) {
      expect(/[٠-٩]/.test(value as string), `ar.json ${key} has an Eastern Arabic digit`).toBe(false);
    }
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

describe('every key the renderer uses exists in en.json', () => {
  it('finds the t() calls with a literal key and resolves each one', () => {
    const used = new Map<string, string>(); // key -> first file
    for (const file of sourceFiles(RENDERER)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\bt\(\s*(['"`])([^'"`]+)\1/g)) {
        const key = m[2]!;
        if (key.includes('${')) continue;
        if (!used.has(key)) used.set(key, file);
      }
    }
    expect(used.size, 'the scan found no t() call at all').toBeGreaterThan(20);
    for (const [key, file] of used) {
      expect(typeof en.get(key), `${key} (used in ${file}) is not a string in en.json`).toBe('string');
    }
  });

  it('has the start-screen button that opens a new shop in Pascal, in both languages (plan step 4)', () => {
    expect(typeof en.get('start.newShop')).toBe('string');
    expect(typeof flatten(load('ar.json')).get('start.newShop')).toBe('string');
  });

  it('has the retail panel strings of the Pascal window, in both languages (plan step 4)', () => {
    const ar = flatten(load('ar.json'));
    const findingTypes = [
      'retail_unknown_product', 'retail_size_edited', 'retail_overlap', 'retail_outside_room', 'retail_column', 'retail_blocked_door',
      'retail_decompression', 'retail_window_blocked', 'retail_not_on_wall', 'retail_access_blocked',
      'retail_aisle_narrow', 'retail_unreachable', 'retail_main_aisle',
    ];
    const keys = ['retail.findings.none', 'retail.place', 'retail.propose', 'retail.applyOption', ...findingTypes.map((t) => `retail.findings.${t}`)];
    for (const key of keys) {
      expect(typeof en.get(key), `en.json has no ${key}`).toBe('string');
      expect(typeof ar.get(key), `ar.json has no ${key}`).toBe('string');
    }
    expect(placeholders(en.get('retail.applyOption') as string)).toEqual(['n']);
    expect(placeholders((ar.get('retail.applyOption') as string | undefined) ?? '')).toEqual(['n']);
  });

  it('has the open-walls finding text, in both languages, with the gap and the walls (principle 1)', () => {
    const ar = flatten(load('ar.json'));
    const key = 'retail.findings.retail_walls_open';
    expect(typeof en.get(key), `en.json has no ${key}`).toBe('string');
    expect(typeof ar.get(key), `ar.json has no ${key}`).toBe('string');
    expect(placeholders((en.get(key) as string | undefined) ?? ''), `en ${key}`).toEqual(['gap', 'walls']);
    expect(placeholders((ar.get(key) as string | undefined) ?? ''), `ar ${key}`).toEqual(['gap', 'walls']);
  });

  it('has the entrance and option-detail strings of the Pascal window, in both languages (plan step 4)', () => {
    const ar = flatten(load('ar.json'));
    const wanted: Record<string, string[]> = {
      'retail.entrance': [],
      'retail.noDoors': [],
      'retail.score': ['score'],
      'retail.unplaced': ['name', 'quantity'],
    };
    for (const [key, names] of Object.entries(wanted)) {
      expect(typeof en.get(key), `en.json has no ${key}`).toBe('string');
      expect(typeof ar.get(key), `ar.json has no ${key}`).toBe('string');
      expect(placeholders((en.get(key) as string | undefined) ?? ''), `en ${key}`).toEqual(names);
      expect(placeholders((ar.get(key) as string | undefined) ?? ''), `ar ${key}`).toEqual(names);
    }
  });

  it('has the quote strings of the Pascal window, in both languages (plan step 5)', () => {
    const ar = flatten(load('ar.json'));
    const wanted: Record<string, string[]> = {
      'retail.quote.title': [],
      'retail.quote.priceUnknown': [],
      'retail.quote.unverified': [],
      'retail.quote.notFinal': [],
      'retail.quote.unpriced': ['count'],
      'retail.quote.total': [],
      'retail.quote.savePdf': [],
    };
    for (const [key, names] of Object.entries(wanted)) {
      expect(typeof en.get(key), `en.json has no ${key}`).toBe('string');
      expect(typeof ar.get(key), `ar.json has no ${key}`).toBe('string');
      expect(placeholders((en.get(key) as string | undefined) ?? ''), `en ${key}`).toEqual(names);
      expect(placeholders((ar.get(key) as string | undefined) ?? ''), `ar ${key}`).toEqual(names);
    }
  });

  it('has the keys the code builds from error codes', () => {
    const room = readFileSync(join(ROOT, 'src/rules/room.ts'), 'utf8');
    const union = /export type RoomProblemCode =([^;]*);/.exec(room)?.[1] ?? '';
    const own = [...union.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]!);
    expect(own).toEqual(expect.arrayContaining(['opening-wall-missing', 'opening-off-wall', 'openings-overlap', 'opening-above-ceiling', 'column-outside-room', 'no-entrance']));
    const roomCodes = [
      'too-few-vertices', 'non-integer-coordinate', 'coordinate-out-of-range', 'zero-length-edge', 'self-intersection', 'clockwise',
      'opening-wall-missing', 'opening-off-wall', 'openings-overlap', 'opening-above-ceiling', 'column-outside-room', 'no-entrance',
    ];
    const wanted = [
      ...roomCodes.map((c) => `problems.${c}`),
      ...['empty', 'not-a-number', 'unknown-unit', 'not-positive', 'too-large', 'use-a-point', 'out-of-range'].map((c) => `input.${c}`),
      ...['too-few-walls', 'wall-length-not-positive', 'not-an-integer', 'corner-angle-out-of-range'].map((c) => `capture.${c}`),
      ...['wall-very-short', 'wall-very-long', 'corner-very-sharp'].map((c) => `warnings.${c}`),
    ];
    for (const key of wanted) expect(typeof en.get(key), `en.json has no ${key}`).toBe('string');
  });

  it('has a violations key for every rule, and for every variant of a rule that has them (M3-3)', () => {
    const rules = [
      'invalid-room', 'unknown-product', 'overlap', 'outside-room', 'column', 'blocked-door',
      'window-blocked', 'wall-unit-not-on-wall', 'access-blocked', 'aisle-too-narrow', 'unreachable', 'main-aisle',
    ];
    const access = ['customer', 'staff'].flatMap((who) =>
      ['front', 'back'].flatMap((side) => ['wall', 'column', 'fixture'].map((what) => `${who}-${side}-${what}`)),
    );
    const wanted = [
      ...rules.map((r) => `violations.${r}.default`),
      ...['door-swing', 'door-approach', 'entrance-clear', 'decompression'].map((d) => `violations.blocked-door.${d}`),
      ...access.map((d) => `violations.access-blocked.${d}`),
      ...['customer', 'staff'].map((d) => `violations.unreachable.${d}`),
    ];
    expect(access).toHaveLength(12);
    for (const key of wanted) expect(typeof en.get(key), `en.json has no ${key}`).toBe('string');
  });

  it('has an unplaced.reasons key for every reason code of the layout engine (M3-6)', () => {
    const types = readFileSync(join(ROOT, 'src/layout/types.ts'), 'utf8');
    const union = /export type ReasonCode =([^;]*);/.exec(types)?.[1] ?? '';
    const codes = [...union.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]!);
    expect(codes).toHaveLength(16);
    for (const code of codes) expect(typeof en.get(`unplaced.reasons.${code}`), `en.json has no unplaced.reasons.${code}`).toBe('string');
  });
});
