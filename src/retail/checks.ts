/**
 * Retail findings on the Pascal scene (plan step 2.2), built on gate G2: true fixture footprints
 * (Pascal's `planFootprintCorners`, turned the three.js way) and Pascal's `polygon-boolean`; door
 * keep-outs from Pascal's `collectDoorKeepouts` with OUR planning numbers; columns from the Usage
 * Field's prisms. Only fixtures (items with `metadata.retail`) are judged. Deterministic.
 */
import type { AnyNode, ItemNode } from '@pascal-app/core';
import { collectDoorKeepouts, registerSceneCheck } from '@pascal-app/core/agent-operations';
import { planFootprintCorners } from '@pascal-app/core/plan-footprint';
import { area, containsPoint, difference, intersection, union } from '@pascal-app/core/polygon-boolean';
import { usageShapes } from '@pascal-app/core/usage-field';
import { defaultConfig } from '../rules/index';
import type { PlanningConfig } from '../rules/index';
import { fixtureRefOf, fixtureSizeProblem } from './fixture-node';
import type { ProductSnapshot } from './product-snapshot';
import { walkingFindings } from './walking';

export type RetailFindingType =
  | 'retail_unknown_product'
  | 'retail_size_edited'
  | 'retail_overlap'
  | 'retail_outside_room'
  | 'retail_column'
  | 'retail_blocked_door'
  | 'retail_decompression'
  | 'retail_window_blocked'
  | 'retail_not_on_wall';
export type RetailFinding = { type: RetailFindingType; message: string; severity: 'warning'; nodeIds: string[] };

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
type WallLine = { id: string; start: Vec; end: Vec; halfThickness: number };
/** Pascal's default wall thickness when a wall node does not state one (m). */
const DEFAULT_WALL_THICKNESS_M = 0.1;

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1];

function wallLine(n: AnyNode): WallLine | null {
  const w = n as AnyNode & { start?: Vec; end?: Vec; thickness?: number };
  if (n.type !== 'wall' || !w.start || !w.end) return null;
  return { id: n.id, start: w.start, end: w.end, halfThickness: (w.thickness ?? DEFAULT_WALL_THICKNESS_M) / 2 };
}

/** The wall's unit direction and left normal. */
function frame(w: WallLine): { u: Vec; n: Vec; length: number } {
  const d = sub(w.end, w.start);
  const length = Math.hypot(d[0], d[1]);
  const u: Vec = [d[0] / length, d[1] / length];
  return { u, n: [-u[1], u[0]], length };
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

export function retailFindings(nodes: Nodes, snapshots: readonly ProductSnapshot[], config: PlanningConfig = defaultConfig): RetailFinding[] {
  const out: RetailFinding[] = [];
  const all = Object.keys(nodes).sort().map((id) => nodes[id]!);
  const fixtures = all.filter((n): n is ItemNode => n.type === 'item' && fixtureRefOf(n) !== null);
  const levelOf = (n: AnyNode): string => n.parentId ?? '';

  for (const f of fixtures) {
    const problem = fixtureSizeProblem(f, snapshots);
    if (problem) out.push(finding(problem.code === 'size-edited' ? 'retail_size_edited' : 'retail_unknown_product', [f.id], problem.message));
  }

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

  // Fixture against a door's keep-out, with our approach depth and latch-side space.
  const keepouts = collectDoorKeepouts(all, {
    clearDepth: config.doorApproachDepthUm * M_PER_UM,
    sidePad: config.doorLatchSideUm * M_PER_UM,
  });
  for (const f of fixtures) {
    const fp = fixtureFootprint(f, TOLERANCE_M);
    for (const k of keepouts) {
      if (k.levelId && k.levelId !== levelOf(f)) continue;
      const { minX, maxX, minZ, maxZ } = k.aabb;
      const rect: Ring = [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]];
      if (shares(fp, rect)) out.push(finding('retail_blocked_door', [f.id, k.doorId], `${label(f)} stands in the clear space of door ${k.doorId}.`));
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
      if ((n.metadata as { retail?: { entrance?: unknown } })?.retail?.entrance !== true) continue;
      const zones = zonesByLevel.get(levelId) ?? [];
      const mid: Vec = [wall.start[0] + u[0] * centre, wall.start[1] + u[1] * centre];
      const probe: Vec = [mid[0] + left[0] * (wall.halfThickness + TOLERANCE_M), mid[1] + left[1] * (wall.halfThickness + TOLERANCE_M)];
      const inward: Vec = containsPoint(union(zones as never), probe) ? left : [-left[0], -left[1]];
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
        return along >= -TOLERANCE_M && along <= length + TOLERANCE_M && Math.abs(Math.abs(dot(r, left)) - w.halfThickness) <= TOLERANCE_M;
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
