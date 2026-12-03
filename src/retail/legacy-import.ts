/**
 * Legacy projects (plan step 2.6): the old integer-micrometre design document becomes a Pascal scene
 * built with Pascal's own operations (`create_room` with its doors and windows, `add_column`) and its
 * structure reconciler, plus product snapshots and fixture nodes. Deterministic: every id Pascal
 * mints is renamed to a stable one, and derived structure gets ids from a counter.
 *
 * Frame: legacy (x, y) µm -> Pascal plan (x/1e6, -y/1e6), so the plan is not mirrored on screen; a
 * legacy rotation a becomes a + 180°, so the legacy front (+y local) is Pascal's front (+z local).
 * Walls keep their stored line on the room's inside face (Pascal `justification`), so the inside of
 * the room is exactly the legacy outline.
 */
import { BuildingNode, LevelNode, reconcileSceneStructure, SiteNode } from '@pascal-app/core';
import type { AnyNode } from '@pascal-app/core';
import { AGENT_OPERATIONS, applyAgentOutcome, applySceneChanges } from '@pascal-app/core/agent-operations';
import type { AgentOperationOutcome } from '@pascal-app/core/agent-operations';
import type { DesignDocument, Placement, Point } from '../core/index';
import { fixtureNode } from './fixture-node';
import { snapshotProduct } from './product-snapshot';
import type { ProductSnapshot } from './product-snapshot';

type Nodes = Record<string, AnyNode>;
type Vec = [number, number];
export type ImportWarning = { code: string; message: string };
export type UnplacedFixture = { placementId: string; productId: string; variantId: string; reason: 'unknown-product' | 'unknown-variant' | 'unknown-size' };

const UM_PER_M = 1e6;
const UDEG_PER_DEG = 1e6;
const HALF_TURN_DEG = 180;
const FULL_TURN_DEG = 360;
const WALL_THICKNESS_M = 0.1;
/** The room's colour in Pascal's plan; Pascal picks one at random, which would make the import differ each time. */
const ROOM_COLOR = '#f59e0b';
/** Ids this importer gives or derives from the legacy ids; anything else Pascal minted. */
const STABLE_ID = /^(site_v3d|building_v3d|level_v3d|wall_v3d\d+|zone_v3d|door_.*|window_.*|column_.*|item_.*|[a-z]+_v3d_\d+)$/;
/** Corners of a rectangle meet at right angles to within this (dot product of unit edges). */
const RIGHT_ANGLE_EPSILON = 1e-9;
export const SITE_ID = 'site_v3d';
export const BUILDING_ID = 'building_v3d';
export const LEVEL_ID = 'level_v3d';

const toPlan = (p: Point): Vec => [p.x / UM_PER_M, -p.y / UM_PER_M];

/** A legacy placement as a fixture node, by the frame rule (id `item_<placement id>`). */
export function fixtureFromPlacement(snapshot: ProductSnapshot, placement: Placement): ReturnType<typeof fixtureNode> {
  const centre = toPlan(placement.center);
  const deg = (((placement.rotationUdeg / UDEG_PER_DEG + HALF_TURN_DEG) % FULL_TURN_DEG) + FULL_TURN_DEG) % FULL_TURN_DEG;
  return fixtureNode({ snapshot, variantId: placement.variantId, id: `item_${placement.id}`, x: centre[0], z: centre[1], rotationDeg: deg });
}

/** Every occurrence of the minted ids replaced by stable ones (ids are unique random strings). */
function rename(nodes: Nodes, ids: Map<string, string>): Nodes {
  let text = JSON.stringify(nodes);
  for (const [from, to] of ids) text = text.split(JSON.stringify(from)).join(JSON.stringify(to));
  return JSON.parse(text) as Nodes;
}

