/**
 * Plan step 2.2 (docs/plans/pascal-first-plan.md), first part: retail geometric findings on the Pascal
 * scene, built on gate G2. Every expected value is worked out by hand in the comment beside it.
 *
 * Resolution: float metres. Approximation: none in the rectangles (true rotated footprints); polygon
 * booleans snap to 0.1 mm. Tolerance: 1 mm (overlaps of 1 mm or less are not findings).
 *
 * Showcase 'nhf-6ft-extra-view-showcase': 72 x 22 x 38 in -> width 1.8288 m, depth 0.5588 m,
 * half sizes hw = 0.9144 m, hd = 0.2794 m. L shop: x 0..12.345, z 0..5.545 plus x 0..8.24, z 5.545..8.76.
 */
import { describe, expect, it } from 'vitest';
import { ItemNode } from '@pascal-app/core';
import { usageShapes } from '@pascal-app/core/usage-field';
import {
  AGENT_OPERATIONS,
  addColumn,
  addWallOpening,
  applySceneChanges,
} from '@pascal-app/core/agent-operations';
import shop from '../../app/renderer/pascal/l-shop.json';
import { seedProducts } from '../../src/catalog/index';
import { defaultConfig } from '../../src/rules/index';
import {
  fixtureFootprint,
  fixtureNode,
  registerRetailChecks,
  retailFindings as allRetailFindings,
  snapshotProduct,
} from '../../src/retail/index';


// The access rule (a fixture's front or back space covered) cuts across nearly every case here, where
// showcases are served from the rear; it has its own cases in test/retail/legacy-import.test.ts, so this
// file judges the other rules only.
const retailFindings = (...args: Parameters<typeof allRetailFindings>) =>
  allRetailFindings(...args).filter((f) => f.type !== 'retail_access_blocked');

const LEVEL = 'level_klt5zj8qlh3s0bx3';
const HW = 0.9144;
const HD = 0.2794;
const showcase = seedProducts.find((p) => p.id === 'nhf-6ft-extra-view-showcase')!;
const snap = snapshotProduct(showcase);
const SNAPS = [snap];

type Nodes = Record<string, any>;

