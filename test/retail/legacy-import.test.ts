/**
 * Plan step 2.6 (docs/plans/pascal-first-plan.md): legacy projects. `importLegacyDocument` turns a
 * legacy DesignDocument (integer micrometres, plan x right / y up) into a Pascal scene (metres).
 * Also the step 2 done-criterion: the legacy rule engine and the Pascal-side retail + walking
 * findings agree, case by case.
 *
 * Frame (hand-derived): a legacy point (x, y) um is Pascal plan (x / 1e6, -y / 1e6) = (x, z) m, so the
 * plan is not mirrored on screen. A placement turned by a udeg becomes rotation[1] = (a / 1e6 + 180)
 * degrees in radians. The legacy outline is counter-clockwise (room on the LEFT of start -> end); after
 * the flip the room is on the RIGHT, so the wall's left normal points OUT and its body is outside
 * (justification 'a' = body on the left). Inside faces therefore equal the mapped outline exactly.
 *
 * Resolution: float metres. Tolerance: 1e-9 on stored lines (1 mm truth), 1e-6 on column corners.
 * Ground truth: lShapeWithColumn (test/fixtures/rooms.ts), numbers worked out beside each assertion.
 */
import { describe, expect, it } from 'vitest';
import { usageShapes } from '@pascal-app/core/usage-field';
import type { RuleId } from '../../src/rules/index';
import { validateLayout } from '../../src/rules/index';
import { autoLayout } from '../../src/layout/index';
import type { LayoutRequest } from '../../src/layout/index';
import type { DesignDocument } from '../../src/core/index';
import { projectSnapshots, retailFindings, snapshotProduct, walkingFindings } from '../../src/retail/index';
import { importLegacyDocument } from '../../src/retail/index';
import { lShapeWithColumn, protectedDoorway } from '../fixtures/rooms';
import { testProducts, testShowcase } from '../fixtures/products';
import { violationCases } from '../fixtures/violation-cases';
import { angledEntrance, scenarios, wallsFull } from '../layout/scenarios';
import { makeDoc, mm, place, pt, rectRoom } from '../rules/helpers';

type Nodes = Record<string, any>;
type Vec = [number, number];
const close = (a: number, b: number, tol = 1e-9): void => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);
const mapPoint = (p: { x: number; y: number }): Vec => [p.x / 1e6, -p.y / 1e6];

const lDoc = (placements = [place('p1', testShowcase, 3000, 1000, 90)]): DesignDocument =>
  makeDoc(lShapeWithColumn, testProducts, placements);