function rectangle(outline: readonly Vec[]): { centre: Vec; width: number; depth: number; rotationDeg: number } | null {
  if (outline.length !== 4) return null;
  const edge = (k: number): Vec => {
    const i = k % 4;
    return [outline[(i + 1) % 4]![0] - outline[i]![0], outline[(i + 1) % 4]![1] - outline[i]![1]];
  };
  for (let i = 0; i < 4; i++) {
    const a = edge(i);
    const b = edge(i + 1);
    const la = Math.hypot(a[0], a[1]);
    const lb = Math.hypot(b[0], b[1]);
    if (la === 0 || lb === 0 || Math.abs((a[0] * b[0] + a[1] * b[1]) / (la * lb)) > RIGHT_ANGLE_EPSILON) return null;
  }
  const e0 = edge(0);
  const centre: Vec = [outline.reduce((s, p) => s + p[0], 0) / 4, outline.reduce((s, p) => s + p[1], 0) / 4];
  // A body's local x runs (cos θ, -sin θ) in plan (three.js).
  const rotationDeg = (Math.atan2(-e0[1], e0[0]) * HALF_TURN_DEG) / Math.PI;
  return { centre, width: Math.hypot(e0[0], e0[1]), depth: Math.hypot(edge(1)[0], edge(1)[1]), rotationDeg };
}

export function importLegacyDocument(doc: DesignDocument): { nodes: Nodes; rootNodeIds: string[]; warnings: ImportWarning[] } {
  const warnings: ImportWarning[] = [];
  const counters = new Map<string, number>();
  const mintId = (kind: string): string => {
    const n = (counters.get(kind) ?? 0) + 1;
    counters.set(kind, n);
    return `${kind}_v3d_${n}`;
  };
  let nodes: Nodes = {
    [SITE_ID]: SiteNode.parse({ id: SITE_ID, children: [BUILDING_ID] }) as AnyNode,
    [BUILDING_ID]: BuildingNode.parse({ id: BUILDING_ID, parentId: SITE_ID, children: [LEVEL_ID] }) as AnyNode,
    [LEVEL_ID]: LevelNode.parse({ id: LEVEL_ID, parentId: BUILDING_ID, level: 0 }) as AnyNode,
  };
  const runtime = {
    getNodes: () => nodes as never,
    applyChanges: (changes: Parameters<typeof applySceneChanges>[1]) => {
      nodes = applySceneChanges(nodes as never, changes) as Nodes;
    },
    reconcile: () => {
      nodes = reconcileSceneStructure({ nodes: nodes as never, mintId }).nodes as Nodes;
    },
  };
  const context = { activeLevelId: LEVEL_ID };
  const room = doc.room;
  const polygon = room.outline.map(toPlan);

  // The room's side of each wall: a polygon whose (x, z) shoelace area is positive has its inside on the
  // left of start -> end (normal (-uz, ux)), and the wall body then goes on the right ('b').
  let area2 = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  const roomOnLeft = area2 > 0;
  const wallLength = (i: number): number => {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  };
  const doors = room.openings.filter((o) => o.kind === 'door');
  const windows = room.openings.filter((o) => o.kind === 'window');
  const along = (o: (typeof room.openings)[number]): number => (o.offsetUm + o.widthUm / 2) / UM_PER_M;
  const swingToRoom = roomOnLeft ? 'inward' : 'outward';
  const swingAway = roomOnLeft ? 'outward' : 'inward';
  const created = AGENT_OPERATIONS.create_room(
    nodes as never,
    {
      name: doc.name || 'Shop',
      polygon,
      wallThickness: WALL_THICKNESS_M,
      wallHeight: room.ceilingHeightUm / UM_PER_M,
      doors: doors.map((o) => ({
        wallIndex: o.wallIndex,
        t: along(o) / wallLength(o.wallIndex),
        width: o.widthUm / UM_PER_M,
        height: o.heightUm / UM_PER_M,
        hingesSide: o.door?.hinge === 'end' ? 'right' : 'left',
        swingDirection: o.door?.swing === 'out' ? swingAway : swingToRoom,
        ...(o.door?.swing === 'none' ? { doorType: 'sliding' } : {}),
      })),
      windows: windows.map((o) => ({
        wallIndex: o.wallIndex,
        t: along(o) / wallLength(o.wallIndex),
        width: o.widthUm / UM_PER_M,
        height: o.heightUm / UM_PER_M,
        sillHeight: o.sillHeightUm / UM_PER_M,
      })),
    } as never,
    context,
  ) as AgentOperationOutcome;
  applyAgentOutcome(created, runtime);
  const result = created.result as { zoneId: string; wallIds: string[]; doorIds: string[]; windowIds: string[]; skippedOpenings?: unknown[] };
  if (result.skippedOpenings && result.skippedOpenings.length > 0)
    warnings.push({ code: 'opening-skipped', message: `Pascal could not place ${result.skippedOpenings.length} opening(s): ${JSON.stringify(result.skippedOpenings)}` });
  const ids = new Map<string, string>();
  result.wallIds.forEach((id, i) => ids.set(id, `wall_v3d${i}`));
  ids.set(result.zoneId, 'zone_v3d');
  result.doorIds.forEach((id, i) => ids.set(id, `door_${doors[i]!.id}`));
  result.windowIds.forEach((id, i) => ids.set(id, `window_${windows[i]!.id}`));
  nodes = rename(nodes, ids);

  for (let i = 0; i < polygon.length; i++) {
    const wall = nodes[`wall_v3d${i}`];
    if (wall) nodes[wall.id] = { ...wall, justification: roomOnLeft ? 'b' : 'a' } as AnyNode;
  }
  for (const o of doors) {
    const door = nodes[`door_${o.id}`];
    if (door) {
      const placedAt = (door as AnyNode & { position: number[] }).position[0]!;
      if (Math.abs(placedAt - along(o)) > 1 / UM_PER_M)
        warnings.push({ code: 'opening-moved', message: `Pascal moved door ${o.id} along its wall by ${Math.abs(placedAt - along(o))} m.` });
      if (o.door?.isEntrance) nodes[door.id] = { ...door, metadata: { ...(door.metadata ?? {}), retail: { entrance: true } } } as AnyNode;
    }
  }

  for (const column of room.columns) {
    const rect = rectangle(column.outline.map(toPlan));
    if (!rect) {
      warnings.push({ code: 'column-not-rectangular', message: `Column ${column.id} is not a rectangle; Pascal's column has a rectangular or round section.` });
      continue;
    }
    const out = AGENT_OPERATIONS.add_column(
      nodes as never,
      { x: rect.centre[0], z: rect.centre[1], width: rect.width, depth: rect.depth, rotation: rect.rotationDeg, crossSection: 'rectangular' } as never,
      context,
    ) as AgentOperationOutcome;
    applyAgentOutcome(out, runtime);
    nodes = rename(nodes, new Map([[(out.result as { columnId: string }).columnId, `column_${column.id}`]]));
  }

  const snapshots = doc.products.map(snapshotProduct);
  const unplaced: UnplacedFixture[] = [];
  for (const placement of doc.placements) {
    const snapshot = snapshots.find((s) => s.productId === placement.productId);
    if (!snapshot) {
      unplaced.push({ placementId: placement.id, productId: placement.productId, variantId: placement.variantId, reason: 'unknown-product' });
      continue;
    }
    const made = fixtureFromPlacement(snapshot, placement);
    if (!made.ok) {
      unplaced.push({ placementId: placement.id, productId: placement.productId, variantId: placement.variantId, reason: made.code });
      continue;
    }
    runtime.applyChanges({ create: [{ node: made.node, parentId: LEVEL_ID }] });
  }
  const site = nodes[SITE_ID]!;
  nodes[SITE_ID] = { ...site, metadata: { ...(site.metadata ?? {}), retail: { products: snapshots, ...(unplaced.length > 0 ? { unplaced } : {}) } } } as AnyNode;
  return { nodes: normalised(nodes, polygon), rootNodeIds: [SITE_ID], warnings };
}

