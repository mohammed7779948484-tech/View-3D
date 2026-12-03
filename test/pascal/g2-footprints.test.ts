/**
 * Gate G2 of docs/plans/pascal-first-plan.md: footprints and collisions. Pascal's own functions on
 * hand-worked cases; each expected value is worked out in the comment beside it, not read from Pascal.
 * Shapes here are bare boxes in metres (no product), so no product size is invented.
 *
 * Resolution: float metres. Approximation: Pascal's layout clearance reads a rotated item as its
 * axis-aligned plan box; the Usage Field reads its true rotated rectangle; polygon-boolean snaps to a
 * 0.1 mm grid. Tolerance: 1 mm.
 */
import { describe, expect, it } from 'vitest';
import { ItemNode } from '@pascal-app/core';
import { planFootprintCorners } from '@pascal-app/core/plan-footprint';
import { area, difference, intersection } from '@pascal-app/core/polygon-boolean';
import { usageShapes } from '@pascal-app/core/usage-field';
import { floorItemFit } from '@pascal-app/core/building';
import {
  addColumn,
  addWallOpening,
  applySceneChanges,
  classifyPlacement,
  collectDoorKeepouts,
  findItemItemCollisions,
  itemPlanAabb,
} from '@pascal-app/core/agent-operations';
import shop from '../../app/renderer/pascal/l-shop.json';

const LEVEL = 'level_klt5zj8qlh3s0bx3';
const W = 2.0;
const D = 0.5;
const H = 1.0;
const S45 = Math.SQRT1_2;

function box(id: string, x: number, z: number, deg: number) {
  return ItemNode.parse({
    id,
    parentId: LEVEL,
    position: [x, 0, z],
    rotation: [0, (deg * Math.PI) / 180, 0],
    asset: { id: 'box', category: 'test', name: id, thumbnail: '/t.png', src: '/x.glb', dimensions: [W, H, D] },
  });
}

function scene(...items: ReturnType<typeof box>[]) {
  const nodes = structuredClone(shop.nodes) as Record<string, any>;
  for (const item of items) {
    nodes[item.id] = item;
    nodes[LEVEL].children.push(item.id);
  }
  return nodes;
}

/** The true footprint Pascal's Usage Field reads (pinned to the rendered mesh by Pascal's parity test). */
function usageFootprint(nodes: Record<string, any>, id: string): [number, number][] {
  const prism = usageShapes(nodes as never).levels[0]!.prisms.find((p) => p.nodeId === id)!;
  return prism.outer as [number, number][];
}

const sortCorners = (ring: readonly (readonly number[])[]) =>
  ring.map(([x, z]) => [Math.round(x! * 1e6), Math.round(z! * 1e6)]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);

describe('G2: rotation sense of the plan footprint helpers', () => {
  it('planFootprintCorners turns the other way from three.js; with the angle negated it matches the Usage Field', () => {
    // A 2.0 x 0.5 box at (5, 4) turned 30 degrees. three.js: local (x, z) -> (x cos + z sin, -x sin + z cos).
    // Corner (-1, -0.25): x' = -0.866025 - 0.125 = -0.991025, z' = 0.5 - 0.216506 = 0.283494 -> (4.008975, 4.283494).
    const nodes = scene(box('item_a', 5, 4, 30));
    const usage = usageFootprint(nodes, 'item_a');
    expect(sortCorners(usage)).toContainEqual([4_008_975, 4_283_494]);
    const asIs = planFootprintCorners([5, 0, 4], [W, H, D], Math.PI / 6);
    const negated = planFootprintCorners([5, 0, 4], [W, H, D], -Math.PI / 6);
    expect(sortCorners(asIs)).not.toEqual(sortCorners(usage));
    expect(sortCorners(negated)).toEqual(sortCorners(usage));
  });
});

describe('G2: item against item', () => {
  // Both boxes turned 45 degrees; B stands off A along their shared depth axis (sin 45, cos 45).
  const pair = (offset: number) => scene(box('item_a', 5, 4, 45), box('item_b', 5 + offset * S45, 4 + offset * S45, 45));

  it('a true 0.10 m gap: Pascal\'s plan boxes report an overlap; the true footprints do not touch', () => {
    // Offset 0.6 = D + 0.1. Each box's plan AABB half-size: (2.0 + 0.5) * 0.707107 / 2 = 0.883883 > offset per axis 0.424264.
    const nodes = pair(0.6);
    const collisions = findItemItemCollisions({ nodes: Object.values(nodes) as never, levelId: LEVEL, gap: 0 });
    expect(collisions.map((c) => c.violation)).toEqual(['overlap']);
    const shared = intersection(usageFootprint(nodes, 'item_a'), usageFootprint(nodes, 'item_b'));
    expect(area(shared)).toBeLessThan(1e-9);
  });

  it('a true 0.10 m overlap: the true footprints share 0.10 x 2.0 = 0.2 m2, within the booleans\' 0.1 mm grid', () => {
    // polygon-boolean snaps every coordinate to 0.1 mm (SCALE 10 000) and drops areas under 1e-6 m2:
    // a 0.05 mm band along the 2 m edges is at most 1e-4 m2.
    const nodes = pair(0.4);
    const shared = intersection(usageFootprint(nodes, 'item_a'), usageFootprint(nodes, 'item_b'));
    expect(Math.abs(area(shared) - 0.2)).toBeLessThan(1e-4);
  });

  it('a 1 mm overlap is found by the true footprints shrunk 0.4 mm each, and 0.5 mm is not (the 1 mm rule)', () => {
    // Overlap 1 mm: shrinking each side by 0.4 mm leaves 0.2 mm -> area 0.0002 x ~2 m > 0. Overlap 0.5 mm leaves none.
    const shrunk = (o: number, id: string, x: number, z: number) => planFootprintCorners([x, 0, z], [W, H, D], -Math.PI / 4, o);
    const at = (offset: number) => area(intersection(shrunk(0.0004, 'a', 5, 4), shrunk(0.0004, 'b', 5 + offset * S45, 4 + offset * S45)));
    expect(at(0.5 - 0.001)).toBeGreaterThan(1e-7);
    expect(at(0.5 - 0.0005)).toBe(0);
  });

  it('unturned boxes: Pascal\'s plan boxes are exact (a 0.10 m gap is no overlap)', () => {
    const nodes = scene(box('item_a', 5, 4, 0), box('item_b', 5, 4.6, 0));
    expect(findItemItemCollisions({ nodes: Object.values(nodes) as never, levelId: LEVEL, gap: 0 })).toEqual([]);
  });
});

