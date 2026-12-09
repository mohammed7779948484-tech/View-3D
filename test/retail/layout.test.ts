/**
 * Plan step 2.4 (docs/plans/pascal-first-plan.md, gates G4 and G9; decision 0009 decision 7): the retail
 * layout runs on the Pascal scene. The room is read from the scene, an option comes back as scene
 * changes touching fixtures only (one undo step), and a stale proposal is refused.
 *
 * Frame (hand-derived, see legacy-import.test.ts): legacy (x, y) um <-> plan (x / 1e6, -y / 1e6) m;
 * legacy rotation a <-> Pascal a + 180 degrees. Plan z flips y, so a counter-clockwise legacy outline is
 * the REVERSED plan polygon.
 *
 * L shop (app/renderer/pascal/l-shop.json): zone polygon (m) (0,0) (12.345,0) (12.345,5.545) (8.24,5.545)
 * (8.24,8.76) (0,8.76); walls centred, 0.1 m thick, so every face is 0.05 m from the centre line and the
 * room's inside is the polygon pulled in by 0.05 m: (0.05,0.05) (12.295,0.05) (12.295,5.495) (8.19,5.495)
 * (8.19,8.71) (0.05,8.71). In legacy um (y = -z) and counter-clockwise (plan order reversed):
 * see `lShopInside` below.
 *
 * Tolerances: 1 um on legacy room values, 1e-6 m on positions, 1e-9 rad on rotation.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import useScene from '@pascal-app/core/store';
import { applySceneChanges } from '@pascal-app/core/agent-operations';
import { isAgentRefusal } from '@pascal-app/core/agent-tools';
import shop from '../../app/renderer/pascal/l-shop.json';
import { autoLayout } from '../../src/layout/index';
import type { LayoutRequest } from '../../src/layout/index';
import type { Product } from '../../src/core/index';
import { defaultConfig } from '../../src/rules/index';
import { importLegacyDocument, layoutKey, projectSnapshots, retailFindings, retailLayout, retailOperations, roomFromScene, walkingFindings } from '../../src/retail/index';
import { lShapeWithColumn } from '../fixtures/rooms';
import { testProducts, testShowcase } from '../fixtures/products';
import { angledEntrance, scenarios, wallsFull } from './../layout/scenarios';
import { makeDoc } from '../rules/helpers';

type Nodes = Record<string, any>;
type Vec = [number, number];
const SHOP_LEVEL = 'level_klt5zj8qlh3s0bx3';
const um = (v: number): number => Math.round(v * 1e6);

const refItems = (r: LayoutRequest) => r.items.map((i) => ({ productId: i.product.id, variantId: i.variantId, quantity: i.quantity }));
const catalogOf = (r: LayoutRequest): Product[] => [...new Map(r.items.map((i) => [i.product.id, i.product])).values()];
/** The scene of a request's empty room (no placements); the products are NOT kept in it. */
const emptyScene = (r: LayoutRequest): Nodes => importLegacyDocument(makeDoc(r.room, [], [])).nodes as Nodes;
const fixturesOf = (nodes: Nodes) => Object.values(nodes).filter((n) => n.type === 'item' && n.metadata?.retail?.productId);
const layout = (nodes: Nodes, r: LayoutRequest) => retailLayout(nodes as never, refItems(r), catalogOf(r)) as any;

function refusalCode(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(isAgentRefusal(e)).toBe(true);
    return (e as { code: string }).code;
  }
  throw new Error('expected a refusal');
}

/** Index shift k with got[(i + k) % n] equal to want[i] within 1 um, or -1. */
function cyclicShift(got: { x: number; y: number }[], want: { x: number; y: number }[]): number {
  if (got.length !== want.length) return -1;
  for (let k = 0; k < got.length; k++)
    if (want.every((p, i) => Math.abs(got[(i + k) % got.length]!.x - p.x) <= 1 && Math.abs(got[(i + k) % got.length]!.y - p.y) <= 1)) return k;
  return -1;
}
const sameSet = (a: { x: number; y: number }[], b: { x: number; y: number }[]): boolean =>
  a.length === b.length && b.every((p) => a.some((q) => Math.abs(q.x - p.x) <= 1 && Math.abs(q.y - p.y) <= 1));

