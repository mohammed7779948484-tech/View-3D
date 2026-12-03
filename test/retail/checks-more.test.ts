/**
 * Plan step 2.2, third part: retail_decompression, retail_window_blocked, retail_not_on_wall.
 * Every expected value is worked out by hand in the comment beside it. Float metres; tolerance 1 mm.
 *
 * Products (real seed products, sizes in inches x 0.0254):
 *   showcase 'nhf-6ft-extra-view-showcase' 72 x 22 x 38 in: hw 0.9144, hd 0.2794, height 0.9652, freestanding.
 *   wall unit 'nhf-s-1' 48 x 20 x 72 in: hw 0.6096, hd 0.254, height 1.8288, placement 'wall'.
 *   counter 'nhf-c' 24 x 20 x 38 in: hw 0.3048, hd 0.254, height 0.9652, placement 'counter'.
 * L shop: x 0..12.345, z 0..5.545 plus x 0..8.24, z 5.545..8.76; walls have no thickness set (default 0.1 m),
 * so a wall's room-side face is 0.05 m from its centre line. Wall 1 is on z = 0 (inward +z), wall 6 on x = 0.
 * Door/window at t = 0.5 of wall 1: centre x = 12.345 / 2 = 6.1725.
 * Window node: addWallOpening stores no `sillHeight` field; the node has `position[1] = sill + height / 2`
 * (0.9 + 1.0 / 2 = 1.4) and `height`, `width`, `wallId`. The sill is therefore position[1] - height / 2.
 */
import { describe, expect, it } from 'vitest';
import { addWallOpening, applySceneChanges } from '@pascal-app/core/agent-operations';
import shop from '../../app/renderer/pascal/l-shop.json';
import { seedProducts } from '../../src/catalog/index';
import { fixtureNode, retailFindings as allRetailFindings, snapshotProduct } from '../../src/retail/index';


// The access rule (a fixture's front or back space covered) cuts across nearly every case here, where
// showcases are served from the rear; it has its own cases in test/retail/legacy-import.test.ts, so this
// file judges the other rules only.
const retailFindings = (...args: Parameters<typeof allRetailFindings>) =>
  allRetailFindings(...args).filter((f) => f.type !== 'retail_access_blocked');

const LEVEL = 'level_klt5zj8qlh3s0bx3';
const product = (id: string) => snapshotProduct(seedProducts.find((p) => p.id === id)!);
const SHOWCASE = product('nhf-6ft-extra-view-showcase');
const WALL_UNIT = product('nhf-s-1');
const COUNTER = product('nhf-c');
const SNAPS = [SHOWCASE, WALL_UNIT, COUNTER];

type Nodes = Record<string, any>;

function fixture(snapshot: typeof SHOWCASE, id: string, x: number, z: number, deg = 0) {
  const r = fixtureNode({ snapshot, variantId: 'default', id, x, z, rotationDeg: deg });
  if (!r.ok) throw new Error(`fixtureNode failed: ${r.code}`);
  return r.node;
}

function shopWith(...items: any[]): Nodes {
  const nodes = structuredClone(shop.nodes) as Nodes;
  for (const item of items) {
    nodes[item.id] = { ...item, parentId: LEVEL };
    nodes[LEVEL].children.push(item.id);
  }
  return nodes;
}

function addOpening(nodes: Nodes, input: Record<string, unknown>): { nodes: Nodes; id: string } {
  const op = addWallOpening(nodes as never, { wallId: 'wall_lshop1', t: 0.5, ...input } as never);
  const out = applySceneChanges(nodes as never, op.changes) as Nodes;
  const id = Object.values(out).find((n: any) => n.type === input['kind'])!.id as string;
  return { nodes: out, id };
}

function withDoor(nodes: Nodes, entrance: boolean): { nodes: Nodes; doorId: string } {
  const { nodes: out, id } = addOpening(nodes, { kind: 'door', width: 0.9, height: 2.1 });
  if (entrance) out[id] = { ...out[id], metadata: { ...(out[id].metadata ?? {}), retail: { entrance: true } } };
  return { nodes: out, doorId: id };
}

