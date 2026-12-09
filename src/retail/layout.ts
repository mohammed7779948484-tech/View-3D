/**
 * The retail layout on the Pascal scene (plan step 2.4, decision 0009 decision 7). The room is read
 * from the scene; the retail search of src/layout (kept as retail objectives by gate G9: checkout
 * block, wall units, island rows, score, rank) proposes options; each option comes back as scene
 * changes that touch fixtures (and the kept snapshots) only, applied by the host as one undo step.
 * A proposal carries the key of the room, items and config it was made for, and the product
 * revisions it uses: `apply_layout` refuses it as stale when any of them changed.
 */
import type { AnyNode } from '@pascal-app/core';
import { applySceneChanges } from '@pascal-app/core/agent-operations';
import type { SceneChanges } from '@pascal-app/core/agent-operations';
import { usageShapes } from '@pascal-app/core/usage-field';
import type { Opening, Point, Product, Room } from '../core/index';
import { autoLayout } from '../layout/index';
import type { Unplaced } from '../layout/index';
import { defaultConfig } from '../rules/index';
import type { PlanningConfig } from '../rules/index';
import { retailFindings } from './checks';
import type { RetailFinding } from './checks';
import { fixtureRefOf } from './fixture-node';
import { fixtureFromPlacement } from './legacy-import';
import { productRevision, snapshotProduct } from './product-snapshot';
import type { ProductSnapshot } from './product-snapshot';
import { projectSnapshots } from './operations';
import { walkingFindings } from './walking';
import type { WalkingFinding } from './walking';

type Nodes = Record<string, AnyNode>;
type Vec = [number, number];
export type LayoutItemRef = { productId: string; variantId: string; quantity: number };

const UM_PER_M = 1e6;
/** A zone edge and a wall line are the same when both ends agree to within this (m). */
const EDGE_MATCH_M = 0.001;
/** Pascal's default wall height when a wall states none (m). */
const DEFAULT_WALL_HEIGHT_M = 2.5;
const DEFAULT_WALL_THICKNESS_M = 0.1;

const sorted = (nodes: Nodes): AnyNode[] => Object.keys(nodes).sort().map((id) => nodes[id]!);
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1];
const unit = (v: Vec): Vec => {
  const l = Math.hypot(v[0], v[1]);
  return [v[0] / l, v[1] / l];
};
const near = (a: Vec, b: Vec): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) <= EDGE_MATCH_M;
const toUmPoint = (p: Vec): Point => ({ x: Math.round(p[0] * UM_PER_M) + 0, y: Math.round(-p[1] * UM_PER_M) + 0 });

type WallNode = AnyNode & { start: Vec; end: Vec; thickness?: number; justification?: 'a' | 'b'; height?: number };
type OpeningNode = AnyNode & { position: number[]; width: number; height: number; wallId?: string; hingesSide?: string; swingDirection?: string; rotation?: number[]; doorType?: string; openingKind?: string };

function roomZones(nodes: Nodes, levelId: string | undefined): AnyNode[] {
  return sorted(nodes).filter((n) => {
    if (n.type !== 'zone' || (levelId !== undefined && n.parentId !== levelId)) return false;
    const z = n as AnyNode & { polygon?: Vec[]; spaceRole?: string };
    return Array.isArray(z.polygon) && z.polygon.length >= 3 && (z.spaceRole === undefined || z.spaceRole === 'room');
  });
}

