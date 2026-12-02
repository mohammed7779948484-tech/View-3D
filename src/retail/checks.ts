/**
 * Retail findings on the Pascal scene (plan step 2.2), built on gate G2: true fixture footprints
 * (Pascal's `planFootprintCorners`, turned the three.js way) and Pascal's `polygon-boolean`; door
 * keep-outs from Pascal's `collectDoorKeepouts` with OUR planning numbers; columns from the Usage
 * Field's prisms. Only fixtures (items with `metadata.retail`) are judged. Deterministic.
 */
import type { AnyNode, ItemNode } from '@pascal-app/core';
import { collectDoorKeepouts, registerSceneCheck } from '@pascal-app/core/agent-operations';
import { planFootprintCorners } from '@pascal-app/core/plan-footprint';
import { area, difference, intersection, union } from '@pascal-app/core/polygon-boolean';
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
  | 'retail_blocked_door';
export type RetailFinding = { type: RetailFindingType; message: string; severity: 'warning'; nodeIds: string[] };

type Ring = [number, number][];
type Nodes = Record<string, AnyNode>;

/** The 1 mm rule: an overlap or overhang of up to 1 mm is contact, not a finding. */
const TOLERANCE_M = 0.001;
/** Each of two shapes gives up half the tolerance; a single fixture against a fixed shape gives it all. */
const PAIR_INSET_M = TOLERANCE_M / 2;
const M_PER_UM = 1e-6;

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
