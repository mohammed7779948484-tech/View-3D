/**
 * Retail findings on the Pascal scene (plan step 2.2), built on gate G2: true fixture footprints
 * (Pascal's `planFootprintCorners`, turned the three.js way) and Pascal's `polygon-boolean`; door
 * keep-outs from Pascal's `collectDoorKeepouts` with OUR planning numbers; columns from the Usage
 * Field's prisms. Only fixtures (items with `metadata.retail`) are judged. Deterministic.
 */
import type { AnyNode, ItemNode } from '@pascal-app/core';
import { registerSceneCheck } from '@pascal-app/core/agent-operations';
import { planFootprintCorners } from '@pascal-app/core/plan-footprint';
import { area, containsPoint, difference, intersection, union } from '@pascal-app/core/polygon-boolean';
import { usageShapes } from '@pascal-app/core/usage-field';
import { defaultConfig } from '../rules/index';
import type { PlanningConfig } from '../rules/index';
import { fixtureRefOf, fixtureSizeProblem } from './fixture-node';
import type { ProductSnapshot } from './product-snapshot';
import { fixtureAccessZones, walkingFindings } from './walking';

export type RetailFindingType =
  | 'retail_unknown_product'
  | 'retail_size_edited'
  | 'retail_overlap'
  | 'retail_outside_room'
  | 'retail_column'
  | 'retail_blocked_door'
  | 'retail_decompression'
  | 'retail_window_blocked'
  | 'retail_not_on_wall'
  | 'retail_access_blocked'
  | 'retail_walls_open';
/** `values` fill the sentence's placeholders where it has numbers (a gap in whole millimetres). */
export type RetailFinding = { type: RetailFindingType; message: string; severity: 'warning'; nodeIds: string[]; values?: Record<string, number> };

type Ring = [number, number][];
type Nodes = Record<string, AnyNode>;

/** The 1 mm rule: an overlap or overhang of up to 1 mm is contact, not a finding. */
const TOLERANCE_M = 0.001;
/** Each of two shapes gives up half the tolerance; a single fixture against a fixed shape gives it all. */
const PAIR_INSET_M = TOLERANCE_M / 2;
const M_PER_UM = 1e-6;
const UM_PER_M = 1e6;

/** A fixture's plan footprint, 4 corners [x, z]; Pascal's helper turns the other way from three.js (G2), so the angle is negated. */
export function fixtureFootprint(node: ItemNode, insetM = 0): Ring {
  const [w, h, d] = node.asset.dimensions;
  const [sx, sy, sz] = node.scale;
  return planFootprintCorners(node.position, [w * sx, h * sy, d * sz], -node.rotation[1], insetM) as Ring;
}

const shares = (a: Ring | Ring[], b: Ring | Ring[]): boolean => area(intersection(a as never, b as never)) > 0;

function finding(type: RetailFindingType, nodeIds: string[], message: string): RetailFinding {
  return { type, message, severity: 'warning', nodeIds };
}

type Vec = [number, number];
/** A wall's centre-or-face line and its body across it: from `lo` to `hi` along the left normal. */
type WallLine = { id: string; start: Vec; end: Vec; halfThickness: number; lo: number; hi: number };
/** Pascal's default wall thickness when a wall node does not state one (m). */
const DEFAULT_WALL_THICKNESS_M = 0.1;

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1];

function wallLine(n: AnyNode): WallLine | null {
  const w = n as AnyNode & { start?: Vec; end?: Vec; thickness?: number; justification?: 'a' | 'b' };
  if (n.type !== 'wall' || !w.start || !w.end) return null;
  const t = w.thickness ?? DEFAULT_WALL_THICKNESS_M;
  // Pascal: no justification centres the body; 'a' puts it on the left of start -> end, 'b' on the right.
  const [lo, hi] = w.justification === 'a' ? [0, t] : w.justification === 'b' ? [-t, 0] : [-t / 2, t / 2];
  return { id: n.id, start: w.start, end: w.end, halfThickness: t / 2, lo, hi };
}