/** Even-odd point in polygon, written here on purpose (no shared code with src). */
function inside(p: Vec, poly: Vec[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

describe('importLegacyDocument: skeleton, geometry truths on lShapeWithColumn', () => {
  const doc = lDoc();
  let cache: { nodes: Nodes; rootNodeIds: string[]; warnings: any[] } | undefined;
  const result = (): { nodes: Nodes; rootNodeIds: string[]; warnings: any[] } => (cache ??= importLegacyDocument(doc) as never);
  // Lazy views so a missing export fails each test, not the whole file at collection time.
  const nodes: Nodes = new Proxy({}, { get: (_t, k) => result().nodes[k as string], ownKeys: () => Reflect.ownKeys(result().nodes), getOwnPropertyDescriptor: (_t, k) => ({ value: result().nodes[k as string], enumerable: true, configurable: true }) });
  const rootNodeIds = new Proxy([] as string[], { get: (_t, k) => Reflect.get(result().rootNodeIds, k) });
  const warnings = new Proxy([] as any[], { get: (_t, k) => Reflect.get(result().warnings, k) });
  const outline = lShapeWithColumn.outline.map(mapPoint);

  it('has the fixed skeleton site > building > level with no warnings', () => {
    expect(rootNodeIds).toContain('site_v3d');
    expect(nodes.site_v3d.type).toBe('site');
    expect(nodes.building_v3d.type).toBe('building');
    expect(nodes.building_v3d.parentId).toBe('site_v3d');
    expect(nodes.level_v3d.type).toBe('level');
    expect(nodes.level_v3d.parentId).toBe('building_v3d');
    expect(warnings).toEqual([]);
  });

  it('makes one wall per outline edge whose stored line is the mapped edge (6 walls, 1e-9)', () => {
    // outline (m): (0,0) (9,0) (9,4) (6,4) (6,7) (0,7) -> plan z = -y: (0,0) (9,0) (9,-4) (6,-4) (6,-7) (0,-7)
    for (let i = 0; i < 6; i++) {
      const wall = nodes[`wall_v3d${i}`];
      expect(wall.type).toBe('wall');
      expect(wall.parentId).toBe('level_v3d');
      const a = outline[i]!;
      const b = outline[(i + 1) % 6]!;
      close(wall.start[0], a[0]);
      close(wall.start[1], a[1]);
      close(wall.end[0], b[0]);
      close(wall.end[1], b[1]);
      expect(wall.thickness).toBe(0.1);
      close(wall.height, 3.0);
    }
    expect(nodes.wall_v3d6).toBeUndefined();
    close(nodes.wall_v3d3.start[0], 6);
    close(nodes.wall_v3d3.start[1], -4);
    close(nodes.wall_v3d3.end[0], 6);
    close(nodes.wall_v3d3.end[1], -7);
  });

  it("puts every wall body outside: justification 'a' and the left normal points out of the room", () => {
    for (let i = 0; i < 6; i++) {
      const wall = nodes[`wall_v3d${i}`];
      expect(wall.justification).toBe('a');
      const [sx, sz] = wall.start as Vec;
      const [ex, ez] = wall.end as Vec;
      const len = Math.hypot(ex - sx, ez - sz);
      const ux = (ex - sx) / len;
      const uz = (ez - sz) / len;
      const mid: Vec = [(sx + ex) / 2, (sz + ez) / 2];
      const body: Vec = [mid[0] - uz * 0.05, mid[1] + ux * 0.05];
      const room: Vec = [mid[0] + uz * 0.05, mid[1] - ux * 0.05];
      expect(inside(body, outline)).toBe(false);
      expect(inside(room, outline)).toBe(true);
    }
  });

  it('has one zone whose polygon is the mapped outline', () => {
    const zone = nodes.zone_v3d;
    expect(zone.type).toBe('zone');
    expect(zone.parentId).toBe('level_v3d');
    expect(zone.polygon).toHaveLength(6);
    zone.polygon.forEach((p: Vec, i: number) => {
      close(p[0], outline[i]![0]);
      close(p[1], outline[i]![1]);
    });
  });

  it('places the entrance door on wall 0 centred 4.5 m along it, 1 m wide, 2.1 m high, marked as entrance', () => {
    // offset 4000 mm + width 1000 mm / 2 = 4500 mm.
    const door = nodes.door_entrance;
    expect(door.type).toBe('door');
    expect((door.wallId ?? door.parentId)).toBe('wall_v3d0');
    close(door.position[0], 4.5);
    close(door.width, 1.0);
    close(door.height, 2.1);
    expect(door.metadata.retail.entrance).toBe(true);
    // hinge 'start' -> left; swing 'in' -> the room is on the RIGHT of every mapped wall -> 'outward'.
    expect(door.hingesSide).toBe('left');
    expect(door.swingDirection).toBe('outward');
  });

  it('places the window on wall 5 centred 3.5 m along, sill 0.9 m, height 1.2 m (position[1] = 1.5)', () => {
    // wall 5 is (0,7) -> (0,0), 7 m long; offset 2500 + 2000 / 2 = 3500 mm; centre height 0.9 + 1.2 / 2 = 1.5.
    const win = nodes.window_window_1 ?? nodes['window_window-1'];
    expect(win.type).toBe('window');
    expect((win.wallId ?? win.parentId)).toBe('wall_v3d5');
    close(win.position[0], 3.5);
    close(win.position[1], 1.5);
    close(win.width, 2.0);
    close(win.height, 1.2);
  });

  it('maps hinge end -> right and swing out -> inward, and a non-entrance door is not an entrance', () => {
    const room = {
      ...protectedDoorway,
      openings: protectedDoorway.openings.map((o) =>
        o.id === 'back-room-door' ? { ...o, door: { isEntrance: false, swing: 'out' as const, hinge: 'end' as const } } : o,
      ),
    };
    const out = importLegacyDocument(makeDoc(room, [], [])).nodes as Nodes;
    expect(out['door_back-room-door'].hingesSide).toBe('right');
    expect(out['door_back-room-door'].swingDirection).toBe('inward');
    expect(out['door_back-room-door'].metadata?.retail?.entrance).not.toBe(true);
    expect(out.door_entrance.metadata.retail.entrance).toBe(true);
  });

  it('makes the rectangular column a Pascal column whose prism is the mapped outline (1e-6)', () => {
    // column-1 (m): x 3..3.4, y 3..3.4 -> plan corners (3,-3) (3.4,-3) (3.4,-3.4) (3,-3.4).
    expect(nodes['column_column-1'].type).toBe('column');
    const prisms = usageShapes(nodes as never).levels.flatMap((l) => l.prisms.filter((p) => p.kind === 'column'));
    expect(prisms).toHaveLength(1);
    expect(prisms[0]!.nodeId).toBe('column_column-1');
    const corners = (prisms[0]!.outer as Vec[]).map(([x, z]) => `${x.toFixed(6)},${z.toFixed(6)}`).sort();
    const expected = [[3, -3], [3.4, -3], [3.4, -3.4], [3, -3.4]].map(([x, z]) => `${x!.toFixed(6)},${z!.toFixed(6)}`).sort();
    expect(corners).toEqual(expected);
  });

  it('warns "column-not-rectangular" and makes no node for a triangular column', () => {
    const room = { ...rectRoom(6000, 6000), columns: [{ id: 'tri', outline: [pt(1000, 1000), pt(1400, 1000), pt(1000, 1400)] }] };
    const out = importLegacyDocument(makeDoc(room, [], []));
    expect(out.warnings.map((w: { code: string }) => w.code)).toEqual(['column-not-rectangular']);
    expect(Object.values(out.nodes).some((n: any) => n.type === 'column')).toBe(false);
  });

  it('keeps every embedded product as a snapshot in the site metadata', () => {
    const expected = testProducts.map(snapshotProduct).sort((a, b) => (a.productId < b.productId ? -1 : 1));
    const kept = [...projectSnapshots(nodes as never)].sort((a, b) => (a.productId < b.productId ? -1 : 1));
    expect(kept).toEqual(expected);
  });

  it('places a fixture by the frame rule: centre (3 m, 1 m) -> position (3, 0, -1); rotation 90 deg -> 270 deg', () => {
    const item = nodes.item_p1;
    expect(item.type).toBe('item');
    expect(item.parentId).toBe('level_v3d');
    close(item.position[0], 3);
    close(item.position[1], 0);
    close(item.position[2], -1);
    close(item.rotation[1], (270 * Math.PI) / 180);
    expect(item.metadata.retail.productId).toBe(testShowcase.id);
  });

  it('rotation 0 -> pi (front +y becomes front +z) and 45 deg -> 225 deg', () => {
    const out = importLegacyDocument(lDoc([place('a', testShowcase, 2000, 2000, 0), place('b', testShowcase, 2000, 5000, 45)])).nodes as Nodes;
    close(out.item_a.rotation[1], Math.PI);
    close(out.item_b.rotation[1], (225 * Math.PI) / 180);
    close(out.item_b.position[2], -5);
  });
});

describe('importLegacyDocument: deterministic and pure', () => {
  it('importing twice gives byte-identical JSON', () => {
    const doc = lDoc();
    expect(JSON.stringify(importLegacyDocument(doc))).toBe(JSON.stringify(importLegacyDocument(doc)));
  });

  it('does not mutate the input document', () => {
    const doc = lDoc();
    const before = JSON.stringify(doc);
    importLegacyDocument(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });
});

/** Legacy RuleId -> the retail / walking finding types that mean the same thing (any one is enough). */
const MAPPED: Partial<Record<RuleId, readonly string[]>> = {
  overlap: ['retail_overlap'],
  'outside-room': ['retail_outside_room'],
  column: ['retail_column'],
  'blocked-door': ['retail_blocked_door', 'retail_decompression'],
  'window-blocked': ['retail_window_blocked'],
  'wall-unit-not-on-wall': ['retail_not_on_wall'],
  'access-blocked': ['retail_access_blocked'], // NEW type: an access zone leaves the room or meets a column or fixture
  'aisle-too-narrow': ['retail_aisle_narrow'],
  unreachable: ['retail_unreachable'],
  'main-aisle': ['retail_main_aisle'],
  'unknown-product': ['retail_unknown_product'],
};

const findingsOf = (doc: DesignDocument) => {
  const { nodes } = importLegacyDocument(doc) as { nodes: Nodes };
  const snaps = projectSnapshots(nodes as never);
  return [...retailFindings(nodes as never, snaps), ...walkingFindings(nodes as never, snaps)];
};

describe('two-engine parity: every legacy violation case is found by the Pascal-side checks', () => {
  it('has 23 violation cases', () => expect(violationCases).toHaveLength(23));
  it.each(violationCases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const want = MAPPED[c.rule];
    expect(want, `no mapping for rule ${c.rule}`).toBeDefined();
    const types = findingsOf(c.doc).map((f) => f.type as string);
    expect(types.some((t) => want!.includes(t)), `expected one of ${want!.join(', ')}; got ${JSON.stringify(types)}`).toBe(true);
  }, 120_000);
});

const requests: readonly LayoutRequest[] = [...scenarios, angledEntrance, wallsFull];

describe('two-engine parity: the legacy layout engine output is clean on both sides', () => {
  it.each(requests.map((r) => [r.id, r] as const))('%s', (_id, request) => {
    const option = autoLayout(request).options[0];
    expect(option, 'autoLayout gave no option').toBeDefined();
    const doc = option!.document;
    expect(validateLayout(doc)).toEqual([]);
    const found = findingsOf(doc);
    expect(found, JSON.stringify(found.map((f) => ({ type: f.type, nodeIds: f.nodeIds, message: f.message })), null, 1)).toEqual([]);
  }, 180_000);
});
