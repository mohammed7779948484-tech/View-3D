/**
 * Retail fixture operations (plan step 2.3) in Pascal's agent-operation shape (gate G6): each plans
 * `{ result, changes }` from the scene without touching a store; the host applies `changes` as one
 * undo step; refusals throw Pascal's `AgentRefusal`. The UI and the MCP call these same functions,
 * so the business rules live here: real products only, sizes from the snapshot, wall units flush
 * on a wall, deterministic ids. The project's product snapshots live in the site node's
 * `metadata.retail.products`, so Pascal's save, undo and MCP carry them with the scene.
 */
import type { AnyNode, ItemNode } from '@pascal-app/core';
import { applySceneChanges } from '@pascal-app/core/agent-operations';
import type { AgentOperation, SceneChanges } from '@pascal-app/core/agent-operations';
import { refuse } from '@pascal-app/core/agent-tools';
import type { Product } from '../core/index';
import { defaultConfig } from '../rules/index';
import type { PlanningConfig } from '../rules/index';
import { retailFindings } from './checks';
import type { RetailFinding } from './checks';
import { fixtureNode, fixtureRefOf } from './fixture-node';
import { productRevision, snapshotProduct } from './product-snapshot';
import type { ProductSnapshot } from './product-snapshot';
import { layoutKey } from './layout';
import type { LayoutItemRef } from './layout';

type Nodes = Record<string, AnyNode>;
type Vec = [number, number];
const UM_PER_M = 1e6;
const DEFAULT_WALL_THICKNESS_M = 0.1;
const QUARTER_DEG = 90;
const FULL_DEG = 360;
/** Angles are compared after rounding to this many degrees, so float noise never decides a turn. */
const ANGLE_EPSILON_DEG = 1e-9;
const FIXTURE_ID_PREFIX = 'item_fx';

const sorted = (nodes: Nodes): AnyNode[] => Object.keys(nodes).sort().map((id) => nodes[id]!);
const siteOf = (nodes: Nodes): AnyNode | undefined => sorted(nodes).find((n) => n.type === 'site');

/** The product snapshots the project keeps (site node `metadata.retail.products`). */
export function projectSnapshots(nodes: Nodes): ProductSnapshot[] {
  const retail = (siteOf(nodes)?.metadata as { retail?: { products?: ProductSnapshot[] } } | undefined)?.retail;
  return Array.isArray(retail?.products) ? retail.products : [];
}

/** The smallest free `item_fx<n>`. */
function nextFixtureId(nodes: Nodes): string {
  for (let n = 1; ; n++) if (nodes[`${FIXTURE_ID_PREFIX}${n}`] === undefined) return `${FIXTURE_ID_PREFIX}${n}`;
}

/** A wall line, its unit direction and left normal, and its body across it from `lo` to `hi` along that normal. */
type Wall = { id: string; start: Vec; u: Vec; n: Vec; length: number; lo: number; hi: number };
function wallsOf(nodes: Nodes): Wall[] {
  const out: Wall[] = [];
  for (const node of sorted(nodes)) {
    const w = node as AnyNode & { start?: Vec; end?: Vec; thickness?: number; justification?: 'a' | 'b' };
    if (node.type !== 'wall' || !w.start || !w.end) continue;
    const d: Vec = [w.end[0] - w.start[0], w.end[1] - w.start[1]];
    const length = Math.hypot(d[0], d[1]);
    if (length === 0) continue;
    const u: Vec = [d[0] / length, d[1] / length];
    const th = w.thickness ?? DEFAULT_WALL_THICKNESS_M;
    // Pascal: no justification centres the body; 'a' puts it on the left of start -> end, 'b' on the right.
    const [lo, hi] = w.justification === 'a' ? [0, th] : w.justification === 'b' ? [-th, 0] : [-th / 2, th / 2];
    out.push({ id: node.id, start: w.start, u, n: [-u[1], u[0]], length, lo, hi });
  }
  return out;
}

const along = (w: Wall, p: Vec): number => (p[0] - w.start[0]) * w.u[0] + (p[1] - w.start[1]) * w.u[1];
const across = (w: Wall, p: Vec): number => (p[0] - w.start[0]) * w.n[0] + (p[1] - w.start[1]) * w.n[1];
/** Distance from p to the wall's centre-line segment. */
function toWall(w: Wall, p: Vec): number {
  const t = Math.max(0, Math.min(w.length, along(w, p)));
  return Math.hypot(p[0] - (w.start[0] + w.u[0] * t), p[1] - (w.start[1] + w.u[1] * t));
}
const zero = (v: number): number => (v === 0 ? 0 : v);