/** What Pascal left random: ids it minted itself (renamed by content order), the room colour, set-ordered lists. */
function normalised(input: Nodes, polygon: Vec[]): Nodes {
  let nodes = input;
  const minted = Object.values(nodes).filter((n) => !STABLE_ID.test(n.id));
  const content = (n: AnyNode): string => `${n.type}|${JSON.stringify({ ...n, id: '' })}`;
  const order = minted.sort((a, b) => (content(a) < content(b) ? -1 : content(a) > content(b) ? 1 : 0));
  const counts = new Map<string, number>();
  const ids = new Map<string, string>();
  for (const n of order) {
    const k = (counts.get(n.type) ?? 0) + 1;
    counts.set(n.type, k);
    ids.set(n.id, `${n.type}_v3d_x${k}`);
  }
  nodes = rename(nodes, ids);
  const zone = nodes['zone_v3d'] as (AnyNode & Record<string, unknown>) | undefined;
  if (zone) {
    const boundary = Array.isArray(zone.boundaryWallIds) ? [...(zone.boundaryWallIds as string[])].sort() : zone.boundaryWallIds;
    nodes['zone_v3d'] = { ...zone, polygon, color: ROOM_COLOR, boundaryWallIds: boundary } as AnyNode;
  }
  return nodes;
}