describe('roomFromScene', () => {
  it('reads the imported lShapeWithColumn back as the legacy room (outline, openings, column, ceiling)', () => {
    const nodes = importLegacyDocument(makeDoc(lShapeWithColumn, [], [])).nodes as Nodes;
    const got = roomFromScene(nodes as never);
    expect(got.ok).toBe(true);
    if (!got.ok) return;
    const k = cyclicShift(got.room.outline, lShapeWithColumn.outline);
    expect(k, `outline ${JSON.stringify(got.room.outline)}`).toBeGreaterThanOrEqual(0);
    expect(got.room.ceilingHeightUm).toBe(3_000_000);
    expect(got.room.openings).toHaveLength(2);
    for (const want of lShapeWithColumn.openings) {
      const o = got.room.openings.find((x) => x.kind === want.kind)!;
      expect(o.wallIndex).toBe((want.wallIndex + k) % 6);
      expect(Math.abs(o.offsetUm - want.offsetUm)).toBeLessThanOrEqual(1);
      expect(Math.abs(o.widthUm - want.widthUm)).toBeLessThanOrEqual(1);
      expect(Math.abs(o.heightUm - want.heightUm)).toBeLessThanOrEqual(1);
      expect(Math.abs(o.sillHeightUm - want.sillHeightUm)).toBeLessThanOrEqual(1);
      expect(o.door).toEqual(want.door);
    }
    // entrance: wall 0, offset 4 m, width 1 m, 2.1 m high, sill 0, swing in, hinge start, entrance.
    expect(lShapeWithColumn.openings[0]!.door).toEqual({ isEntrance: true, swing: 'in', hinge: 'start' });
    expect(got.room.columns).toHaveLength(1);
    expect(sameSet(got.room.columns[0]!.outline, lShapeWithColumn.columns[0]!.outline)).toBe(true);
  });

  it('reads the plain L shop as the zone polygon pulled in by 0.05 m, counter-clockwise in the legacy frame', () => {
    const got = roomFromScene(shop.nodes as never, SHOP_LEVEL);
    expect(got.ok).toBe(true);
    if (!got.ok) return;
    // plan inside corners (m) reversed, y = -z, in um.
    const lShopInside = [
      { x: 50_000, y: -8_710_000 },
      { x: 8_190_000, y: -8_710_000 },
      { x: 8_190_000, y: -5_495_000 },
      { x: 12_295_000, y: -5_495_000 },
      { x: 12_295_000, y: -50_000 },
      { x: 50_000, y: -50_000 },
    ];
    // Hand check of orientation: (50000,-50000) -> (12295000,-50000) -> (12295000,-5495000) goes right then DOWN
    // in legacy y, which is clockwise, so the counter-clockwise order is the reverse of that walk.
    const ccw = [
      { x: 50_000, y: -50_000 },
      { x: 50_000, y: -8_710_000 },
      { x: 8_190_000, y: -8_710_000 },
      { x: 8_190_000, y: -5_495_000 },
      { x: 12_295_000, y: -5_495_000 },
      { x: 12_295_000, y: -50_000 },
    ].reverse();
    expect(sameSet(lShopInside, ccw)).toBe(true);
    // The legacy y of a plan point is -z; counter-clockwise has positive shoelace area.
    const o = got.room.outline;
    let area2 = 0;
    for (let i = 0; i < o.length; i++) area2 += o[i]!.x * o[(i + 1) % o.length]!.y - o[(i + 1) % o.length]!.x * o[i]!.y;
    expect(area2).toBeGreaterThan(0);
    expect(cyclicShift(o, lShopInside) >= 0 || cyclicShift(o, [...lShopInside].reverse()) >= 0).toBe(true);
    expect(sameSet(o, lShopInside)).toBe(true);
  });

  it("answers 'several_rooms' for two room zones on the level and 'no_room' for none", () => {
    const nodes = importLegacyDocument(makeDoc(lShapeWithColumn, [], [])).nodes as Nodes;
    const two: Nodes = structuredClone(nodes);
    two.zone_second = { ...structuredClone(two.zone_v3d), id: 'zone_second' };
    two.level_v3d.children = [...two.level_v3d.children, 'zone_second'];
    const a = roomFromScene(two as never);
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.code).toBe('several_rooms');
    const none: Nodes = structuredClone(nodes);
    delete none.zone_v3d;
    none.level_v3d.children = none.level_v3d.children.filter((c: string) => c !== 'zone_v3d');
    const b = roomFromScene(none as never);
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.code).toBe('no_room');
  });
});