/** The legacy room (µm) the scene's one room describes: its inside faces, openings and columns. */
export function roomFromScene(nodes: Nodes, levelId?: string): { ok: true; room: Room } | { ok: false; code: 'no_room' | 'several_rooms'; message: string } {
  const zones = roomZones(nodes, levelId);
  if (zones.length === 0) return { ok: false, code: 'no_room', message: 'The level has no room.' };
  if (zones.length > 1) return { ok: false, code: 'several_rooms', message: `The level has ${zones.length} rooms; the layout plans one.` };
  const zone = zones[0]! as AnyNode & { polygon: Vec[] };
  const level = zone.parentId;
  let poly = zone.polygon.map((p) => [p[0], p[1]] as Vec);
  // Legacy outlines run counter-clockwise in (x, y) = (x, -z): clockwise in Pascal's (x, z).
  let area2 = 0;
  for (let i = 0; i < poly.length; i++) area2 += poly[i]![0] * poly[(i + 1) % poly.length]![1] - poly[(i + 1) % poly.length]![0] * poly[i]![1];
  if (area2 > 0) poly = [...poly].reverse();
  const n = poly.length;
  const walls = sorted(nodes).filter((w): w is WallNode => w.type === 'wall' && w.parentId === level && Array.isArray((w as WallNode).start));
  // Each edge: its wall, and its inside face (the line pulled into the room by the wall's body on that side).
  const edges = poly.map((a, i) => {
    const b = poly[(i + 1) % n]!;
    const dir = unit(sub(b, a));
    const room: Vec = [dir[1], -dir[0]]; // clockwise in (x, z): the room is on the right
    const wall = walls.find((w) => (near(w.start, a) && near(w.end, b)) || (near(w.start, b) && near(w.end, a)));
    let off = 0;
    if (wall) {
      const u = unit(sub(wall.end, wall.start));
      const wn: Vec = [-u[1], u[0]];
      const t = wall.thickness ?? DEFAULT_WALL_THICKNESS_M;
      const [lo, hi] = wall.justification === 'a' ? [0, t] : wall.justification === 'b' ? [-t, 0] : [-t / 2, t / 2];
      off = dot(room, wn) > 0 ? Math.max(0, hi) : Math.max(0, -lo);
    }
    return { a: [a[0] + room[0] * off, a[1] + room[1] * off] as Vec, dir, wall };
  });
  const corners: Vec[] = edges.map((e, i) => {
    const p = edges[(i + n - 1) % n]!;
    const cross = p.dir[0] * e.dir[1] - p.dir[1] * e.dir[0];
    if (Math.abs(cross) < 1e-12) return e.a;
    const s = ((e.a[0] - p.a[0]) * e.dir[1] - (e.a[1] - p.a[1]) * e.dir[0]) / cross;
    return [p.a[0] + p.dir[0] * s, p.a[1] + p.dir[1] * s];
  });
  const outline = corners.map(toUmPoint);

  const openings: Opening[] = [];
  for (const node of sorted(nodes)) {
    if (node.type !== 'door' && node.type !== 'window') continue;
    const o = node as OpeningNode;
    const wallId = o.wallId ?? o.parentId;
    const index = edges.findIndex((e) => e.wall?.id === wallId);
    if (index < 0) continue;
    const wall = edges[index]!.wall!;
    const u = unit(sub(wall.end, wall.start));
    const centre: Vec = [wall.start[0] + u[0] * o.position[0]!, wall.start[1] + u[1] * o.position[0]!];
    const edgeDir = edges[index]!.dir;
    const along = dot(sub(centre, corners[index]!), edgeDir);
    const widthUm = Math.round(o.width * UM_PER_M);
    const heightUm = Math.round(o.height * UM_PER_M);
    const base = { id: node.id.replace(/^(door|window)_/, ''), wallIndex: index, offsetUm: Math.round(along * UM_PER_M - widthUm / 2), widthUm, heightUm };
    if (node.type === 'window') {
      openings.push({ ...base, kind: 'window', sillHeightUm: Math.round((o.position[1]! - o.height / 2) * UM_PER_M) });
      continue;
    }
    // Pascal's hinge and swing (as its `hungOf` reads them) in the legacy terms of this edge.
    const flipped = Math.cos(o.rotation?.[1] ?? 0) < 0;
    const hingeAtWallStart = flipped ? o.hingesSide === 'right' : o.hingesSide !== 'right';
    const swingsLeft = flipped ? o.swingDirection === 'outward' : o.swingDirection !== 'outward';
    const sameWay = dot(edgeDir, u) > 0;
    const roomOnWallLeft = dot([edgeDir[1], -edgeDir[0]], [-u[1], u[0]]) > 0;
    const swingless = o.doorType === 'sliding' || o.doorType === 'pocket' || o.openingKind === 'opening';
    openings.push({
      ...base,
      kind: 'door',
      sillHeightUm: 0,
      door: {
        isEntrance: (node.metadata as { retail?: { entrance?: unknown } })?.retail?.entrance === true,
        swing: swingless ? 'none' : swingsLeft === roomOnWallLeft ? 'in' : 'out',
        hinge: hingeAtWallStart === sameWay ? 'start' : 'end',
      },
    });
  }
  openings.sort((p, q) => p.wallIndex - q.wallIndex || p.offsetUm - q.offsetUm || (p.id < q.id ? -1 : 1));

  const columns = usageShapes(nodes as never)
    .levels.filter((l) => l.levelId === level)
    .flatMap((l) => l.prisms.filter((p) => p.kind === 'column'))
    .filter((p, i, all) => all.findIndex((q) => q.nodeId === p.nodeId) === i)
    .map((p) => {
      let ring = (p.outer as Vec[]).map(toUmPoint);
      let a = 0;
      for (let i = 0; i < ring.length; i++) a += ring[i]!.x * ring[(i + 1) % ring.length]!.y - ring[(i + 1) % ring.length]!.x * ring[i]!.y;
      if (a < 0) ring = [...ring].reverse();
      return { id: p.nodeId.replace(/^column_/, ''), outline: ring };
    });
  const height = edges.find((e) => e.wall?.height !== undefined)?.wall?.height ?? DEFAULT_WALL_HEIGHT_M;
  return { ok: true, room: { outline, ceilingHeightUm: Math.round(height * UM_PER_M), columns, openings } };
}

