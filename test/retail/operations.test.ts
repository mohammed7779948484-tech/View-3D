/**
 * Plan step 2.3 (docs/plans/pascal-first-plan.md): retail operations as Pascal agent operations
 * (gate G6 shape). Operations plan `{ result, changes }`; the host applies `changes` (one undo step);
 * refusals throw AgentRefusal with a code. Every expected value is worked out by hand beside it.
 *
 * Products: 'nhf-s-1' (wall) 48 x 20 in -> width 1.2192 m, depth 0.508 m, half depth 0.254 m.
 * 'nhf-6ft-extra-view-showcase' (freestanding) 72 in wide -> width 1.8288 m.
 * L shop walls have Pascal's default thickness 0.1 m, so a wall's face lies 0.05 m from its centre line.
 * Wall 1 runs along +x at z = 0 (interior side z > 0); wall 6 runs at x = 0 from z 8.76 to 0.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import useScene, { getSceneDocument } from '@pascal-app/core/store';
import { isAgentRefusal } from '@pascal-app/core/agent-tools';
import shop from '../../app/renderer/pascal/l-shop.json';
import { seedProducts } from '../../src/catalog/index';
import type { Product } from '../../src/core/index';
import { projectSnapshots, retailOperations, snapOnDrop } from '../../src/retail/index';

const LEVEL = 'level_klt5zj8qlh3s0bx3';
const SITE = 'site_sgqqe7drm9fzwgnh';
const ctx = { activeLevelId: LEVEL };
const WALL_UNIT = 'nhf-s-1';
const SHOWCASE = 'nhf-6ft-extra-view-showcase';
const product = (id: string) => seedProducts.find((p) => p.id === id)!;

let catalog: Product[];
let ops: ReturnType<typeof retailOperations>;
const nodes = () => useScene.getState().nodes as any;
const past = () => useScene.temporal.getState().pastStates.length;

/** Plan one operation against the current store and apply its changes (one undo step). */
function run<K extends keyof typeof ops>(name: K, input: Parameters<(typeof ops)[K]>[1]): any {
  const out = (ops[name] as any)(nodes(), input, ctx);
  useScene.getState().applyNodeChanges(out.changes as never);
  return out.result;
}
const place = (productId: string, x: number, z: number, extra: object = {}) =>
  run('place_fixture', { productId, variantId: 'default', x, z, ...extra });
const turns = (rad: number) => ((((Math.round((rad * 180) / Math.PI * 1e6) / 1e6) % 360) + 360) % 360);

function refusal(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(isAgentRefusal(e)).toBe(true);
    return (e as { code: string }).code;
  }
  throw new Error('expected a refusal');
}

beforeEach(() => {
  catalog = structuredClone(seedProducts) as Product[];
  ops = retailOperations(() => catalog);
  useScene.getState().setScene(structuredClone(shop.nodes) as never, [...shop.rootNodeIds] as never);
  useScene.temporal.getState().clear();
});