describe('G2: item against room outline', () => {
  // L shop: x 0..12.345, z 0..5.545, plus x 0..8.24, z 5.545..8.76. Box 2.0 x 0.5 at (9.0, 5.9):
  // x 8.0..10.0, z 5.65..6.15; the part x 8.24..10.0 lies outside: 1.76 x 0.5 = 0.88 m2.
  const zone = Object.values(shop.nodes).find((n: any) => n.type === 'zone') as any;
  const outline = zone.polygon as [number, number][];

  it('the true footprint minus the room is 0.88 m2', () => {
    const fp = planFootprintCorners([9, 0, 5.9], [W, H, D], 0);
    expect(Math.abs(area(difference(fp, outline)) - 0.88)).toBeLessThan(1e-9);
  });

  it('Pascal\'s room checks do not see it: floorItemFit fits, classifyPlacement against the room box says ok', () => {
    const nodes = scene(box('item_a', 9, 5.9, 0));
    expect(floorItemFit(nodes as never, { levelId: LEVEL, x: 9, z: 5.9, rotationDeg: 0, dimensions: [W, H, D] })).toBeNull();
    const roomBounds = { minX: 0, maxX: 12.345, minZ: 0, maxZ: 8.76 };
    expect(classifyPlacement({ aabb: itemPlanAabb([9, 0, 5.9], [W, H, D], 0), doorKeepouts: [], occupied: [], roomBounds })).toBe('ok');
  });
});

describe('G2: door keep-out', () => {
  // A 0.9 m door on wall 1 (z = 0, x 0..12.345) at t = 0.5 -> centre x = 6.1725.
  function withDoor() {
    const nodes = structuredClone(shop.nodes) as Record<string, any>;
    const op = addWallOpening(nodes as never, { kind: 'door', wallId: 'wall_lshop1', t: 0.5, width: 0.9, height: 2.1 });
    return applySceneChanges(nodes as never, op.changes) as Record<string, any>;
  }

  it('Pascal\'s default keep-out is a residential 0.65 m deep and 1.0 m wide', () => {
    const [k] = collectDoorKeepouts(Object.values(withDoor()) as never);
    // along = 0.9 + 2 x 0.05 side pad; z from -0.35 (outward) to 0.65 (inward).
    expect(k!.aabb.maxX - k!.aabb.minX).toBeCloseTo(1.0, 9);
    expect(k!.aabb.maxZ).toBeCloseTo(0.65, 9);
  });

  it('configured with our ADA numbers (1.525 m approach, 0.455 m latch side) it holds our zone', () => {
    const [k] = collectDoorKeepouts(Object.values(withDoor()) as never, { clearDepth: 1.525, sidePad: 0.455 });
    // along = 0.9 + 2 x 0.455 = 1.81, x from 6.1725 - 0.905 = 5.2675 to 7.0775; inward depth 1.525.
    expect(k!.aabb.minX).toBeCloseTo(5.2675, 9);
    expect(k!.aabb.maxX).toBeCloseTo(7.0775, 9);
    expect(k!.aabb.maxZ).toBeCloseTo(1.525, 9);
  });
});

describe('G2: item against column', () => {
  it('a 0.4 m square column at (5, 4) overlaps a box beside it by 0.1 m: the Usage Field prisms share 0.1 x 0.4 = 0.04 m2', () => {
    // Column x 4.8..5.2, z 3.8..4.2. Box 2.0 x 0.5 at (6.1, 4): x 5.1..7.1, z 3.75..4.25 -> shared x 5.1..5.2, z 3.8..4.2.
    let nodes = scene(box('item_a', 6.1, 4, 0)) as Record<string, any>;
    const out = addColumn(nodes as never, { x: 5, z: 4, width: 0.4, depth: 0.4, crossSection: 'square' } as never, { activeLevelId: LEVEL });
    expect(out.result['ok'], JSON.stringify(out.result)).toBe(true);
    nodes = applySceneChanges(nodes as never, out.changes) as Record<string, any>;
    const prisms = usageShapes(nodes as never).levels[0]!.prisms;
    const column = prisms.filter((p) => p.kind === 'column');
    expect(column.length).toBeGreaterThan(0);
    const shared = column.reduce((sum, p) => sum + area(intersection(p.outer, usageFootprint(nodes, 'item_a'))), 0);
    expect(Math.abs(shared - 0.04)).toBeLessThan(1e-4);
  });
});