describe('retailLayout: the scene engine agrees with autoLayout under the frame rule', () => {
  it.each([...scenarios, angledEntrance, wallsFull].map((r) => [r.id, r] as const))('%s', (_id, request) => {
    const nodes = emptyScene(request);
    const out = layout(nodes, request);
    expect(out.ok, JSON.stringify(out)).toBe(true);
    const want = autoLayout(request).options[0]!;
    const option = out.options[0];
    expect(option.rank).toBe(1);
    const created: any[] = option.changes.create.map((c: any) => c.node);
    expect(created.map((n) => n.id).sort()).toEqual(want.document.placements.map((p) => `item_${p.id}`).sort());
    for (const c of option.changes.create) expect(c.parentId).toBe('level_v3d');
    for (const p of want.document.placements) {
      const n = created.find((x) => x.id === `item_${p.id}`)!;
      expect(n.metadata.retail.productId).toBe(p.productId);
      expect(n.metadata.retail.variantId).toBe(p.variantId);
      expect(Math.abs(n.position[0] - p.center.x / 1e6)).toBeLessThanOrEqual(1e-6);
      expect(Math.abs(n.position[2] - -p.center.y / 1e6)).toBeLessThanOrEqual(1e-6);
      expect(n.position[1]).toBe(0);
      const turn = (((n.rotation[1] - ((p.rotationUdeg / 1e6 + 180) * Math.PI) / 180) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      expect(Math.min(turn, 2 * Math.PI - turn)).toBeLessThanOrEqual(1e-9);
    }
    expect(option.unplaced.map((u: any) => [u.productId, u.variantId, u.quantity]).sort()).toEqual(
      want.unplaced.map((u) => [u.productId, u.variantId, u.quantity]).sort(),
    );
    const after = applySceneChanges(nodes as never, option.changes) as Nodes;
    const snaps = projectSnapshots(after as never);
    const found = [...retailFindings(after as never, snaps), ...walkingFindings(after as never, snaps)];
    expect(found, JSON.stringify(found.map((f) => [f.type, f.message]))).toEqual([]);
  }, 180_000);

  it('deletes existing fixtures, keeps the site snapshots of every created fixture, touches nothing else', () => {
    const r = scenarios[0]!;
    const nodes = importLegacyDocument(makeDoc(r.room, testProducts, [])).nodes as Nodes;
    const withOne = applySceneChanges(nodes as never, {
      create: [{ node: structuredClone(importLegacyDocument(makeDoc(r.room, testProducts, [{ id: 'old', productId: testShowcase.id, variantId: testShowcase.variants[0]!.id, center: { x: 2_000_000, y: 2_000_000 }, rotationUdeg: 0 }])).nodes.item_old), parentId: 'level_v3d' }],
    } as never) as Nodes;
    expect(fixturesOf(withOne).map((n) => n.id)).toEqual(['item_old']);
    const out = layout(withOne, r);
    expect(out.ok).toBe(true);
    const ch = out.options[0].changes;
    expect(ch.delete).toEqual(['item_old']);
    const touched = [...(ch.update ?? []).map((u: any) => u.id)];
    expect(touched.every((id: string) => id === 'site_v3d')).toBe(true);
  });

  it('adds the snapshots the project does not keep yet to the site metadata, one per product revision', () => {
    const r = scenarios[0]!;
    const out = layout(emptyScene(r), r);
    const site = out.options[0].changes.update.find((u: any) => u.id === 'site_v3d');
    expect(site).toBeDefined();
    const kept = site.data.metadata.retail.products.map((s: any) => s.productId).sort();
    expect(kept).toEqual(catalogOf(r).map((p) => p.id).sort());
  });

  it("refuses an item outside the catalog: ok false, code 'unknown_product'", () => {
    const out = retailLayout(emptyScene(scenarios[0]!) as never, [{ productId: 'nope', variantId: 'default', quantity: 1 }], catalogOf(scenarios[0]!)) as any;
    expect(out.ok).toBe(false);
    expect(out.code).toBe('unknown_product');
  });

  it('is deterministic: twice gives identical JSON', () => {
    const r = scenarios[0]!;
    const nodes = emptyScene(r);
    expect(JSON.stringify(layout(nodes, r))).toBe(JSON.stringify(layout(nodes, r)));
  });
});

describe('applying an option through the real store', () => {
  const r = scenarios[0]!;
  const FIXED = ['wall', 'zone', 'door', 'window', 'column', 'slab', 'ceiling'];
  const fixedJson = (nodes: Nodes): string => JSON.stringify(Object.values(nodes).filter((n) => FIXED.includes(n.type)).sort((a, b) => (a.id < b.id ? -1 : 1)));
  beforeEach(() => {
    const doc = importLegacyDocument(makeDoc(r.room, [], []));
    useScene.getState().setScene(structuredClone(doc.nodes) as never, [...doc.rootNodeIds] as never);
    useScene.temporal.getState().clear();
  });
  const store = () => useScene.getState().nodes as Nodes;
  const past = () => useScene.temporal.getState().pastStates.length;

  it('is one undo step, leaves walls, zone, doors, window and column byte-identical, and undo restores the scene', () => {
    const before = fixedJson(store());
    const beforeAll = JSON.stringify(store());
    const out = layout(store(), r);
    expect(out.ok).toBe(true);
    useScene.getState().applyNodeChanges(out.options[0].changes as never);
    expect(past()).toBe(1);
    expect(fixturesOf(store()).length).toBe(out.options[0].changes.create.length);
    expect(fixturesOf(store()).length).toBeGreaterThan(0);
    expect(fixedJson(store())).toBe(before);
    useScene.temporal.getState().undo();
    expect(JSON.stringify(store())).toBe(beforeAll);
  });

  it('applying a second option replaces the first option fixtures (no leftovers)', () => {
    const first = layout(store(), r);
    expect(first.options.length).toBeGreaterThanOrEqual(2);
    useScene.getState().applyNodeChanges(first.options[0].changes as never);
    const second = layout(store(), r);
    useScene.getState().applyNodeChanges(second.options[1].changes as never);
    expect(past()).toBe(2);
    // A fixture id both options use is updated in place, not deleted and created again: Pascal applies
    // creates before deletes, so recreating an id in one change would lose it.
    const optionIds = [...second.options[1].changes.create.map((c: any) => c.node.id), ...second.options[1].changes.update.map((u: any) => u.id).filter((id: string) => id.startsWith('item_'))];
    expect(fixturesOf(store()).map((n) => n.id).sort()).toEqual(optionIds.sort());
  });
});

describe('stale proposals', () => {
  const r = scenarios[0]!;
  const catalog = catalogOf(r);
  const ops = retailOperations(() => catalog);
  const ctx = { activeLevelId: 'level_v3d' };
  const apply = (nodes: Nodes, input: any, o = ops) => (o.apply_layout as any)(nodes, input, ctx);
  const propose = (nodes: Nodes) => {
    const out = layout(nodes, r);
    return { key: out.key as string, items: refItems(r), changes: out.options[0].changes };
  };
  const move = (nodes: Nodes, id: string, data: object): Nodes => applySceneChanges(nodes as never, { update: [{ id, data }] } as never) as Nodes;

  it('returns the changes as they are while the room, items and catalog are unchanged', () => {
    const nodes = emptyScene(r);
    const p = propose(nodes);
    expect(p.key).toBe(layoutKey(nodes as never, refItems(r)));
    const res = apply(nodes, p);
    expect(res.changes).toEqual(p.changes);
  });

  it("refuses 'stale_proposal' after a door moves", () => {
    const nodes = emptyScene(r);
    const p = propose(nodes);
    const door = nodes.door_entrance;
    const moved = move(nodes, 'door_entrance', { position: [door.position[0] + 0.5, door.position[1], door.position[2]] });
    expect(refusalCode(() => apply(moved, p))).toBe('stale_proposal');
  });

  it("refuses 'stale_proposal' after a wall changes", () => {
    const nodes = emptyScene(r);
    const p = propose(nodes);
    const w = nodes.wall_v3d2;
    const moved = move(nodes, 'wall_v3d2', { start: [w.start[0] + 0.5, w.start[1]] });
    expect(refusalCode(() => apply(moved, p))).toBe('stale_proposal');
  });

  it('is not stale after a fixture moves (key unchanged)', () => {
    const nodes = emptyScene(r);
    const p = propose(nodes);
    const withFixture = applySceneChanges(nodes as never, p.changes) as Nodes;
    const id = fixturesOf(withFixture)[0]!.id;
    const moved = move(withFixture, id, { position: [1.5, 0, -1.5] });
    expect(layoutKey(moved as never, refItems(r))).toBe(p.key);
    expect(apply(moved, p).changes).toEqual(p.changes);
  });

  it('changes the key for other items or another config', () => {
    const nodes = emptyScene(r);
    const items = refItems(r);
    const k = layoutKey(nodes as never, items);
    expect(layoutKey(nodes as never, items.map((i, n) => (n === 0 ? { ...i, quantity: i.quantity + 1 } : i)))).not.toBe(k);
    expect(layoutKey(nodes as never, items, { ...defaultConfig, mainAisleUm: defaultConfig.mainAisleUm + 100_000 })).not.toBe(k);
  });

  it("refuses 'stale_proposal' after a catalog revision change of a used product", () => {
    const nodes = emptyScene(r);
    const p = propose(nodes);
    const edited = catalog.map((c) => (c.id === testShowcase.id ? { ...c, name: `${c.name} v2`, variants: c.variants.map((v) => ({ ...v, depthUm: (v.depthUm ?? 0) + 10_000 })) } : c));
    expect(refusalCode(() => apply(nodes, p, retailOperations(() => edited)))).toBe('stale_proposal');
  });
});

describe('retailLayout: every option judged by the Usage Field', () => {
  // The legacy walking check stays as the search's fast pre-filter (owner answer to question 23); the findings
  // that come with an option are those of the scene the option makes: retail checks, then the walking check.
  const r = scenarios[0]!;
  const nodes = emptyScene(r);
  const judged = (option: any) => {
    const after = applySceneChanges(nodes as never, option.changes) as Nodes;
    const snaps = projectSnapshots(after as never);
    return [...retailFindings(after as never, snaps), ...walkingFindings(after as never, snaps)];
  };

  it('every option carries findings equal to retailFindings then walkingFindings of the scene it makes', () => {
    const out = layout(nodes, r);
    expect(out.ok).toBe(true);
    expect(out.options.length).toBeGreaterThan(0);
    for (const option of out.options) {
      // `findings` is missing today: undefined is not the array of findings worked out by the two checks.
      expect(Array.isArray(option.findings), 'option.findings is an array').toBe(true);
      expect(option.findings).toEqual(judged(option));
      for (const f of option.findings) {
        expect(typeof f.type).toBe('string');
        expect(Array.isArray(f.nodeIds)).toBe(true);
        expect(typeof f.message).toBe('string');
      }
    }
  }, 180_000);

  it('findings are deterministic: two runs give identical JSON', () => {
    const a = layout(nodes, r).options.map((o: any) => o.findings);
    const b = layout(nodes, r).options.map((o: any) => o.findings);
    expect(a.every((f: unknown) => Array.isArray(f))).toBe(true);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  }, 180_000);
});
