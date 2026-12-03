/**
 * Plan step 2.2 (docs/plans/pascal-first-plan.md), part 2: retail WALKING findings on the Pascal
 * scene, built on gate G3 (probe zones measured with the Usage Field). Every expected value is worked
 * out by hand in the comment beside it.
 *
 * Resolution: float metres; the Usage Field reads widths refined to 1 mm. Tolerance: 1 mm on readings
 * (+-0.001 in the assertions), 1e-9 on zone corners. Approximation: fixtures are their boxes.
 *
 * Products (catalog, inches/feet -> metres): nhf-s-1 wall 48 x 20 in = 1.2192 x 0.508 m;
 * nhf-g island 4 x 3 ft = 1.2192 x 0.9144 m; nhf-c counter 24 x 20 in = 0.6096 x 0.508 m;
 * showcase (rear service) 72 x 22 in = 1.8288 x 0.5588 m. All catalog clearances are 0, so a wall or
 * freestanding front zone is the secondary aisle (0.915 m) deep.
 * L shop: x 0..12.345, z 0..5.545 plus x 0..8.24, z 5.545..8.76; walls 0.1 m thick (inner face of
 * wall_lshop5 at z = 8.71). Thresholds: secondary 0.915, main 1.2, staff space 0.915, staff passage 0.6.
 */
import { describe, expect, it } from 'vitest';
import { ItemNode } from '@pascal-app/core';
import { addWallOpening, applySceneChanges } from '@pascal-app/core/agent-operations';
import shop from '../../app/renderer/pascal/l-shop.json';
import { seedProducts } from '../../src/catalog/index';
import { fixtureAccessZones, fixtureNode, snapshotProduct, walkingFindings } from '../../src/retail/index';

const LEVEL = 'level_klt5zj8qlh3s0bx3';
const WALL_X = 12.345;
type Nodes = Record<string, any>;

const snap = (id: string) => snapshotProduct(seedProducts.find((p) => p.id === id)!);
const WALL = snap('nhf-s-1');
const ISLAND = snap('nhf-g');
const COUNTER = snap('nhf-c');
const SHOWCASE = snap('nhf-6ft-extra-view-showcase');
const SNAPS = [WALL, ISLAND, COUNTER, SHOWCASE];

function fixture(s: typeof WALL, id: string, x: number, z: number, deg = 0) {
  const r = fixtureNode({ snapshot: s, variantId: 'default', id, x, z, rotationDeg: deg });
  if (!r.ok) throw new Error(`fixtureNode failed: ${r.code}`);
  return { ...r.node, parentId: LEVEL };
}

function add(nodes: Nodes, node: any): void {
  nodes[node.id] = node;
  nodes[LEVEL].children.push(node.id);
}

const box = (id: string, x: number, z: number, w: number, d: number) =>
  ItemNode.parse({ id, parentId: LEVEL, position: [x, 0, z], asset: { id: 'b', category: 't', name: id, thumbnail: '/t.png', src: '/x.glb', dimensions: [w, 1.5, d] } });

/** Adds a door and returns its id; `entrance` marks it as an entrance. */
function addDoor(nodes: Nodes, wallId: string, t: number, width: number, entrance = true): string {
  const op = addWallOpening(nodes as never, { kind: 'door', wallId, t, width, height: 2.1 });
  const id = (op.result as { doorId: string }).doorId;
  const out = applySceneChanges(nodes as never, op.changes) as Nodes;
  for (const k of Object.keys(nodes)) delete nodes[k];
  Object.assign(nodes, out);
  if (entrance) nodes[id] = { ...nodes[id], metadata: { ...(nodes[id].metadata ?? {}), retail: { entrance: true } } };
  return id;
}

/** A row of bare boxes 0.6 m deep across the shop at z = 3 (z 2.7..3.3), leaving one gap x 5..5+gap. */
function addRow(nodes: Nodes, gap: number): void {
  add(nodes, box('item_l', 2.5, 3, 5, 0.6));
  add(nodes, box('item_r', (5 + gap + WALL_X) / 2, 3, WALL_X - 5 - gap, 0.6));
}

