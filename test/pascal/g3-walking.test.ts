/**
 * Gate G3 of docs/plans/pascal-first-plan.md: walking access with Pascal's Usage Field. Hand-worked
 * cases in the L-shaped test shop; boxes are bare shapes in metres (no product).
 *
 * Method: a probe zone (a Pascal zone node, in a detached copy of the scene) over the floor to reach;
 * `measureUsage` gives the widest path's width from the entrance to it, refined to the millimetre and
 * naming what bounds it. Resolution: 2 cm field, refined to 1 mm. Approximation: fixtures are their
 * boxes ('approx'). Tolerance: 1 mm against our thresholds (src/rules/config.ts), never Pascal's 0.90 m.
 */
import { describe, expect, it } from 'vitest';
import { ItemNode, ZoneNode } from '@pascal-app/core';
import { addWallOpening, applySceneChanges } from '@pascal-app/core/agent-operations';
import { measureUsage, setSdfChecks, usageShapes } from '@pascal-app/core/usage-field';
import shop from '../../app/renderer/pascal/l-shop.json';

const LEVEL = 'level_klt5zj8qlh3s0bx3';
const WALL_X = 12.345; // wall 1 runs x 0..12.345 at z = 0
type Nodes = Record<string, any>;

function add(nodes: Nodes, node: any): void {
  nodes[node.id] = node;
  nodes[LEVEL].children.push(node.id);
}

const box = (id: string, x: number, z: number, w: number, d: number) =>
  ItemNode.parse({ id, parentId: LEVEL, position: [x, 0, z], asset: { id: 'b', category: 't', name: id, thumbnail: '/t.png', src: '/x.glb', dimensions: [w, 1.5, d] } });

function door(nodes: Nodes, wallId: string, t: number, width: number): { nodes: Nodes; id: string } {
  const op = addWallOpening(nodes as never, { kind: 'door', wallId, t, width, height: 2.1 });
  const id = (op.result as { doorId: string }).doorId;
  return { nodes: applySceneChanges(nodes as never, op.changes) as Nodes, id };
}

/** A row of boxes 0.6 m deep across the shop at z = 3, leaving one gap x 5..5+gap. */
function shopWithGap(gap: number, doorWidth: number) {
  const d = door(structuredClone(shop.nodes) as Nodes, 'wall_lshop1', 0.2, doorWidth);
  add(d.nodes, box('item_l', 2.5, 3, 5, 0.6));
  add(d.nodes, box('item_r', (5 + gap + WALL_X) / 2, 3, WALL_X - 5 - gap, 0.6));
  // The floor to reach, behind the row: x 1..2, z 4.5..5.
  add(d.nodes, ZoneNode.parse({ id: 'zone_probe', parentId: LEVEL, name: 'probe', polygon: [[1, 4.5], [2, 4.5], [2, 5], [1, 5]] }));
  return d;
}

function reading(nodes: Nodes, entranceDoorId?: string) {
  setSdfChecks(true);
  const m = measureUsage(nodes as never, usageShapes(nodes as never), entranceDoorId ? { entranceDoorId } : {});
  const room = m.groups.flatMap((g) => g.rooms).find((r) => r.roomId === 'zone_probe')!;
  return { reached: room.reached, width: room.passage?.width ?? 0, by: [...new Set(room.passage?.by.map((b) => b.nodeId) ?? [])].sort() };
}

describe('G3: the width of the way to a floor area', () => {
  it('a 0.80 m gap between two fixtures reads 0.800 m, bounded by those two (below our 915 mm secondary aisle)', () => {
    const r = reading(shopWithGap(0.8, 2.0).nodes);
    expect(r.reached).toBe(true);
    expect(Math.abs(r.width - 0.8)).toBeLessThanOrEqual(0.001);
    expect(r.by).toEqual(['item_l', 'item_r']);
  });

  it('a 0.95 m gap reads 0.950 m (passes 915 mm, fails our 1200 mm main aisle)', () => {
    const r = reading(shopWithGap(0.95, 2.0).nodes);
    expect(Math.abs(r.width - 0.95)).toBeLessThanOrEqual(0.001);
  });

  it('a 1.30 m gap reads 1.300 m (passes the main aisle)', () => {
    expect(Math.abs(reading(shopWithGap(1.3, 2.0).nodes).width - 1.3)).toBeLessThanOrEqual(0.001);
  });

  it('the entrance door bounds the reading: a 0.9 m door (0.86 m between jambs) hides a 1.00 m aisle', () => {
    // Pascal measures the route through the doorway; our aisle rule is for the floor inside. A door
    // narrower than the threshold must be widened in the detached measuring copy (or ruled separately).
    const r = reading(shopWithGap(1.0, 0.9).nodes);
    expect(Math.abs(r.width - 0.86)).toBeLessThanOrEqual(0.001);
    expect(r.by).toHaveLength(1);
    expect(r.by[0]).toMatch(/^door_/);
    expect(Math.abs(reading(shopWithGap(1.0, 2.0).nodes).width - 1.0)).toBeLessThanOrEqual(0.001);
  });

  it('a closed row: the floor behind it is not reached', () => {
    const d = door(structuredClone(shop.nodes) as Nodes, 'wall_lshop1', 0.2, 2.0);
    add(d.nodes, box('item_row', WALL_X / 2, 3, WALL_X, 0.6));
    add(d.nodes, ZoneNode.parse({ id: 'zone_probe', parentId: LEVEL, name: 'probe', polygon: [[1, 4.5], [2, 4.5], [2, 5], [1, 5]] }));
    expect(reading(d.nodes).reached).toBe(false);
  });

  it('several entrances: measured from each; the far door reaches the floor without the 0.80 m gap', () => {
    // Door A on wall 1 (z = 0); door B on wall 5 (z = 8.76, x 0..8.24), behind the row.
    const a = shopWithGap(0.8, 2.0);
    const b = door(a.nodes, 'wall_lshop5', 0.5, 2.0);
    const fromA = reading(b.nodes, a.id);
    const fromB = reading(b.nodes, b.id);
    expect(Math.abs(fromA.width - 0.8)).toBeLessThanOrEqual(0.001);
    expect(fromB.width).toBeGreaterThan(1.2);
  });

  it('is deterministic: the same scene gives the same measure', () => {
    const { nodes } = shopWithGap(0.8, 2.0);
    setSdfChecks(true);
    const once = JSON.stringify(measureUsage(nodes as never, usageShapes(nodes as never)));
    expect(JSON.stringify(measureUsage(nodes as never, usageShapes(nodes as never)))).toBe(once);
  });

  it('below a 0.60 m unit of passage the reading is about 5 mm low: 0.50 -> 0.495, 0.60 -> 0.595; from 0.62 m it is exact', () => {
    const at = (gap: number) => reading(shopWithGap(gap, 2.0).nodes).width;
    expect(at(0.5)).toBeCloseTo(0.495, 6);
    expect(at(0.6)).toBeCloseTo(0.595, 6);
    expect(at(0.62)).toBeCloseTo(0.62, 6);
  });
});