function withWindow(nodes: Nodes, sillHeight = 0.9): { nodes: Nodes; windowId: string } {
  const { nodes: out, id } = addOpening(nodes, { kind: 'window', width: 1.2, height: 1.0, sillHeight });
  // sill + height / 2 = 0.9 + 0.5 = 1.4 (and 1.0 + 0.5 = 1.5): the node's way of storing the sill.
  expect(out[id].position[1]).toBeCloseTo(sillHeight + 0.5, 9);
  expect(out[id].width).toBe(1.2);
  return { nodes: out, windowId: id };
}

const run = (nodes: Nodes) => retailFindings(nodes as never, SNAPS);
const types = (nodes: Nodes) => run(nodes).map((f) => f.type);

describe('retail_decompression', () => {
  // zone vertices reach z = 8.76 from the door centre (z = 0): shopDepth 8.76; share 8.76 / 3 = 2.92 < 3 m,
  // so depth = 2.92. Door x 5.7225..6.6225 (0.9 wide at 6.1725); region x 5.7225..6.6225, z 0..2.92.
  const HD = 0.2794;

  it('a showcase centred at (6.1725, 2.5) (z 2.2206..2.7794) is in the region: only retail_decompression [fixture, door]', () => {
    const { nodes, doorId } = withDoor(shopWith(fixture(SHOWCASE, 'item_a', 6.1725, 2.5)), true);
    // blocked_door depth is 1.525 and the front-most face is at 2.2206, so no retail_blocked_door.
    const f = run(nodes);
    expect(f.map((x) => x.type)).toEqual(['retail_decompression']);
    expect(f[0]!.nodeIds).toEqual(['item_a', doorId]);
    expect(f[0]!.severity).toBe('warning');
  });

  it('centred at z = 2.92 + 0.2794 + 0.01 (back face 2.93, 1 cm beyond the depth) is none', () => {
    const { nodes } = withDoor(shopWith(fixture(SHOWCASE, 'item_a', 6.1725, 2.92 + HD + 0.01)), true);
    expect(types(nodes)).toEqual([]);
  });

  it('a 0.5 mm entry (back face 2.9195) is contact; 2 mm (2.918) is a finding', () => {
    const at = (backFace: number) => withDoor(shopWith(fixture(SHOWCASE, 'item_a', 6.1725, backFace + HD)), true).nodes;
    expect(types(at(2.9195))).toEqual([]);
    expect(types(at(2.918))).toEqual(['retail_decompression']);
  });

  it('the same door not marked as an entrance gives none', () => {
    const { nodes } = withDoor(shopWith(fixture(SHOWCASE, 'item_a', 6.1725, 2.5)), false);
    expect(types(nodes)).toEqual([]);
  });

  it('a showcase beside the door, left face 6.6225 + 0.01 (outside its width) is none', () => {
    // centre x = 6.6325 + 0.9144 = 7.5469; z 2.5 is inside the depth, but x is outside 5.7225..6.6225.
    const { nodes } = withDoor(shopWith(fixture(SHOWCASE, 'item_a', 7.5469, 2.5)), true);
    expect(types(nodes)).toEqual([]);
  });
});

describe('retail_window_blocked', () => {
  // Window 1.2 wide at x 6.1725: band x 5.5725..6.7725, z -0.6..0.6 (0.6 m each side of the wall centre line).
  // Wall unit flush on wall 1: centre z = 0.05 + 0.254 = 0.304 (z 0.05..0.558), theta 0 so its back is on the wall.
  const FLUSH_Z = 0.05 + 0.254;

  it('a wall unit 1.8288 m tall (> sill 0.9) flush in front of the window: only retail_window_blocked [fixture, window]', () => {
    const { nodes, windowId } = withWindow(shopWith(fixture(WALL_UNIT, 'item_a', 6.1725, FLUSH_Z, 0)));
    const f = run(nodes);
    expect(f.map((x) => x.type)).toEqual(['retail_window_blocked']);
    expect(f[0]!.nodeIds).toEqual(['item_a', windowId]);
    expect(f[0]!.severity).toBe('warning');
  });

  it('a counter 0.9652 m tall (> sill 0.9) there is a finding; with sill 1.0 (0.9652 <= 1.0) none', () => {
    const counter = () => fixture(COUNTER, 'item_a', 6.1725, FLUSH_Z, 0);
    const blocked = withWindow(shopWith(counter()), 0.9);
    expect(run(blocked.nodes).map((x) => x.type)).toEqual(['retail_window_blocked']);
    expect(run(blocked.nodes)[0]!.nodeIds).toEqual(['item_a', blocked.windowId]);
    expect(types(withWindow(shopWith(counter()), 1.0).nodes)).toEqual([]);
  });

  it('a wall unit whose right edge is 1 cm before the band (x 5.5625 < 5.5725) is none', () => {
    // centre x = 5.5625 - 0.6096 = 4.9529.
    expect(types(withWindow(shopWith(fixture(WALL_UNIT, 'item_a', 4.9529, FLUSH_Z, 0))).nodes)).toEqual([]);
  });

  it('entering the band by 0.5 mm (right edge 5.5730, centre 4.9634) is contact; by 2 mm (5.5745, centre 4.9649) is a finding', () => {
    expect(types(withWindow(shopWith(fixture(WALL_UNIT, 'item_a', 4.9634, FLUSH_Z, 0))).nodes)).toEqual([]);
    expect(types(withWindow(shopWith(fixture(WALL_UNIT, 'item_a', 4.9649, FLUSH_Z, 0))).nodes)).toEqual(['retail_window_blocked']);
  });

  it('a wall unit on the far side of the band depth (back face z 0.61 > 0.6) is none for the window', () => {
    // centre z = 0.61 + 0.254 = 0.864; the other rule (not on a wall) is a separate finding.
    const f = types(withWindow(shopWith(fixture(WALL_UNIT, 'item_a', 6.1725, 0.864, 0))).nodes);
    expect(f).not.toContain('retail_window_blocked');
  });
});

