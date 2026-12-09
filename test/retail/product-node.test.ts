// Gate G1 of docs/plans/pascal-first-plan.md (decision 0009, decision 6): a catalog product becomes a
// native Pascal ItemNode, and Pascal's own systems (store, history, Usage Field, Layout Clearance)
// read it. Expected values are worked out by hand in the comments.
import { beforeEach, describe, expect, it } from 'vitest';
import { ItemNode } from '@pascal-app/core';
import useScene, { getSceneDocument } from '@pascal-app/core/store';
import { usageShapes } from '@pascal-app/core/usage-field';
import { findItemItemCollisions } from '@pascal-app/core/agent-operations';
import { floorItemFit } from '@pascal-app/core/building';
import shop from '../../app/renderer/pascal/l-shop.json';
import { seedProducts } from '../../src/catalog/index';
import {
  fixtureNode,
  fixtureRefOf,
  fixtureSizeProblem,
  productRevision,
  snapshotProduct,
} from '../../src/retail/index';

const LEVEL = 'level_klt5zj8qlh3s0bx3';
const SHOWCASE_ID = 'nhf-6ft-extra-view-showcase';
const showcase = seedProducts.find((p) => p.id === SHOWCASE_ID)!;
const snap = snapshotProduct(showcase);
const args = (id: string, x = 3, z = 3, rotationDeg = 0) => ({ snapshot: snap, variantId: 'default', id, x, z, rotationDeg });

function build(id: string, x = 3, z = 3, rotationDeg = 0) {
  const r = fixtureNode(args(id, x, z, rotationDeg));
  if (!r.ok) throw new Error(`fixtureNode failed: ${r.code}`);
  return r.node;
}

function resetStore() {
  useScene.getState().setScene(structuredClone(shop.nodes) as never, [...shop.rootNodeIds] as never);
  useScene.temporal.getState().clear();
}

