/**
 * Principle 1 (the measurement is the truth): the walls of a level must close. `retailFindings` reports
 * 'retail_walls_open' when two wall ends that should meet are further apart than the closure tolerance
 * (10 mm, `wallClosureToleranceUm`). Every expected value is worked out by hand in the comment beside it.
 *
 * Resolution: float metres, reported in whole millimetres. Approximation: none. Tolerance: a gap of up to 10 mm
 * is a closed corner (the corner as drawn by hand); anything larger is a finding.
 */
import { describe, expect, it } from 'vitest';
import { WallNode } from '@pascal-app/core';
import shop from '../../app/renderer/pascal/l-shop.json';
import { configSources, defaultConfig } from '../../src/rules/index';
import { retailFindings } from '../../src/retail/index';
import type { RetailFinding } from '../../src/retail/index';

type Nodes = Record<string, any>;
type Pt = [number, number];
type Open = RetailFinding & { values?: { gapMm?: number } };

const wall = (id: string, parentId: string, start: Pt, end: Pt) => WallNode.parse({ id, parentId, start, end });

/** One level node and its walls, a chain start -> end of consecutive points (not closed unless the caller repeats the first point). */
function levelWith(nodes: Nodes, levelId: string, prefix: string, points: Pt[]): void {
  const ids: string[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const id = `${prefix}${i + 1}`;
    nodes[id] = wall(id, levelId, points[i]!, points[i + 1]!);
    ids.push(id);
  }
  nodes[levelId] = { object: 'node', id: levelId, type: 'level', parentId: null, visible: true, metadata: {}, children: ids, level: nodes[levelId]?.level ?? 0, baseElevation: 0, height: 2.5 };
}

const opens = (nodes: Nodes): Open[] => (retailFindings(nodes as never, []) as Open[]).filter((f) => (f.type as string) === 'retail_walls_open');

/** A 4 m x 3 m rectangle from (0,0), 4 walls; `endY` is where the 4th wall stops on the first wall's start (0, 0). */
function rectangle(endY = 0): Nodes {
  const nodes: Nodes = {};
  levelWith(nodes, 'level_r', 'wall_r', [[0, 0], [4, 0], [4, 3], [0, 3], [0, endY]]);
  return nodes;
}

describe('the closure tolerance', () => {
  it('is 10 000 um (10 mm) in the default planning config, with a source line', () => {
    const config = defaultConfig as unknown as Record<string, unknown>;
    const sources = configSources as unknown as Record<string, unknown>;
    expect(config['wallClosureToleranceUm']).toBe(10_000);
    expect(typeof sources['wallClosureToleranceUm']).toBe('string');
    expect((sources['wallClosureToleranceUm'] as string).length).toBeGreaterThan(10);
  });
});

describe('retail_walls_open', () => {
  it('a closed 4 x 3 m rectangle (4 walls, ends meeting exactly) has no such finding', () => {
    expect(opens(rectangle())).toEqual([]);
  });

  it('the last wall ending 15 mm short of the first wall start: one finding, gap 15 mm, the two walls at the gap', () => {
    // wall_r4 runs (0,3) -> (0,0.015); wall_r1 starts at (0,0): the ends are 0.015 m = 15 mm apart > 10 mm.
    const found = opens(rectangle(0.015));
    expect(found).toHaveLength(1);
    expect(found[0]!.nodeIds).toEqual(['wall_r1', 'wall_r4']); // sorted
    expect(found[0]!.values).toEqual({ gapMm: 15 });
    expect(found[0]!.severity).toBe('warning');
    expect(typeof found[0]!.message).toBe('string');
  });

  it('a gap of 11 mm is a finding of 11 mm; a gap of 8 mm is within the tolerance', () => {
    const eleven = opens(rectangle(0.011));
    expect(eleven).toHaveLength(1);
    expect(eleven[0]!.values).toEqual({ gapMm: 11 });
    expect(opens(rectangle(0.008))).toEqual([]); // 8 mm <= 10 mm
  });

  it('a gap along x is measured the same way (the gap is a distance, not a y difference)', () => {
    // 3-4-5: wall_r4 ends 9 mm in x and 12 mm in y from the start of wall_r1: the gap is 15 mm.
    const nodes: Nodes = {};
    levelWith(nodes, 'level_r', 'wall_r', [[0, 0], [4, 0], [4, 3], [0, 3], [0.009, 0.012]]);
    const found = opens(nodes);
    expect(found).toHaveLength(1);
    expect(found[0]!.values).toEqual({ gapMm: 15 });
    expect(found[0]!.nodeIds).toEqual(['wall_r1', 'wall_r4']);
  });

  it('a closed L shape of 6 walls (the L-shaped test shop) has no such finding', () => {
    expect(opens(structuredClone(shop.nodes) as Nodes)).toEqual([]);
  });

  it('the L-shaped test shop with its 6th wall cut 20 mm short has one finding naming walls 1 and 6', () => {
    // wall_lshop6 runs (0,8.76) -> (0,0); stopping at (0,0.02) leaves 20 mm to the start (0,0) of wall_lshop1.
    const nodes = structuredClone(shop.nodes) as Nodes;
    nodes['wall_lshop6'] = { ...nodes['wall_lshop6'], end: [0, 0.02] };
    const found = opens(nodes);
    expect(found).toHaveLength(1);
    expect(found[0]!.nodeIds).toEqual(['wall_lshop1', 'wall_lshop6']);
    expect(found[0]!.values).toEqual({ gapMm: 20 });
  });

  it('two rooms on two levels, one open: only the open level walls are named', () => {
    const nodes: Nodes = {};
    levelWith(nodes, 'level_a', 'wall_a', [[0, 0], [4, 0], [4, 3], [0, 3], [0, 0]]); // closed
    levelWith(nodes, 'level_b', 'wall_b', [[0, 0], [5, 0], [5, 2], [0, 2], [0, 0.02]]); // open by 20 mm
    nodes['level_b'].level = 1;
    nodes['level_b'].baseElevation = 2.5;
    const found = opens(nodes);
    expect(found).toHaveLength(1);
    expect(found[0]!.nodeIds).toEqual(['wall_b1', 'wall_b4']);
    expect(found[0]!.values).toEqual({ gapMm: 20 });
  });

  it('the same open corner on two levels gives one finding per level', () => {
    const nodes: Nodes = {};
    levelWith(nodes, 'level_a', 'wall_a', [[0, 0], [4, 0], [4, 3], [0, 3], [0, 0.02]]);
    levelWith(nodes, 'level_b', 'wall_b', [[0, 0], [4, 0], [4, 3], [0, 3], [0, 0.02]]);
    nodes['level_b'].level = 1;
    const found = opens(nodes);
    expect(found.map((f) => f.nodeIds.join()).sort()).toEqual(['wall_a1,wall_a4', 'wall_b1,wall_b4']);
  });

  it('is deterministic and follows a larger tolerance in the config', () => {
    const nodes = rectangle(0.015);
    expect(JSON.stringify(opens(nodes))).toBe(JSON.stringify(opens(nodes)));
    const lenient = { ...defaultConfig, wallClosureToleranceUm: 20_000 } as unknown as typeof defaultConfig;
    const found = (retailFindings(nodes as never, [], lenient) as Open[]).filter((f) => (f.type as string) === 'retail_walls_open');
    expect(found).toEqual([]); // 15 mm <= 20 mm
  });
});