describe('retail_not_on_wall', () => {
  // Wall unit half depth 0.254.
  const only = (nodes: Nodes) => types(nodes).filter((t) => (t as string) === 'retail_not_on_wall');

  it('flush on wall 1 (centre z 0.304, back z 0.05, theta 0) is none', () => {
    expect(types(shopWith(fixture(WALL_UNIT, 'item_a', 3, 0.304, 0)))).toEqual([]);
  });

  it('5 mm off the face (centre z 0.309) is one retail_not_on_wall [fixture]', () => {
    const f = run(shopWith(fixture(WALL_UNIT, 'item_a', 3, 0.309, 0)));
    expect(f.map((x) => x.type)).toEqual(['retail_not_on_wall']);
    expect(f[0]!.nodeIds).toEqual(['item_a']);
    expect(f[0]!.severity).toBe('warning');
  });

  it('0.5 mm off the face (centre z 0.3045) is contact: none', () => {
    expect(types(shopWith(fixture(WALL_UNIT, 'item_a', 3, 0.3045, 0)))).toEqual([]);
  });

  it('in the middle of the shop (4, 4) is a finding', () => {
    expect(types(shopWith(fixture(WALL_UNIT, 'item_a', 4, 4, 0)))).toEqual(['retail_not_on_wall']);
  });

  it('turned the wrong way on wall 1 (theta 180, back at z 0.304 + 0.254 = 0.558) is a finding', () => {
    expect(types(shopWith(fixture(WALL_UNIT, 'item_a', 3, 0.304, 180)))).toEqual(['retail_not_on_wall']);
  });

  it('two wall units back to back in the middle: A theta 0 at z 4.254 (back z 4.0), B theta 180 at z 3.746 (back z 3.746 + 0.254 = 4.0): none', () => {
    const nodes = shopWith(fixture(WALL_UNIT, 'item_a', 4, 4.254, 0), fixture(WALL_UNIT, 'item_b', 4, 3.746, 180));
    expect(types(nodes)).toEqual([]);
  });

  it('back to back with a 5 mm gap (B at z 3.741, back z 3.995) is a finding for each', () => {
    const f = run(shopWith(fixture(WALL_UNIT, 'item_a', 4, 4.254, 0), fixture(WALL_UNIT, 'item_b', 4, 3.741, 180)));
    expect(f.map((x) => x.type)).toEqual(['retail_not_on_wall', 'retail_not_on_wall']);
    expect(f.map((x) => x.nodeIds)).toEqual([['item_a'], ['item_b']]);
  });

  it('flush on wall 6 (x = 0, face x 0.05, front +x: theta 90, centre x 0.304) is none', () => {
    expect(types(shopWith(fixture(WALL_UNIT, 'item_a', 0.304, 4, 90)))).toEqual([]);
  });

  it('a freestanding showcase in the middle gives no retail_not_on_wall', () => {
    expect(only(shopWith(fixture(SHOWCASE, 'item_a', 4, 4, 0)))).toEqual([]);
  });
});