describe('place_fixture', () => {
  it('creates a fixture node with id item_fx1 on the active level and writes the snapshot once', () => {
    const result = place(SHOWCASE, 4, 2);
    expect(result.ok).toBe(true);
    expect(result.id).toBe('item_fx1');
    const n = nodes().item_fx1;
    expect(n.parentId).toBe(LEVEL);
    expect(n.position).toEqual([4, 0, 2]);
    expect(n.metadata.retail.productId).toBe(SHOWCASE);
    expect(nodes()[LEVEL].children).toContain('item_fx1');
    const snaps = projectSnapshots(nodes());
    expect(snaps).toHaveLength(1);
    expect(snaps[0]!.productId).toBe(SHOWCASE);
    expect(snaps[0]!.product).toEqual(product(SHOWCASE));
    expect(past()).toBe(1);
  });

  it('placing the same product twice writes its snapshot once; ids are item_fx1, item_fx2', () => {
    place(SHOWCASE, 4, 2);
    const second = place(SHOWCASE, 9, 2);
    expect(second.id).toBe('item_fx2');
    expect(projectSnapshots(nodes())).toHaveLength(1);
    expect(nodes().item_fx2).toBeDefined();
  });

  it('with item_fx1 deleted, the next placement reuses item_fx1 (smallest unused n)', () => {
    place(SHOWCASE, 4, 2);
    place(SHOWCASE, 9, 2);
    run('delete_fixture', { id: 'item_fx1' });
    expect(place(SHOWCASE, 6, 2).id).toBe('item_fx1');
    expect(nodes().item_fx2).toBeDefined();
  });

  it('refuses an unknown product, an unknown variant and an unknown size, leaving the store unchanged', () => {
    const before = JSON.stringify(getSceneDocument());
    expect(refusal(() => ops.place_fixture(nodes(), { productId: 'nope', variantId: 'default', x: 1, z: 1 }, ctx))).toBe('unknown_product');
    expect(refusal(() => ops.place_fixture(nodes(), { productId: SHOWCASE, variantId: 'nope', x: 1, z: 1 }, ctx))).toBe('unknown_variant');
    const unknown = seedProducts.find((p) => p.variants.some((v) => v.widthUm === null))!;
    expect(refusal(() => ops.place_fixture(nodes(), { productId: unknown.id, variantId: unknown.variants.find((v) => v.widthUm === null)!.id, x: 1, z: 1 }, ctx))).toBe('unknown_size');
    expect(JSON.stringify(getSceneDocument())).toBe(before);
    expect(past()).toBe(0);
  });

  it('a wall unit at (3, 0.4): back at 0.4 - 0.254 = 0.146, 0.096 m from wall 1 face (z 0.05): snaps to z = 0.05 + 0.254 = 0.304, rotation 0, x 3', () => {
    const { id } = place(WALL_UNIT, 3, 0.4);
    const n = nodes()[id];
    expect(n.position[0]).toBeCloseTo(3, 9);
    expect(n.position[2]).toBeCloseTo(0.304, 9);
    expect(turns(n.rotation[1])).toBeCloseTo(0, 6);
  });

  it('a wall unit at (0.3, 4) snaps to wall 6: front +x (theta pi/2), x = 0.05 + 0.254 = 0.304, z 4', () => {
    const { id } = place(WALL_UNIT, 0.3, 4);
    const n = nodes()[id];
    expect(n.position[0]).toBeCloseTo(0.304, 9);
    expect(n.position[2]).toBeCloseTo(4, 9);
    expect(n.rotation[1]).toBeCloseTo(Math.PI / 2, 9);
  });

  it('a wall unit at (3, 1.0): back 0.746 m from the face (> 0.3): placed as asked', () => {
    const { id } = place(WALL_UNIT, 3, 1.0, { rotationDeg: 90 });
    const n = nodes()[id];
    expect(n.position).toEqual([3, 0, 1]);
    expect(n.rotation[1]).toBeCloseTo(Math.PI / 2, 9);
  });

  it('a freestanding product never snaps, even against a wall', () => {
    const { id } = place(SHOWCASE, 3, 0.4);
    expect(nodes()[id].position).toEqual([3, 0, 0.4]);
    expect(nodes()[id].rotation[1]).toBe(0);
  });

  it('is deterministic: the same call on the same scene gives the same changes', () => {
    const input = { productId: WALL_UNIT, variantId: 'default', x: 3, z: 0.4 };
    const a = JSON.stringify(ops.place_fixture(nodes(), input, ctx));
    expect(JSON.stringify(ops.place_fixture(nodes(), input, ctx))).toBe(a);
  });

  it('returns the findings that name the new fixture: a second showcase on the first overlaps it', () => {
    place(SHOWCASE, 4, 2);
    const result = place(SHOWCASE, 4, 2);
    const overlap = result.findings.find((f: any) => f.type === 'retail_overlap');
    expect(overlap).toBeDefined();
    expect(overlap.nodeIds).toContain(result.id);
  });
});

