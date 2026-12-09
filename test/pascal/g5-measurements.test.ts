/**
 * Gate G5 of docs/plans/pascal-first-plan.md: typed measurements. Pascal reads lengths with
 * `@pascal-app/lingo` through `measurement(kind, unit)` (@pascal-app/core/agent-tools: a bare number is
 * in the field's unit, text in any unit is converted). Compared with the hand-worked table of
 * test/core/length-input.test.ts (our parser, src/core/length-input.ts).
 */
import { describe, expect, it } from 'vitest';
import { measurement } from '@pascal-app/core/agent-tools';
import { parseLength } from '../../src/core/index';

const mm = measurement('length', 'mm');
const read = (text: string): number | 'refused' => {
  const r = mm.safeParse(text);
  return r.success ? (r.data as number) : 'refused';
};

describe('G5: lengths Pascal reads as ours does (value in mm, to 1 µm)', () => {
  // [text, expected micrometres] from test/core/length-input.test.ts (bare numbers in mm here).
  it.each([
    ['1200', 1_200_000],
    ['120 cm', 1_200_000],
    ['1.2 m', 1_200_000],
    ['.5 m', 500_000],
    ['72 in', 1_828_800],
    ['72"', 1_828_800],
    ["6'", 1_828_800],
    ['6 ft', 1_828_800],
    ['5\' 3 1/2"', 1_612_900],
    ['5ft 3-1/2in', 1_612_900],
    ['5 ft 3.5 in', 1_612_900],
    ['5\'3"', 1_600_200],
    ['3/8"', 9_525],
    ['3-1/2"', 88_900],
    ['1/16 in', 1_588],
    ['  450  ', 450_000],
  ])('%s -> %i µm', (text, um) => {
    const value = read(text);
    expect(value).not.toBe('refused');
    expect(Math.round((value as number) * 1000)).toBe(um);
    const ours = parseLength(text, 'mm');
    expect(ours.ok && ours.um).toBe(um);
  });
});

describe('G5: where Pascal differs (so our parser is retained)', () => {
  it('Arabic-Indic digits are not read: ٣٠٠٠ and 1٫5 m are refused (ours: 3000 mm and 1500 mm)', () => {
    expect(read('٣٠٠٠')).toBe('refused');
    expect(read('1٫5 m')).toBe('refused');
    expect(parseLength('٣٠٠٠', 'mm')).toMatchObject({ ok: true, um: 3_000_000 });
  });

  it('a decimal comma: 1,200 is refused as ambiguous, but 1,5 is read as 1.5 mm (ours refuses both: use-a-point)', () => {
    expect(read('1,200')).toBe('refused');
    expect(read('1,5')).toBe(1.5);
    expect(parseLength('1,5', 'mm')).toMatchObject({ ok: false, code: 'use-a-point' });
    expect(parseLength('1,200', 'mm')).toMatchObject({ ok: false, code: 'use-a-point' });
  });

  it('1.2M is read as a concentration and refused (ours: 1.2 m)', () => {
    expect(read('1.2M')).toBe('refused');
    expect(parseLength('1.2M', 'cm')).toMatchObject({ ok: true, um: 1_200_000 });
  });
});