/** A wall unit near a wall face: turned to face away from it, back flush, same place along the wall. */
function wallSnap(nodes: Nodes, x: number, z: number, depth: number, config: PlanningConfig): { x: number; z: number; theta: number } | null {
  const reach = config.wallSnapDistanceUm / UM_PER_M;
  let best: { gap: number; pose: { x: number; z: number; theta: number } } | null = null;
  for (const w of wallsOf(nodes)) {
    const c: Vec = [x, z];
    const side = across(w, c) >= w.hi ? 1 : across(w, c) <= w.lo ? -1 : across(w, c) >= (w.lo + w.hi) / 2 ? 1 : -1;
    const face = side > 0 ? w.hi : w.lo;
    const t = along(w, c);
    const inside = t >= 0 && t <= w.length;
    const gap = (inside ? Math.abs(across(w, c) - face) : toWall(w, c)) - depth / 2;
    if (gap > reach || (best !== null && gap >= best.gap)) continue;
    const off = face + side * (depth / 2);
    const front: Vec = [w.n[0] * side, w.n[1] * side];
    best = { gap, pose: { x: w.start[0] + w.u[0] * t + w.n[0] * off, z: w.start[1] + w.u[1] * t + w.n[1] * off, theta: zero(Math.atan2(front[0], front[1])) } };
  }
  return best?.pose ?? null;
}

function fixtureOrRefuse(nodes: Nodes, id: string): ItemNode {
  const node = nodes[id];
  if (!node || node.type !== 'item' || fixtureRefOf(node) === null) refuse('not_a_fixture', `${id} is not a fixture of this project.`);
  return node as ItemNode;
}

function productOf(nodes: Nodes, node: ItemNode): Product | undefined {
  const ref = fixtureRefOf(node)!;
  return projectSnapshots(nodes).find((s) => s.productId === ref.productId && s.revision === ref.revision)?.product;
}

function findingsFor(nodes: Nodes, changes: SceneChanges, id: string, config: PlanningConfig): RetailFinding[] {
  const after = applySceneChanges(nodes as never, changes) as Nodes;
  return retailFindings(after, projectSnapshots(after), config).filter((f) => f.nodeIds.includes(id));
}

/** Two poses closer than this (metres or radians) are the same: float noise never re-snaps a flush unit. */
const SAME_POSE = 1e-9;

/**
 * Where a wall unit dropped by hand in Pascal's editor belongs: flush on the nearest wall face within
 * reach, turned to face away from it (the same pose `move_fixture` gives). Null when the node is not a
 * fixture, not a wall unit, has no wall in reach, or is already there.
 */
export function snapOnDrop(
  nodes: Nodes,
  id: string,
  config: PlanningConfig = defaultConfig,
): { position: [number, number, number]; rotation: [number, number, number] } | null {
  const node = nodes[id];
  if (!node || node.type !== 'item' || fixtureRefOf(node) === null) return null;
  const item = node as ItemNode;
  if (productOf(nodes, item)?.placement !== 'wall') return null;
  const snap = wallSnap(nodes, item.position[0], item.position[2], item.asset.dimensions[2], config);
  if (!snap) return null;
  const turn = Math.abs(Math.atan2(Math.sin(snap.theta - item.rotation[1]), Math.cos(snap.theta - item.rotation[1])));
  const same = Math.abs(snap.x - item.position[0]) < SAME_POSE && Math.abs(snap.z - item.position[2]) < SAME_POSE && turn < SAME_POSE;
  if (same && item.rotation[0] === 0 && item.rotation[2] === 0) return null;
  return { position: [snap.x, item.position[1], snap.z], rotation: [0, snap.theta, 0] };
}

export type RetailOperations = {
  place_fixture: AgentOperation<{ productId: string; variantId: string; x: number; z: number; rotationDeg?: number; levelId?: string }>;
  move_fixture: AgentOperation<{ id: string; x: number; z: number }>;
  rotate_fixture: AgentOperation<{ id: string }>;
  duplicate_fixture: AgentOperation<{ id: string }>;
  delete_fixture: AgentOperation<{ id: string }>;
  apply_layout: AgentOperation<{ key: string; items: LayoutItemRef[]; changes: SceneChanges }>;
};