describe('move_fixture', () => {
  it('moves a fixture to (x, z), one undo step', () => {
    const { id } = place(SHOWCASE, 4, 2);
    const base = past();
    run('move_fixture', { id, x: 7, z: 3 });
    expect(nodes()[id].position).toEqual([7, 0, 3]);
    expect(past()).toBe(base + 1);
    useScene.temporal.getState().undo();
    expect(nodes()[id].position).toEqual([4, 0, 2]);
  });

  it('a wall unit moved to (5, 0.35) snaps to z = 0.304, rotation 0', () => {
    const { id } = place(WALL_UNIT, 3, 3);
    run('move_fixture', { id, x: 5, z: 0.35 });
    expect(nodes()[id].position[0]).toBeCloseTo(5, 9);
    expect(nodes()[id].position[2]).toBeCloseTo(0.304, 9);
    expect(turns(nodes()[id].rotation[1])).toBeCloseTo(0, 6);
  });

  it('refuses a missing node and a node that is not a fixture', () => {
    expect(refusal(() => ops.move_fixture(nodes(), { id: 'item_none', x: 1, z: 1 }, ctx))).toBe('not_a_fixture');
    expect(refusal(() => ops.move_fixture(nodes(), { id: 'wall_lshop1', x: 1, z: 1 }, ctx))).toBe('not_a_fixture');
  });
});

describe('rotate_fixture', () => {
  it('turns quarter by quarter counter-clockwise 0 -> 90 -> 180 -> 270 -> 0 near wall 1', () => {
    const { id } = place(SHOWCASE, 4, 2);
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      run('rotate_fixture', { id });
      seen.push(turns(nodes()[id].rotation[1]));
    }
    expect(seen.map((d) => Math.round(d))).toEqual([90, 180, 270, 0]);
    expect(nodes()[id].position).toEqual([4, 0, 2]);
  });

  it('from 30 degrees the next quarter turn is 90', () => {
    const { id } = place(SHOWCASE, 4, 2, { rotationDeg: 30 });
    run('rotate_fixture', { id });
    expect(turns(nodes()[id].rotation[1])).toBeCloseTo(90, 6);
  });

  it('is one undo step per turn', () => {
    const { id } = place(SHOWCASE, 4, 2);
    const base = past();
    run('rotate_fixture', { id });
    expect(past()).toBe(base + 1);
  });

  it('refuses a node that is not a fixture', () => {
    expect(refusal(() => ops.rotate_fixture(nodes(), { id: 'wall_lshop1' }, ctx))).toBe('not_a_fixture');
  });
});

describe('duplicate_fixture', () => {
  it('copies beside the original by its width along local +x: (4, 4) theta 0 -> (4 + 1.8288, 4)', () => {
    const { id } = place(SHOWCASE, 4, 4);
    const out = run('duplicate_fixture', { id });
    expect(out.id).toBe('item_fx2');
    const copy = nodes().item_fx2;
    expect(copy.position[0]).toBeCloseTo(5.8288, 9);
    expect(copy.position[2]).toBeCloseTo(4, 9);
    expect(copy.metadata.retail).toEqual(nodes()[id].metadata.retail);
    expect(projectSnapshots(nodes())).toHaveLength(1);
  });

  it('turned 90 degrees, local +x is (cos, -sin) = (0, -1): copy at (4, 4 - 1.8288)', () => {
    const { id } = place(SHOWCASE, 4, 4, { rotationDeg: 90 });
    run('duplicate_fixture', { id });
    expect(nodes().item_fx2.position[0]).toBeCloseTo(4, 9);
    expect(nodes().item_fx2.position[2]).toBeCloseTo(4 - 1.8288, 9);
  });

  it('refuses a node that is not a fixture', () => {
    expect(refusal(() => ops.duplicate_fixture(nodes(), { id: 'item_none' }, ctx))).toBe('not_a_fixture');
  });
});

describe('delete_fixture', () => {
  it('removes the fixture, one undo step, and undo brings it back', () => {
    const { id } = place(SHOWCASE, 4, 2);
    const base = past();
    run('delete_fixture', { id });
    expect(nodes()[id]).toBeUndefined();
    expect(nodes()[LEVEL].children).not.toContain(id);
    expect(past()).toBe(base + 1);
    useScene.temporal.getState().undo();
    expect(nodes()[id]).toBeDefined();
  });

  it('refuses a node that is not a fixture', () => {
    expect(refusal(() => ops.delete_fixture(nodes(), { id: 'wall_lshop1' }, ctx))).toBe('not_a_fixture');
  });
});