function fixture(id: string, x: number, z: number, deg = 0) {
  const r = fixtureNode({ snapshot: snap, variantId: 'default', id, x, z, rotationDeg: deg });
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

const plainItem = (id: string, x: number, z: number) =>
  ItemNode.parse({
    id,
    position: [x, 0, z],
    asset: { id: 'box', category: 'test', name: id, thumbnail: '', src: 'asset://x', dimensions: [1, 1, 1] },
  });

function withDoor(nodes: Nodes): { nodes: Nodes; doorId: string } {
  const op = addWallOpening(nodes as never, { kind: 'door', wallId: 'wall_lshop1', t: 0.5, width: 0.9, height: 2.1 });
  const out = applySceneChanges(nodes as never, op.changes) as Nodes;
  const doorId = Object.values(out).find((n: any) => n.type === 'door')!.id as string;
  return { nodes: out, doorId };
}

function withColumn(nodes: Nodes): { nodes: Nodes; columnId: string } {
  const out = addColumn(nodes as never, { x: 5, z: 4, width: 0.4, depth: 0.4, crossSection: 'square' } as never, { activeLevelId: LEVEL });
  expect(out.result['ok'], JSON.stringify(out.result)).toBe(true);
  return { nodes: applySceneChanges(nodes as never, out.changes) as Nodes, columnId: out.result['columnId'] as string };
}

const types = (nodes: Nodes) => retailFindings(nodes as never, SNAPS).map((f) => f.type);

const sortCorners = (ring: readonly (readonly number[])[]) =>
  ring.map(([x, z]) => [Math.round(x! * 1e6), Math.round(z! * 1e6)]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);

describe('fixtureFootprint', () => {
  // Showcase at (3, 3) turned 30 degrees, t = pi/6 (cos 0.8660254, sin 0.5); three.js turn:
  // x' = x cos t + z sin t, z' = -x sin t + z cos t, then + (3, 3). Same as product-node.test.ts case 6.
  // Corner (-0.9144, -0.2794) -> (-0.791894 - 0.1397, 0.4572 - 0.241967) = (-0.931594, 0.215233) -> (2.068406, 3.215233).
  const hand = () => {
    const t = Math.PI / 6;
    return (hw: number, hd: number) =>
      [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => [3 + x! * Math.cos(t) + z! * Math.sin(t), 3 - x! * Math.sin(t) + z! * Math.cos(t)]);
  };

  it('equals the hand-rotated rectangle and the Usage Field prism', () => {
    const node = fixture('item_fp', 3, 3, 30);
    const ring = fixtureFootprint(node);
    expect(ring.length).toBe(4);
    const expected = hand()(HW, HD);
    expect(sortCorners(ring)).toEqual(sortCorners(expected));
    const nodes = shopWith(node);
    const prism = usageShapes(nodes as never).levels[0]!.prisms.find((p) => p.nodeId === 'item_fp')!;
    const outer = prism.outer as unknown as number[][];
    const usage = outer.length === 5 ? outer.slice(0, 4) : outer;
    expect(sortCorners(ring)).toEqual(sortCorners(usage));
  });

  it('insetM 0.001 shrinks each half size by 0.001', () => {
    const ring = fixtureFootprint(fixture('item_fp', 3, 3, 30), 0.001);
    expect(sortCorners(ring)).toEqual(sortCorners(hand()(HW - 0.001, HD - 0.001)));
  });
});

describe('retailFindings: a clean shop', () => {
  it('one well-placed showcase gives no finding', () => {
    expect(retailFindings(shopWith(fixture('item_a', 4, 4)) as never, SNAPS)).toEqual([]);
  });

  it('config is optional and defaultConfig gives the same answer', () => {
    const nodes = shopWith(fixture('item_a', 4, 4), fixture('item_b', 4, 4.2));
    expect(retailFindings(nodes as never, SNAPS)).toEqual(retailFindings(nodes as never, SNAPS, defaultConfig));
  });
});

describe('retailFindings: overlap', () => {
  const S45 = Math.SQRT1_2;
  // Both turned 45 degrees. B stands off A along their depth axis (sin 45, cos 45) = (S45, S45).
  // Gap = offset - 0.5588 (two half depths). Gap 0.10 -> offset 0.6588; overlap 0.10 -> 0.4588;
  // overlap 0.5 mm -> 0.5583; overlap 2 mm -> 0.5568.
  const pair = (offset: number) => shopWith(fixture('item_a', 5, 4, 45), fixture('item_b', 5 + offset * S45, 4 + offset * S45, 45));

  it('a true 0.10 m gap between turned fixtures is no overlap (Pascal AABBs would say overlap)', () => {
    expect(types(pair(0.6588))).toEqual([]);
  });

  it('a 0.10 m overlap is one retail_overlap naming both, sorted', () => {
    const f = retailFindings(pair(0.4588) as never, SNAPS);
    expect(f.map((x) => x.type)).toEqual(['retail_overlap']);
    expect(f[0]!.nodeIds).toEqual(['item_a', 'item_b']);
    expect(f[0]!.severity).toBe('warning');
    expect(f[0]!.message).toContain('item_a');
    expect(f[0]!.message).toContain('item_b');
  });

  it('an overlap of exactly 0.5 mm is none; 2 mm is one', () => {
    expect(types(pair(0.5583))).toEqual([]);
    expect(types(pair(0.5568))).toEqual(['retail_overlap']);
  });

  it('touching fixtures (unturned, 0 gap) are no overlap', () => {
    // B centre z = 4 + 2 x 0.2794 = 4.5588: A's front face z = 4.2794 meets B's back face z = 4.2794.
    expect(types(shopWith(fixture('item_a', 4, 4), fixture('item_b', 4, 4.5588)))).toEqual([]);
  });

  it('fixtures on different levels do not overlap', () => {
    const nodes = shopWith(fixture('item_a', 4, 4), fixture('item_b', 4, 4));
    nodes['level_other'] = { ...structuredClone(nodes[LEVEL]), id: 'level_other', children: ['item_b'] };
    nodes[LEVEL].children = nodes[LEVEL].children.filter((c: string) => c !== 'item_b');
    nodes['item_b'].parentId = 'level_other';
    expect(types(nodes)).not.toContain('retail_overlap');
  });
});

describe('retailFindings: outside the room', () => {
  it('unturned showcase at (9.0, 5.9) crosses the L notch', () => {
    // x 8.0856..9.9144, z 5.6206..6.1794; x beyond 8.24 is outside: 1.6744 x 0.5588 = 0.935 m2.
    const f = retailFindings(shopWith(fixture('item_a', 9.0, 5.9)) as never, SNAPS);
    expect(f.map((x) => x.type)).toEqual(['retail_outside_room']);
    expect(f[0]!.nodeIds).toEqual(['item_a']);
  });

  it('the same at (4, 4) is inside', () => {
    expect(types(shopWith(fixture('item_a', 4, 4)))).toEqual([]);
  });

  it('flush against wall 1 (centre z = 0.2794, back on z = 0) is inside', () => {
    expect(types(shopWith(fixture('item_a', 3, 0.2794)))).toEqual([]);
  });

  it('0.2 m through the wall (centre z = 0.0794, back on z = -0.2) is outside', () => {
    expect(types(shopWith(fixture('item_a', 3, 0.0794)))).toEqual(['retail_outside_room']);
  });
});

describe('retailFindings: column', () => {
  // Column 0.4 m square at (5, 4): x 4.8..5.2, z 3.8..4.2. Unturned showcase centred at x = c:
  // left face c - 0.9144. c = 5 + 0.2 + 0.9144 - 0.1 = 6.0144 -> face 5.1: 0.1 x 0.4 overlap.
  it('a 10 cm overlap is retail_column [fixture, column]', () => {
    const { nodes, columnId } = withColumn(shopWith(fixture('item_a', 5 + 0.2 + HW - 0.1, 4)));
    const f = retailFindings(nodes as never, SNAPS);
    expect(f.map((x) => x.type)).toEqual(['retail_column']);
    expect(f[0]!.nodeIds).toEqual(['item_a', columnId]);
    expect(f[0]!.severity).toBe('warning');
  });

  it('moved 1 cm clear (face at 5.21) is none', () => {
    const { nodes } = withColumn(shopWith(fixture('item_a', 5 + 0.2 + HW + 0.01, 4)));
    expect(types(nodes)).toEqual([]);
  });
});

describe('retailFindings: blocked door', () => {
  // Door 0.9 m wide at x = 6.1725 on z = 0, inward +z. Keep-out with defaultConfig: x 6.1725 +/- (0.45 + 0.455)
  // = 5.2675..7.0775, z 0..1.525.
  it('an unturned showcase centred at (6.1725, 1.0) is inside the depth: retail_blocked_door [fixture, door]', () => {
    const { nodes, doorId } = withDoor(shopWith(fixture('item_a', 6.1725, 1.0)));
    const f = retailFindings(nodes as never, SNAPS);
    expect(f.map((x) => x.type)).toEqual(['retail_blocked_door']);
    expect(f[0]!.nodeIds).toEqual(['item_a', doorId]);
    expect(f[0]!.severity).toBe('warning');
  });

  it('1 cm beyond the side pad (left face 7.0875 > 7.0775) is none', () => {
    const { nodes } = withDoor(shopWith(fixture('item_a', 6.1725 + 0.45 + 0.455 + HW + 0.01, 1.0)));
    expect(types(nodes)).toEqual([]);
  });

  it('1 cm beyond the depth (front face z 1.535 > 1.525) is none', () => {
    const { nodes } = withDoor(shopWith(fixture('item_a', 6.1725, 1.525 + HD + 0.01)));
    // Back face (the one facing the door) z = centre - 0.2794 = 1.535, 1 cm beyond the 1.525 depth.
    expect(types(nodes)).toEqual([]);
  });
});

describe('retailFindings: identity', () => {
  it('a revision not in the snapshots is retail_unknown_product', () => {
    const node = fixture('item_a', 4, 4);
    const stale = { ...node, metadata: { retail: { ...(node.metadata as any).retail, revision: '0000000000000000' } } };
    const f = retailFindings(shopWith(stale) as never, SNAPS);
    expect(f.map((x) => x.type)).toEqual(['retail_unknown_product']);
    expect(f[0]!.nodeIds).toEqual(['item_a']);
  });

  it('scale [1.05, 1, 1] is retail_size_edited', () => {
    const node = { ...fixture('item_a', 4, 4), scale: [1.05, 1, 1] as [number, number, number] };
    const f = retailFindings(shopWith(node) as never, SNAPS);
    expect(f.map((x) => x.type)).toEqual(['retail_size_edited']);
    expect(f[0]!.nodeIds).toEqual(['item_a']);
  });

  it('an item with no metadata.retail overlapping a fixture is not judged', () => {
    expect(types(shopWith(fixture('item_a', 4, 4), plainItem('item_plain', 4, 4)))).toEqual([]);
  });
});

describe('registerRetailChecks', () => {
  it('verify_scene lists the retail_overlap finding', () => {
    registerRetailChecks(() => SNAPS);
    const nodes = shopWith(fixture('item_a', 4, 4), fixture('item_b', 4, 4.2));
    const out = AGENT_OPERATIONS.verify_scene(nodes as never, {}, { activeLevelId: LEVEL });
    const issues = (out.result as any).issues as { type: string; nodeIds?: string[] }[];
    const hit = issues.find((i) => i.type === 'retail_overlap');
    expect(hit, JSON.stringify(issues.map((i) => i.type))).toBeDefined();
    expect(hit!.nodeIds).toEqual(['item_a', 'item_b']);
  });
});

describe('determinism', () => {
  it('the same nodes in another key order give identical output, sorted by type then nodeIds', () => {
    const { nodes } = withDoor(shopWith(fixture('item_b', 6.1725, 1.0), fixture('item_a', 6.1725, 1.2), fixture('item_c', 9.0, 5.9)));
    const reversed = Object.fromEntries(Object.entries(nodes).reverse());
    const a = retailFindings(nodes as never, SNAPS);
    expect(a.length).toBeGreaterThan(2);
    expect(retailFindings(reversed as never, SNAPS)).toEqual(a);
    const key = (f: { type: string; nodeIds: string[] }) => `${f.type}|${f.nodeIds.join(',')}`;
    expect(a.map(key)).toEqual([...a.map(key)].sort());
  });
});