describe('fixtureNode: exact size', () => {
  it('showcase 72 x 22 x 38 in -> [1.8288, 0.9652, 0.5588] m ([w, h, d])', () => {
    // 72 in = 1828.8 mm, 38 in = 965.2 mm, 22 in = 558.8 mm.
    const node = build('item_showcase_a');
    const dims = node.asset.dimensions!;
    const expected = [1.8288, 0.9652, 0.5588];
    expected.forEach((v, i) => expect(Math.abs(dims[i]! - v)).toBeLessThan(1e-9));
    expect(node.asset.category).toBe('showcase');
    expect(node.name).toBe(showcase.name);
    expect(node.position).toEqual([3, 0, 3]);
    expect(node.scale).toEqual([1, 1, 1]);
    expect(ItemNode.parse(node)).toBeTruthy();
  });

  it('every seed variant with a known size keeps its integer micrometre value', () => {
    let checked = 0;
    for (const p of seedProducts) {
      const s = snapshotProduct(p);
      for (const v of p.variants) {
        if (v.widthUm === null || v.depthUm === null || v.heightUm === null) continue;
        const r = fixtureNode({ snapshot: s, variantId: v.id, id: 'item_seedcheck', x: 0, z: 0, rotationDeg: 0 });
        expect(r.ok, `${p.id}/${v.id}`).toBe(true);
        if (!r.ok) continue;
        const d = r.node.asset.dimensions!;
        expect([Math.round(d[0]! * 1e6), Math.round(d[1]! * 1e6), Math.round(d[2]! * 1e6)], `${p.id}/${v.id}`).toEqual([v.widthUm, v.heightUm, v.depthUm]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('fixtureNode: refusals', () => {
  it('a product with an unknown size is refused with unknown-size', () => {
    const unknown = seedProducts.find((p) => p.variants.some((v) => v.widthUm === null || v.depthUm === null || v.heightUm === null));
    expect(unknown, 'the seed has at least one unknown-size product').toBeDefined();
    const v = unknown!.variants.find((x) => x.widthUm === null || x.depthUm === null || x.heightUm === null)!;
    const r = fixtureNode({ snapshot: snapshotProduct(unknown!), variantId: v.id, id: 'item_u', x: 0, z: 0, rotationDeg: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('unknown-size');
      expect(r.message.length).toBeGreaterThan(0);
    }
  });

  it('a nonexistent variant is refused with unknown-variant', () => {
    const r = fixtureNode({ ...args('item_v'), variantId: 'no-such-variant' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('unknown-variant');
  });
});

describe('determinism', () => {
  it('same args give deep-equal nodes', () => {
    expect(fixtureNode(args('item_d'))).toEqual(fixtureNode(args('item_d')));
  });

  it('productRevision is 16 lowercase hex chars and independent of key order', () => {
    const rev = productRevision(showcase);
    expect(rev).toMatch(/^[0-9a-f]{16}$/);
    const reordered = Object.fromEntries(Object.entries(showcase).reverse()) as typeof showcase;
    expect(productRevision(reordered)).toBe(rev);
    expect(productRevision(structuredClone(showcase))).toBe(rev);
  });

  it('productRevision changes when priceCents or a widthUm changes', () => {
    const rev = productRevision(showcase);
    expect(productRevision({ ...showcase, priceCents: 70001 })).not.toBe(rev);
    const wider = { ...showcase, variants: [{ ...showcase.variants[0]!, widthUm: showcase.variants[0]!.widthUm! + 1 }] };
    expect(productRevision(wider)).not.toBe(rev);
  });
});

describe('a catalog edit never changes a saved project', () => {
  it('the snapshot is a deep copy', () => {
    const live = structuredClone(showcase);
    const s = snapshotProduct(live);
    const before = structuredClone(s);
    const nodeBefore = fixtureNode({ snapshot: s, variantId: 'default', id: 'item_c', x: 1, z: 1, rotationDeg: 0 });
    live.priceCents = 1;
    live.variants[0]!.widthUm = 1;
    expect(s).toEqual(before);
    expect(s.product.priceCents).toBe(70000);
    expect(fixtureNode({ snapshot: s, variantId: 'default', id: 'item_c', x: 1, z: 1, rotationDeg: 0 })).toEqual(nodeBefore);
    expect(s.revision).toBe(productRevision(showcase));
  });
});

describe('Pascal store', () => {
  beforeEach(resetStore);

  it('create is one history step; undo removes it; redo restores it with metadata.retail', () => {
    const node = build('item_store_a');
    expect(useScene.temporal.getState().pastStates.length).toBe(0);
    useScene.getState().createNode(node, LEVEL as never);
    expect(useScene.temporal.getState().pastStates.length).toBe(1);
    expect(useScene.getState().nodes['item_store_a' as never]).toBeDefined();
    useScene.temporal.getState().undo();
    expect(useScene.getState().nodes['item_store_a' as never]).toBeUndefined();
    useScene.temporal.getState().redo();
    const back = useScene.getState().nodes['item_store_a' as never];
    expect(back).toBeDefined();
    expect(fixtureRefOf(back)).toEqual({ productId: SHOWCASE_ID, variantId: 'default', revision: snap.revision });
  });

  it('save and load round-trips the reference and is byte-identical', () => {
    useScene.getState().createNode(build('item_store_b'), LEVEL as never);
    const first = JSON.stringify(getSceneDocument());
    const doc = JSON.parse(first);
    resetStore();
    useScene.getState().setScene(doc.nodes, doc.rootNodeIds);
    expect(fixtureRefOf(useScene.getState().nodes['item_store_b' as never])).toEqual({ productId: SHOWCASE_ID, variantId: 'default', revision: snap.revision });
    expect(JSON.stringify(getSceneDocument())).toBe(first);
  });

  it('fixtureRefOf is null for a non-fixture', () => {
    expect(fixtureRefOf(useScene.getState().nodes['wall_lshop1' as never])).toBeNull();
    expect(fixtureRefOf(undefined)).toBeNull();
  });
});

describe('Usage Field reads the fixture', () => {
  beforeEach(resetStore);

  it('showcase at (3, 3), 30 deg -> the hand-rotated rectangle, 0.9652 m tall', () => {
    useScene.getState().createNode(build('item_uf', 3, 3, 30), LEVEL as never);
    const shapes = usageShapes(useScene.getState().nodes as never);
    const prism = shapes.levels[0]!.prisms.find((p) => p.nodeId === 'item_uf');
    expect(prism, 'a prism for the fixture').toBeDefined();
    expect(prism!.kind).toBe('item');
    expect(Math.abs(prism!.z1 - prism!.z0 - 0.9652)).toBeLessThan(1e-9);
    // Pascal's turn: x' = x cos t + z sin t, z' = -x sin t + z cos t, t = pi/6 (cos = 0.8660254, sin = 0.5).
    // Corner (-0.9144, -0.2794) -> (-0.931594, 0.215233) + (3, 3) = (2.068406, 3.215233).
    const t = Math.PI / 6;
    const hw = 1.8288 / 2;
    const hd = 0.5588 / 2;
    const expected = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => [
      3 + x! * Math.cos(t) + z! * Math.sin(t),
      3 - x! * Math.sin(t) + z! * Math.cos(t),
    ]);
    expect(expected[0]![0]).toBeCloseTo(2.068406, 6);
    expect(expected[0]![1]).toBeCloseTo(3.215233, 6);
    const outer = prism!.outer as unknown as number[][];
    const ring = outer.length === 5 ? outer.slice(0, 4) : outer;
    expect(ring.length).toBe(4);
    for (const [ex, ez] of expected) {
      expect(ring.some(([x, z]) => Math.abs(x! - ex!) < 1e-6 && Math.abs(z! - ez!) < 1e-6), `corner ${ex},${ez}`).toBe(true);
    }
  });
});

describe('Layout Clearance reads the fixture', () => {
  beforeEach(resetStore);

  it('two showcases at the same spot collide', () => {
    useScene.getState().createNode(build('item_cl_a'), LEVEL as never);
    useScene.getState().createNode(build('item_cl_b'), LEVEL as never);
    const hits = findItemItemCollisions({ nodes: Object.values(useScene.getState().nodes) as never });
    expect(hits.some((h) => [h.aId, h.bId].sort().join() === 'item_cl_a,item_cl_b')).toBe(true);
  });

  it('one showcase at (3, 3) fits the L-shop', () => {
    const node = build('item_fit');
    const misfit = floorItemFit(useScene.getState().nodes as never, { levelId: LEVEL, x: 3, z: 3, rotationDeg: 0, dimensions: node.asset.dimensions });
    expect(misfit).toBeNull();
  });
});

describe('fixtureSizeProblem', () => {
  it('a fresh node has none', () => {
    expect(fixtureSizeProblem(build('item_p'), [snap])).toBeNull();
  });

  it('a scaled node is size-edited', () => {
    const n = { ...build('item_p'), scale: [1.1, 1, 1] as [number, number, number] };
    expect(fixtureSizeProblem(n, [snap])?.code).toBe('size-edited');
  });

  it('changed dimensions are size-edited', () => {
    const n = build('item_p');
    const d = n.asset.dimensions!;
    const edited = { ...n, asset: { ...n.asset, dimensions: [d[0]! + 0.001, d[1]!, d[2]!] as [number, number, number] } };
    expect(fixtureSizeProblem(edited, [snap])?.code).toBe('size-edited');
  });

  it('no matching snapshot is unknown-product', () => {
    expect(fixtureSizeProblem(build('item_p'), [])?.code).toBe('unknown-product');
  });
});