describe('project snapshots', () => {
  it('projectSnapshots is [] for a scene with none', () => {
    expect(projectSnapshots(nodes())).toEqual([]);
  });

  it('placing writes the snapshot to the site node metadata.retail.products, in the same undo step', () => {
    place(SHOWCASE, 4, 2);
    expect(past()).toBe(1);
    expect(nodes()[SITE].metadata.retail.products).toHaveLength(1);
    useScene.temporal.getState().undo();
    expect(projectSnapshots(nodes())).toEqual([]);
    expect(nodes().item_fx1).toBeUndefined();
  });

  it('survives save and reload', () => {
    place(SHOWCASE, 4, 2);
    place(WALL_UNIT, 3, 0.4);
    const before = projectSnapshots(nodes());
    const doc = JSON.parse(JSON.stringify(getSceneDocument()));
    useScene.getState().setScene(doc.nodes, doc.rootNodeIds);
    expect(projectSnapshots(nodes())).toEqual(before);
    expect(before).toHaveLength(2);
  });

  it('a catalog edit after placing does not change the project snapshot', () => {
    place(SHOWCASE, 4, 2);
    const stored = structuredClone(projectSnapshots(nodes()));
    catalog = catalog.map((p) => (p.id === SHOWCASE ? { ...p, priceCents: 1 } : p));
    expect(projectSnapshots(nodes())).toEqual(stored);
    expect(projectSnapshots(nodes())[0]!.product.priceCents).toBe(product(SHOWCASE).priceCents);
  });
});

describe('snapOnDrop', () => {
  // A drop is a direct node update (the editor's move tool). The unit's back must end flush on the wall face.
  const drop = (id: string, data: object) => useScene.getState().updateNode(id as never, data as never);

  it('a wall unit dropped at (5, 0.35): back 0.35 - 0.254 = 0.096 m from wall 1 face (z 0.05), snaps to z = 0.05 + 0.254 = 0.304, x 5, y 0, theta 0', () => {
    const { id } = place(WALL_UNIT, 3, 0.4); // lands at z 0.304 (0.4 - 0.254 = 0.146, 0.096 from the face)
    expect(id).toBe('item_fx1');
    drop(id, { position: [5, 0, 0.35] });
    const got = snapOnDrop(nodes(), id);
    expect(got).not.toBeNull();
    expect(got!.position[0]).toBeCloseTo(5, 9);
    expect(got!.position[1]).toBe(0);
    expect(got!.position[2]).toBeCloseTo(0.304, 9);
    expect(got!.rotation[0]).toBe(0);
    expect(got!.rotation[1]).toBeCloseTo(0, 9);
    expect(got!.rotation[2]).toBe(0);
  });

  it('a wall unit dropped at (0.3, 4) turned 0: back 0.3 - 0.254 = 0.046 m from wall 6 face (face x 0.05, within 0.3): snaps to x = 0.304, z 4, theta pi/2', () => {
    const { id } = place(WALL_UNIT, 3, 0.4);
    drop(id, { position: [0.3, 0, 4], rotation: [0, 0, 0] });
    const got = snapOnDrop(nodes(), id);
    expect(got).not.toBeNull();
    expect(got!.position[0]).toBeCloseTo(0.304, 9);
    expect(got!.position[1]).toBe(0);
    expect(got!.position[2]).toBeCloseTo(4, 9);
    expect(got!.rotation[1]).toBeCloseTo(Math.PI / 2, 9);
  });

  it('a unit already flush (right after place_fixture, z 0.304 = 0.05 + 0.254) gives null', () => {
    const { id } = place(WALL_UNIT, 3, 0.4);
    expect(snapOnDrop(nodes(), id)).toBeNull();
  });

  it('a unit dropped at (5, 0, 3): back 3 - 0.254 = 2.746 m from wall 1 face, far beyond wallSnapDistanceUm (0.3 m) from every wall: null', () => {
    const { id } = place(WALL_UNIT, 3, 0.4);
    drop(id, { position: [5, 0, 3] });
    expect(snapOnDrop(nodes(), id)).toBeNull();
  });

  it('a freestanding product next to a wall never snaps: null', () => {
    const { id } = place(SHOWCASE, 3, 0.4);
    drop(id, { position: [5, 0, 0.35] });
    expect(snapOnDrop(nodes(), id)).toBeNull();
  });

  it('a wall id and a missing id give null', () => {
    place(WALL_UNIT, 3, 0.4);
    expect(snapOnDrop(nodes(), 'wall_lshop1')).toBeNull();
    expect(snapOnDrop(nodes(), 'item_none')).toBeNull();
  });
});