const newShop = () => structuredClone(shop.nodes) as Nodes;

/**
 * Wall unit flush against wall_lshop5 (inner face z = 8.71), turned to face -z:
 * centre z = 8.71 - 0.254 = 8.456, x = 1.5. Its front zone is x 0.8904..2.1096, z 7.033..7.948.
 */
const pocketUnit = () => fixture(WALL, 'item_fx_pocket', 1.5, 8.456, 180);

const sortCorners = (ring: readonly (readonly number[])[]) =>
  [...ring].map(([x, z]) => [x!, z!]).sort((a, b) => Math.round(a[0]! * 1e6) - Math.round(b[0]! * 1e6) || Math.round(a[1]! * 1e6) - Math.round(b[1]! * 1e6));

function expectRing(ring: readonly (readonly number[])[], x0: number, x1: number, z0: number, z1: number): void {
  const got = sortCorners(ring);
  const want = [[x0, z0], [x0, z1], [x1, z0], [x1, z1]];
  expect(got).toHaveLength(4);
  got.forEach((p, i) => {
    expect(Math.abs(p[0]! - want[i]![0]!)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs(p[1]! - want[i]![1]!)).toBeLessThanOrEqual(1e-9);
  });
}

type Zone = { side: 'front' | 'back'; who: 'customer' | 'staff'; depthM: number; ring: [number, number][] };
const zoneOf = (zs: Zone[], side: 'front' | 'back') => zs.find((z) => z.side === side)!;

describe('fixtureAccessZones', () => {
  it('wall unit at (3, 0.254) turned 0: one customer front zone, x 2.3904..3.6096, z 0.508..1.423', () => {
    // x = 3 +- 0.6096; z from 0.254 + 0.254 = 0.508 to 0.508 + 0.915 = 1.423.
    const zs = fixtureAccessZones(fixture(WALL, 'item_fx', 3, 0.254) as never, WALL);
    expect(zs).toHaveLength(1);
    expect(zs[0]).toMatchObject({ side: 'front', who: 'customer' });
    expect(Math.abs(zs[0]!.depthM - 0.915)).toBeLessThanOrEqual(1e-9);
    expectRing(zs[0]!.ring, 2.3904, 3.6096, 0.508, 1.423);
  });

  it('island at (4, 4): customer front and back, 0.915 m each', () => {
    // x 4 +- 0.6096 = 3.3904..4.6096. Front: z 4.4572..5.3722. Back: z 2.6278..3.5428.
    const zs = fixtureAccessZones(fixture(ISLAND, 'item_fx', 4, 4) as never, ISLAND);
    expect(zs).toHaveLength(2);
    expect(zs.map((z: Zone) => z.who)).toEqual(['customer', 'customer']);
    expectRing(zoneOf(zs, 'front').ring, 3.3904, 4.6096, 4.4572, 5.3722);
    expectRing(zoneOf(zs, 'back').ring, 3.3904, 4.6096, 2.6278, 3.5428);
    expect(zs.map((z: Zone) => z.depthM).every((d: number) => Math.abs(d - 0.915) <= 1e-9)).toBe(true);
  });

  it('counter at (5, 5): customer front 1.2 deep, staff back 0.915 deep', () => {
    // x 5 +- 0.3048 = 4.6952..5.3048. Front: z 5.254..6.454. Back: z 3.831..4.746.
    const zs = fixtureAccessZones(fixture(COUNTER, 'item_fx', 5, 5) as never, COUNTER);
    expect(zs).toHaveLength(2);
    const f = zoneOf(zs, 'front');
    const b = zoneOf(zs, 'back');
    expect([f.who, b.who]).toEqual(['customer', 'staff']);
    expect(Math.abs(f.depthM - 1.2)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs(b.depthM - 0.915)).toBeLessThanOrEqual(1e-9);
    expectRing(f.ring, 4.6952, 5.3048, 5.254, 6.454);
    expectRing(b.ring, 4.6952, 5.3048, 3.831, 4.746);
  });

  it('rear-served showcase at (5, 5): customer front and staff back', () => {
    // x 5 +- 0.9144 = 4.0856..5.9144. Front: z 5.2794..6.1944. Back: z 3.8056..4.7206.
    const zs = fixtureAccessZones(fixture(SHOWCASE, 'item_fx', 5, 5) as never, SHOWCASE);
    expect(zs).toHaveLength(2);
    const f = zoneOf(zs, 'front');
    const b = zoneOf(zs, 'back');
    expect([f.who, b.who]).toEqual(['customer', 'staff']);
    expectRing(f.ring, 4.0856, 5.9144, 5.2794, 6.1944);
    expectRing(b.ring, 4.0856, 5.9144, 3.8056, 4.7206);
  });

  it('turned 90 degrees the front direction is +x: wall unit at (3, 3) has its zone at x 3.254..4.169, z 2.3904..3.6096', () => {
    // Front (sin, cos) = (1, 0). The 1.2192 m width now runs along z: 3 +- 0.6096. Depth runs along x:
    // from 3 + 0.254 = 3.254 to 3.254 + 0.915 = 4.169.
    const zs = fixtureAccessZones(fixture(WALL, 'item_fx', 3, 3, 90) as never, WALL);
    expect(zs).toHaveLength(1);
    expectRing(zs[0]!.ring, 3.254, 4.169, 2.3904, 3.6096);
  });
});