/** The wall's unit direction and left normal. */
function frame(w: WallLine): { u: Vec; n: Vec; length: number } {
  const d = sub(w.end, w.start);
  const length = Math.hypot(d[0], d[1]);
  const u: Vec = [d[0] / length, d[1] / length];
  return { u, n: [-u[1], u[0]], length };
}

/** A rectangle (4 corners) shrunk by `inset` on each side. */
function planShrink(ring: readonly Vec[], inset: number): Ring {
  const c: Vec = [(ring[0]![0] + ring[2]![0]) / 2, (ring[0]![1] + ring[2]![1]) / 2];
  const e0: Vec = sub(ring[1]!, ring[0]!);
  const e1: Vec = sub(ring[3]!, ring[0]!);
  const l0 = Math.hypot(e0[0], e0[1]);
  const l1 = Math.hypot(e1[0], e1[1]);
  const h0 = Math.max(0, l0 / 2 - inset) / l0;
  const h1 = Math.max(0, l1 / 2 - inset) / l1;
  return [
    [c[0] - e0[0] * h0 - e1[0] * h1, c[1] - e0[1] * h0 - e1[1] * h1],
    [c[0] + e0[0] * h0 - e1[0] * h1, c[1] + e0[1] * h0 - e1[1] * h1],
    [c[0] + e0[0] * h0 + e1[0] * h1, c[1] + e0[1] * h0 + e1[1] * h1],
    [c[0] - e0[0] * h0 + e1[0] * h1, c[1] - e0[1] * h0 + e1[1] * h1],
  ];
}

/** Distance from p to segment a-b. */
function toSegment(p: Vec, a: Vec, b: Vec): number {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)));
  return Math.hypot(p[0] - (a[0] + ab[0] * t), p[1] - (a[1] + ab[1] * t));
}

/** A rectangle along a wall: from `from` to `to` along it, from `d0` to `d1` along normal `n`. */
function wallRect(w: WallLine, from: number, to: number, n: Vec, d0: number, d1: number): Ring {
  const { u } = frame(w);
  const at = (t: number, d: number): [number, number] => [w.start[0] + u[0] * t + n[0] * d, w.start[1] + u[1] * t + n[1] * d];
  return [at(from, d0), at(to, d0), at(to, d1), at(from, d1)];
}

/** The two back corners of a fixture (back = local -z, turned the three.js way). */
function backCorners(f: ItemNode): [Vec, Vec] {
  const [w, , d] = f.asset.dimensions;
  const th = f.rotation[1];
  const back: Vec = [-Math.sin(th), -Math.cos(th)];
  const along: Vec = [Math.cos(th), -Math.sin(th)];
  const c: Vec = [f.position[0] + (back[0] * d) / 2, f.position[2] + (back[1] * d) / 2];
  return [
    [c[0] - (along[0] * w) / 2, c[1] - (along[1] * w) / 2],
    [c[0] + (along[0] * w) / 2, c[1] + (along[1] * w) / 2],
  ];
}

const label = (n: ItemNode): string => `"${n.name ?? n.id}" (${n.id})`;

/**
 * Principle 1: the walls of each level close. A wall end counts as joined when another wall of its level passes
 * within the closure tolerance of it (a corner or a T); the open ends left are paired nearest first, and each
 * pair is a gap: its two walls and its size in whole millimetres. An odd end left over (a lone stub) is not a gap.
 */