/** The room geometry, items and config a proposal was made for: fixtures are not part of it. */
export function layoutKey(nodes: Nodes, items: readonly LayoutItemRef[], config: PlanningConfig = defaultConfig): string {
  const geometry = sorted(nodes)
    .filter((n) => ['wall', 'zone', 'door', 'window', 'column'].includes(n.type))
    .map((n) => {
      const { metadata, ...rest } = n as AnyNode & Record<string, unknown>;
      const retail = (metadata as { retail?: unknown } | undefined)?.retail;
      return { ...rest, ...(retail === undefined ? {} : { retail }) };
    });
  return productRevision({ geometry, items: [...items].sort((a, b) => (`${a.productId}/${a.variantId}` < `${b.productId}/${b.variantId}` ? -1 : 1)), config } as never);
}

/**
 * One layout option. The legacy search's walking check is only its fast pre-filter (owner, question 23,
 * option a); `findings` are Pascal's verdict on the scene the option makes: the retail checks and the
 * Usage Field walking check, as in every live edit.
 */
export type LayoutProposal = { rank: number; score: number; changes: SceneChanges; unplaced: Unplaced[]; findings: (RetailFinding | WalkingFinding)[] };
/** Why the room has no option (legacy room checks: no entrance, broken outline...), as English sentences with codes. */
export type RoomProblemNote = { code: string; message: string };

export function retailLayout(
  nodes: Nodes,
  items: readonly LayoutItemRef[],
  catalog: readonly Product[],
  config: PlanningConfig = defaultConfig,
): { ok: true; key: string; options: LayoutProposal[]; roomProblems: RoomProblemNote[] } | { ok: false; code: string; message: string } {
  const read = roomFromScene(nodes);
  if (!read.ok) return read;
  const products: Product[] = [];
  for (const item of items) {
    const product = catalog.find((p) => p.id === item.productId);
    if (!product) return { ok: false, code: 'unknown_product', message: `${item.productId} is not in the catalog.` };
    products.push(product);
  }
  const level = roomZones(nodes, undefined)[0]!.parentId!;
  const result = autoLayout({ id: 'scene', name: 'scene', room: read.room, items: items.map((item, i) => ({ product: products[i]!, variantId: item.variantId, quantity: item.quantity })), config });
  const site = sorted(nodes).find((n) => n.type === 'site');
  const kept = ((site?.metadata as { retail?: { products?: ProductSnapshot[] } } | undefined)?.retail?.products ?? []) as ProductSnapshot[];
  const existing = sorted(nodes).filter((n) => n.type === 'item' && n.parentId === level && fixtureRefOf(n) !== null);
  const options = (result.options ?? []).map((option) => {
    const snapshots = [...new Map(option.document.products.map((p) => [p.id, snapshotProduct(p)])).values()];
    const created: AnyNode[] = [];
    for (const placement of option.document.placements) {
      const snapshot = snapshots.find((s) => s.productId === placement.productId);
      const made = snapshot && fixtureFromPlacement(snapshot, placement);
      // The level as parent on the node too: an update must not clear the parent of a fixture an option keeps.
      if (made?.ok) created.push({ ...made.node, parentId: level } as AnyNode);
    }
    const createdIds = new Set(created.map((c) => c.id));
    const changes: SceneChanges = {
      create: created.filter((c) => nodes[c.id] === undefined).map((node) => ({ node, parentId: level })),
      update: created.filter((c) => nodes[c.id] !== undefined).map((node) => ({ id: node.id, data: node as never })),
      delete: existing.filter((n) => !createdIds.has(n.id)).map((n) => n.id),
    };
    const missing = snapshots.filter((s) => !kept.some((k) => k.productId === s.productId && k.revision === s.revision));
    if (site && missing.length > 0) {
      const metadata = (site.metadata ?? {}) as Record<string, unknown>;
      const retail = (metadata.retail ?? {}) as Record<string, unknown>;
      changes.update = [...changes.update!, { id: site.id, data: { metadata: { ...metadata, retail: { ...retail, products: [...kept, ...missing] } } } as never }];
    }
    const after = applySceneChanges(nodes as never, changes) as Nodes;
    const snaps = projectSnapshots(after);
    const findings = [...retailFindings(after, snaps, config), ...walkingFindings(after, snaps, config)];
    return { rank: option.rank, score: option.score, changes, unplaced: option.unplaced, findings };
  });
  const roomProblems = (result.problems ?? []).map((p) => ({ code: String((p as { code?: unknown }).code ?? 'room'), message: String((p as { message?: unknown }).message ?? '') }));
  return { ok: true, key: layoutKey(nodes, items, config), options, roomProblems };
}