describe('walkingFindings', () => {
  it('an open shop with a 0.9 m entrance (0.86 m between jambs): no finding, the door is widened in the measuring copy', () => {
    const nodes = newShop();
    addDoor(nodes, 'wall_lshop1', 0.5, 0.9);
    add(nodes, pocketUnit());
    expect(walkingFindings(nodes as never, SNAPS)).toEqual([]);
  });

  it('a 0.80 m gap in front of the pocket: retail_aisle_narrow, reading 0.80 against 0.915', () => {
    const nodes = newShop();
    addDoor(nodes, 'wall_lshop1', 0.2, 2.0);
    addRow(nodes, 0.8);
    add(nodes, pocketUnit());
    const fs = walkingFindings(nodes as never, SNAPS);
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ type: 'retail_aisle_narrow', severity: 'warning', nodeIds: ['item_fx_pocket'], side: 'front', who: 'customer', thresholdM: 0.915 });
    expect(Math.abs(fs[0]!.widthM - 0.8)).toBeLessThanOrEqual(0.001);
    expect(typeof fs[0]!.message).toBe('string');
  });

  it('a 0.95 m gap passes (0.95 >= 0.915): no finding', () => {
    const nodes = newShop();
    addDoor(nodes, 'wall_lshop1', 0.2, 2.0);
    addRow(nodes, 0.95);
    add(nodes, pocketUnit());
    expect(walkingFindings(nodes as never, SNAPS)).toEqual([]);
  });

  it('a 0.50 m gap (below the 0.6 m staff passage): retail_unreachable for the customer', () => {
    const nodes = newShop();
    addDoor(nodes, 'wall_lshop1', 0.2, 2.0);
    addRow(nodes, 0.5);
    add(nodes, pocketUnit());
    const fs = walkingFindings(nodes as never, SNAPS);
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ type: 'retail_unreachable', who: 'customer', side: 'front', nodeIds: ['item_fx_pocket'], thresholdM: 0.915 });
    // Below Pascal's 0.60 m unit of passage the reading is refined against one side only and reads
    // about 5 mm low (gate G3, test/pascal/g3-walking.test.ts); the finding is the same either way.
    expect(Math.abs(fs[0]!.widthM - 0.5)).toBeLessThanOrEqual(0.006);
  });

  it('a counter whose staff side is walled in: retail_unreachable, who staff', () => {
    // Counter at (4, 6.5) turned 0: back zone x 3.6952..4.3048, z 5.331..6.246 (6.246 - 0.915).
    // Sealed by bare boxes: left x 3.0..3.7952 and right x 4.2048..5.0 (z 4.8..6.246), top z 4.8..5.431
    // (x 3.0..5.0); the counter itself closes the front. Front zone z 6.754..7.954 is open.
    const nodes = newShop();
    addDoor(nodes, 'wall_lshop1', 0.2, 2.0);
    add(nodes, box('item_a', 3.3976, 5.523, 0.7952, 1.446));
    add(nodes, box('item_b', 4.6024, 5.523, 0.7952, 1.446));
    add(nodes, box('item_c', 4.0, 5.1155, 2.0, 0.631));
    add(nodes, fixture(COUNTER, 'item_fx_counter', 4, 6.5));
    const fs = walkingFindings(nodes as never, SNAPS);
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ type: 'retail_unreachable', who: 'staff', side: 'back', nodeIds: ['item_fx_counter'], thresholdM: 0.6 });
    expect(fs[0]!.widthM).toBe(0);
  });

  it('a counter reached only through a 1.0 m gap: retail_main_aisle, reading 1.0 against 1.2', () => {
    // Counter at (1.5, 6.5) in the pocket. Front zone passes 0.915 (1.0) but not 1.2; the staff back zone
    // reads 1.0 >= 0.6 and passes.
    const nodes = newShop();
    addDoor(nodes, 'wall_lshop1', 0.2, 2.0);
    addRow(nodes, 1.0);
    add(nodes, fixture(COUNTER, 'item_fx_counter', 1.5, 6.5));
    const fs = walkingFindings(nodes as never, SNAPS);
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ type: 'retail_main_aisle', side: 'front', who: 'customer', nodeIds: ['item_fx_counter'], thresholdM: 1.2 });
    expect(Math.abs(fs[0]!.widthM - 1.0)).toBeLessThanOrEqual(0.001);
  });

  it('the same counter through a 1.3 m gap: no finding', () => {
    const nodes = newShop();
    addDoor(nodes, 'wall_lshop1', 0.2, 2.0);
    addRow(nodes, 1.3);
    add(nodes, fixture(COUNTER, 'item_fx_counter', 1.5, 6.5));
    expect(walkingFindings(nodes as never, SNAPS)).toEqual([]);
  });

  it('two entrances: door B reaches the pocket freely, door A only through the 0.80 m gap; the smallest reading counts', () => {
    // Door A on wall_lshop1 (z = 0), door B on wall_lshop5 (z = 8.76, x 3.12..5.12), beside the unit.
    const nodes = newShop();
    const a = addDoor(nodes, 'wall_lshop1', 0.2, 2.0);
    addDoor(nodes, 'wall_lshop5', 0.5, 2.0);
    addRow(nodes, 0.8);
    add(nodes, pocketUnit());
    const fs = walkingFindings(nodes as never, SNAPS);
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ type: 'retail_aisle_narrow', nodeIds: ['item_fx_pocket'], fromDoorId: a });
    expect(Math.abs(fs[0]!.widthM - 0.8)).toBeLessThanOrEqual(0.001);
  });
});

describe('walkingFindings: purity', () => {
  it('does not change the scene passed in, and gives the same result twice', () => {
    const nodes = newShop();
    addDoor(nodes, 'wall_lshop1', 0.2, 0.9);
    addRow(nodes, 0.8);
    add(nodes, pocketUnit());
    const before = structuredClone(nodes);
    const once = walkingFindings(nodes as never, SNAPS);
    expect(nodes).toEqual(before);
    expect(once.length).toBeGreaterThan(0);
    expect(walkingFindings(nodes as never, SNAPS)).toEqual(once);
  });
});