function openWallFindings(all: readonly AnyNode[], config: PlanningConfig): RetailFinding[] {
  const tolerance = config.wallClosureToleranceUm / UM_PER_M;
  const byLevel = new Map<string, { id: string; start: Vec; end: Vec }[]>();
  for (const n of all) {
    const w = n as AnyNode & { start?: Vec; end?: Vec };
    if (n.type !== 'wall' || !w.start || !w.end) continue;
    const level = n.parentId ?? '';
    byLevel.set(level, [...(byLevel.get(level) ?? []), { id: n.id, start: w.start, end: w.end }]);
  }
  const out: RetailFinding[] = [];
  for (const level of [...byLevel.keys()].sort()) {
    const walls = byLevel.get(level)!;
    const open = walls.flatMap((w) =>
      [w.start, w.end].filter((p) => !walls.some((o) => o.id !== w.id && toSegment(p, o.start, o.end) <= tolerance)).map((p) => ({ id: w.id, p })),
    );
    const pairs: { a: (typeof open)[number]; b: (typeof open)[number]; gap: number }[] = [];
    for (let i = 0; i < open.length; i++)
      for (let j = i + 1; j < open.length; j++) if (open[i]!.id !== open[j]!.id) pairs.push({ a: open[i]!, b: open[j]!, gap: Math.hypot(open[i]!.p[0] - open[j]!.p[0], open[i]!.p[1] - open[j]!.p[1]) });
    pairs.sort((x, y) => x.gap - y.gap);
    const used = new Set<(typeof open)[number]>();
    for (const { a, b, gap } of pairs) {
      if (used.has(a) || used.has(b)) continue;
      used.add(a);
      used.add(b);
      const gapMm = Math.round(gap * 1000);
      const ids = [a.id, b.id].sort();
      out.push({ ...finding('retail_walls_open', ids, `The walls do not close: a gap of ${gapMm} mm between ${ids.join(' and ')}.`), values: { gapMm } });
    }
  }
  return out;
}