export function retailOperations(catalog: () => readonly Product[], config: PlanningConfig = defaultConfig): RetailOperations {
  return {
    place_fixture: (nodes, input, context) => {
      const product = catalog().find((p) => p.id === input.productId);
      if (!product) refuse('unknown_product', `${input.productId} is not in the catalog.`);
      const snapshot = snapshotProduct(product);
      const id = nextFixtureId(nodes as Nodes);
      const made = fixtureNode({ snapshot, variantId: input.variantId, id, x: input.x, z: input.z, rotationDeg: input.rotationDeg ?? 0 });
      if (!made.ok) refuse(made.code === 'unknown-size' ? 'unknown_size' : 'unknown_variant', made.message);
      let node = made.node;
      if (product.placement === 'wall') {
        const snap = wallSnap(nodes as Nodes, input.x, input.z, node.asset.dimensions[2], config);
        if (snap) node = { ...node, position: [snap.x, 0, snap.z], rotation: [0, snap.theta, 0] };
      }
      const levelId = input.levelId ?? context.activeLevelId;
      if (!levelId) refuse('no_level', 'No level to place the fixture on.');
      const changes: SceneChanges = { create: [{ node, parentId: levelId }] };
      const site = siteOf(nodes as Nodes);
      const kept = projectSnapshots(nodes as Nodes);
      if (site && !kept.some((s) => s.productId === snapshot.productId && s.revision === snapshot.revision)) {
        const metadata = (site.metadata ?? {}) as Record<string, unknown>;
        const retail = (metadata.retail ?? {}) as Record<string, unknown>;
        changes.update = [{ id: site.id, data: { metadata: { ...metadata, retail: { ...retail, products: [...kept, snapshot] } } } }];
      }
      return { result: { ok: true, id, findings: findingsFor(nodes as Nodes, changes, id, config) }, changes };
    },

    move_fixture: (nodes, input) => {
      const node = fixtureOrRefuse(nodes as Nodes, input.id);
      let data: Partial<ItemNode> = { position: [input.x, node.position[1], input.z] };
      if (productOf(nodes as Nodes, node)?.placement === 'wall') {
        const snap = wallSnap(nodes as Nodes, input.x, input.z, node.asset.dimensions[2], config);
        if (snap) data = { position: [snap.x, node.position[1], snap.z], rotation: [0, snap.theta, 0] };
      }
      const changes: SceneChanges = { update: [{ id: node.id, data: data as never }] };
      return { result: { ok: true, id: node.id, findings: findingsFor(nodes as Nodes, changes, node.id, config) }, changes };
    },

    rotate_fixture: (nodes, input) => {
      const node = fixtureOrRefuse(nodes as Nodes, input.id);
      const c: Vec = [node.position[0], node.position[2]];
      let nearest: Wall | null = null;
      for (const w of wallsOf(nodes as Nodes)) if (nearest === null || toWall(w, c) < toWall(nearest, c)) nearest = w;
      if (!nearest) refuse('no_wall', 'The level has no wall to turn the fixture square to.');
      const norm = (deg: number): number => ((deg % FULL_DEG) + FULL_DEG) % FULL_DEG;
      const round = (deg: number): number => Math.round(deg / ANGLE_EPSILON_DEG) * ANGLE_EPSILON_DEG;
      const base = norm(round((Math.atan2(-nearest.u[1], nearest.u[0]) * 180) / Math.PI)) % QUARTER_DEG;
      const current = norm(round((node.rotation[1] * 180) / Math.PI));
      const steps = Math.floor(round((current - base) / QUARTER_DEG)) + 1;
      const next = round(norm(base + steps * QUARTER_DEG));
      const changes: SceneChanges = { update: [{ id: node.id, data: { rotation: [0, (next * Math.PI) / 180, 0] } as never }] };
      return { result: { ok: true, id: node.id, rotationDeg: next, findings: findingsFor(nodes as Nodes, changes, node.id, config) }, changes };
    },

    duplicate_fixture: (nodes, input) => {
      const node = fixtureOrRefuse(nodes as Nodes, input.id);
      const id = nextFixtureId(nodes as Nodes);
      const th = node.rotation[1];
      const w = node.asset.dimensions[0];
      const copy: ItemNode = { ...structuredClone(node), id: id as ItemNode['id'], position: [node.position[0] + Math.cos(th) * w, node.position[1], node.position[2] - Math.sin(th) * w] };
      const changes: SceneChanges = { create: [node.parentId ? { node: copy, parentId: node.parentId } : { node: copy }] };
      return { result: { ok: true, id, findings: findingsFor(nodes as Nodes, changes, id, config) }, changes };
    },

    delete_fixture: (nodes, input) => {
      const node = fixtureOrRefuse(nodes as Nodes, input.id);
      return { result: { ok: true, id: node.id, findings: [] }, changes: { delete: [node.id] } };
    },

    apply_layout: (nodes, input) => {
      if (layoutKey(nodes as Nodes, input.items, config) !== input.key)
        refuse('stale_proposal', 'The room, the items or the planning numbers changed since this layout was proposed; propose it again.');
      for (const c of [...(input.changes.create ?? []).map((x) => x.node), ...(input.changes.update ?? []).map((x) => x.data as AnyNode)]) {
        const ref = fixtureRefOf(c);
        if (!ref) continue;
        const product = catalog().find((p) => p.id === ref.productId);
        if (!product || productRevision(product) !== ref.revision)
          refuse('stale_proposal', `${ref.productId} changed in the catalog since this layout was proposed; propose it again.`);
      }
      return { result: { ok: true }, changes: input.changes };
    },
  };
}