export function retailFindings(nodes: Nodes, snapshots: readonly ProductSnapshot[], config: PlanningConfig = defaultConfig): RetailFinding[] {
  const out: RetailFinding[] = [];
  const all = Object.keys(nodes).sort().map((id) => nodes[id]!);
  const fixtures = all.filter((n): n is ItemNode => n.type === 'item' && fixtureRefOf(n) !== null);
  const levelOf = (n: AnyNode): string => n.parentId ?? '';
  out.push(...openWallFindings(all, config));

  for (const f of fixtures) {
    const problem = fixtureSizeProblem(f, snapshots);
    if (problem) out.push(finding(problem.code === 'size-edited' ? 'retail_size_edited' : 'retail_unknown_product', [f.id], problem.message));
  }

  // Placements the project could not place (a missing product or size): flagged, never drawn.
  const site = all.find((n) => n.type === 'site');
  const unplaced = (site?.metadata as { retail?: { unplaced?: { placementId: string; productId: string; variantId: string }[] } } | undefined)?.retail?.unplaced ?? [];
  for (const u of unplaced)
    out.push(finding('retail_unknown_product', [`item_${u.placementId}`], `Placement ${u.placementId} names ${u.productId} / ${u.variantId}, which this project has no size for; it is not placed.`));

  // Fixture against fixture, on the same level.
  for (let i = 0; i < fixtures.length; i++) {
    for (let j = i + 1; j < fixtures.length; j++) {
      const a = fixtures[i]!;
      const b = fixtures[j]!;
      if (levelOf(a) !== levelOf(b)) continue;
      if (shares(fixtureFootprint(a, PAIR_INSET_M), fixtureFootprint(b, PAIR_INSET_M)))
        out.push(finding('retail_overlap', [a.id, b.id].sort(), `${label(a)} and ${label(b)} overlap.`));
    }
  }

  // Fixture against the room: the union of its level's zones.
  const zonesByLevel = new Map<string, Ring[]>();
  for (const n of all) {
    if (n.type !== 'zone') continue;
    const polygon = (n as { polygon?: Ring }).polygon;
    if (!polygon || polygon.length < 3) continue;
    zonesByLevel.set(levelOf(n), [...(zonesByLevel.get(levelOf(n)) ?? []), polygon]);
  }
  for (const f of fixtures) {
    const zones = zonesByLevel.get(levelOf(f));
    if (!zones) continue;
    if (area(difference(fixtureFootprint(f, TOLERANCE_M) as never, union(zones as never) as never)) > 0)
      out.push(finding('retail_outside_room', [f.id], `${label(f)} stands partly outside the room.`));
  }

  // Fixture against column (the Usage Field's exact column prisms).
  const columns = usageShapes(nodes as never)
    .levels.flatMap((level) => level.prisms.filter((p) => p.kind === 'column').map((p) => ({ levelId: level.levelId, nodeId: p.nodeId, outer: p.outer as Ring })));
  for (const f of fixtures) {
    const fp = fixtureFootprint(f, TOLERANCE_M);
    const hit = [...new Set(columns.filter((c) => c.levelId === levelOf(f) && shares(fp, c.outer)).map((c) => c.nodeId))].sort();
    for (const columnId of hit) out.push(finding('retail_column', [f.id, columnId], `${label(f)} stands on column ${columnId}.`));
  }

  // Access zones (the floor in front of, or behind, a fixture) covered by a wall, a column or another fixture.
  for (const f of fixtures) {
    const ref = fixtureRefOf(f)!;
    const snapshot = snapshots.find((s) => s.productId === ref.productId && s.revision === ref.revision);
    if (!snapshot) continue;
    const zones = zonesByLevel.get(levelOf(f));
    const room = zones ? union(zones as never) : null;
    for (const zone of fixtureAccessZones(f, snapshot, config)) {
      const ring = planShrink(zone.ring, TOLERANCE_M);
      const byWall = room !== null && area(difference(ring as never, room as never)) > 0;
      const byColumn = columns.some((c) => c.levelId === levelOf(f) && shares(ring, c.outer));
      const byFixture = fixtures.some((g) => g !== f && levelOf(g) === levelOf(f) && shares(ring, fixtureFootprint(g, 0)));
      if (byWall || byColumn || byFixture)
        out.push(finding('retail_access_blocked', [f.id], `The ${zone.who === 'staff' ? 'staff' : 'customer'} space at the ${zone.side} of ${label(f)} is blocked by ${byWall ? 'a wall' : byColumn ? 'a column' : 'another fixture'}.`));
    }
  }

  // The floor straight in from each marked entrance (decompression), windows' bands, wall units on a wall.
  const walls = new Map<string, WallLine>();
  for (const n of all) {
    const w = wallLine(n);
    if (w) walls.set(w.id, w);
  }
  for (const n of all) {
    if (n.type !== 'door' && n.type !== 'window') continue;
    const o = n as AnyNode & { position: number[]; width: number; height?: number; wallId?: string };
    const wall = walls.get(o.wallId ?? n.parentId ?? '');
    if (!wall) continue;
    const levelId = nodes[wall.id]?.parentId ?? '';
    const centre = o.position[0]!;
    const from = centre - o.width / 2;
    const to = centre + o.width / 2;
    const { u, n: left } = frame(wall);
    if (n.type === 'door') {
      const zones = zonesByLevel.get(levelId) ?? [];
      const mid: Vec = [wall.start[0] + u[0] * centre, wall.start[1] + u[1] * centre];
      const probe: Vec = [mid[0] + left[0] * (wall.hi + TOLERANCE_M), mid[1] + left[1] * (wall.hi + TOLERANCE_M)];
      const roomOnLeft = containsPoint(union(zones as never), probe);
      const inward: Vec = roomOnLeft ? left : [-left[0], -left[1]];
      // The approach (ADA 404.2.4): the opening, plus the latch side when the leaf swings into the room,
      // our approach depth into the room. Hinge and swing as Pascal's door reads them (`hungOf`): hinge
      // 'left' is the jamb at the wall-start end; 'inward' swings to the wall's left; a turned door flips both.
      const d = n as AnyNode & { hingesSide?: 'left' | 'right'; swingDirection?: 'inward' | 'outward'; rotation?: number[] };
      const flipped = Math.cos(d.rotation?.[1] ?? 0) < 0;
      const hingeAtStart = flipped ? d.hingesSide === 'right' : d.hingesSide !== 'right';
      const swingsLeft = flipped ? d.swingDirection === 'outward' : d.swingDirection !== 'outward';
      const latch = swingsLeft === roomOnLeft ? config.doorLatchSideUm / UM_PER_M : 0;
      const approach = wallRect(wall, hingeAtStart ? from : from - latch, hingeAtStart ? to + latch : to, inward, 0, config.doorApproachDepthUm / UM_PER_M);
      for (const f of fixtures)
        if (levelOf(f) === levelId && shares(fixtureFootprint(f, TOLERANCE_M), approach))
          out.push(finding('retail_blocked_door', [f.id, n.id], `${label(f)} stands in the clear space of door ${n.id}.`));
      if ((n.metadata as { retail?: { entrance?: unknown } })?.retail?.entrance !== true) continue;
      const shopDepth = Math.max(0, ...zones.flat().map((p) => dot(sub(p as Vec, mid), inward)));
      const depth = Math.min(config.entranceDecompressionDepthUm / UM_PER_M, shopDepth * config.entranceDecompressionShare);
      const rect = wallRect(wall, from, to, inward, 0, depth);
      for (const f of fixtures)
        if (levelOf(f) === levelId && shares(fixtureFootprint(f, TOLERANCE_M), rect))
          out.push(finding('retail_decompression', [f.id, n.id], `${label(f)} stands in the open floor just inside the entrance.`));
    } else {
      const sill = o.position[1]! - (o.height ?? 0) / 2;
      const band = config.windowBandDepthUm / UM_PER_M;
      const rect = wallRect(wall, from, to, left, -band, band);
      for (const f of fixtures)
        if (levelOf(f) === levelId && f.asset.dimensions[1] > sill && shares(fixtureFootprint(f, TOLERANCE_M), rect))
          out.push(finding('retail_window_blocked', [f.id, n.id], `${label(f)} is taller than the sill of window ${n.id} and stands in front of it.`));
    }
  }
  const onWall = (f: ItemNode): boolean => {
    const corners = backCorners(f);
    for (const w of walls.values()) {
      const { u, n: left, length } = frame(w);
      const flush = corners.every((p) => {
        const r = sub(p, w.start);
        const along = dot(r, u);
        const off = dot(r, left);
        return along >= -TOLERANCE_M && along <= length + TOLERANCE_M && Math.min(Math.abs(off - w.lo), Math.abs(off - w.hi)) <= TOLERANCE_M;
      });
      if (flush) return true;
    }
    return fixtures.some((g) => {
      if (g === f || levelOf(g) !== levelOf(f)) return false;
      const [a, b] = backCorners(g);
      return corners.every((p) => toSegment(p, a, b) <= TOLERANCE_M);
    });
  };
  for (const f of fixtures) {
    const ref = fixtureRefOf(f)!;
    const product = snapshots.find((s) => s.productId === ref.productId && s.revision === ref.revision)?.product;
    if (product?.placement === 'wall' && !onWall(f))
      out.push(finding('retail_not_on_wall', [f.id], `${label(f)} is a wall unit but stands neither against a wall nor back to back.`));
  }

  const key = (x: RetailFinding): string => `${x.type}|${x.nodeIds.join(',')}`;
  return out.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** Runs the retail findings, geometric and walking, in every Pascal `verify_scene` from now on. */
export function registerRetailChecks(snapshots: () => readonly ProductSnapshot[], config: PlanningConfig = defaultConfig): void {
  registerSceneCheck({
    name: 'retail',
    order: 200,
    run: (nodes) => [...retailFindings(nodes as Nodes, snapshots(), config), ...walkingFindings(nodes as Nodes, snapshots(), config)],
  });
}
