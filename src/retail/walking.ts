/**
 * Retail walking findings (plan step 2.2), measured with Pascal's Usage Field as gate G3 proved: each
 * fixture's access zone becomes a probe zone in a detached copy of the scene, the entrances are
 * widened there so a doorway never bounds the reading, and `measureUsage` gives the widest way's
 * width from each entrance to each zone. Our thresholds (src/rules/config.ts) judge the readings.
 * The scene passed in is never changed. Deterministic.
 */
import { ZoneNode } from '@pascal-app/core';
import type { AnyNode, ItemNode } from '@pascal-app/core';
import { planFootprintCorners } from '@pascal-app/core/plan-footprint';
import { measureUsage, setSdfChecks, usageShapes } from '@pascal-app/core/usage-field';
import { defaultConfig } from '../rules/index';
import type { PlanningConfig } from '../rules/index';
import { fixtureRefOf } from './fixture-node';
import type { ProductSnapshot } from './product-snapshot';

export type WalkingFindingType = 'retail_aisle_narrow' | 'retail_unreachable' | 'retail_main_aisle';
export type WalkingFinding = {
  type: WalkingFindingType;
  message: string;
  severity: 'warning';
  nodeIds: string[];
  side: 'front' | 'back';
  who: 'customer' | 'staff';
  widthM: number;
  thresholdM: number;
  fromDoorId: string | null;
};
export type AccessZone = { side: 'front' | 'back'; who: 'customer' | 'staff'; depthM: number; ring: [number, number][] };

type Nodes = Record<string, AnyNode>;
/** Micrometres in a metre; dividing (not multiplying by 1e-6) gives the nearest double, e.g. exactly 0.915. */
const UM_PER_M = 1e6;
/** Pascal refines a passage to the millimetre: a reading within half of it of the threshold passes. */
const READING_TOLERANCE_M = 0.0005;
/** An entrance in the measuring copy is at least the main aisle plus this, so its jambs never bound a reading. */
const ENTRANCE_WIDENING_M = 0.1;

/** The floor that must stay walkable next to a fixture, in Pascal's plan frame (front = local +z). */
export function fixtureAccessZones(node: ItemNode, snapshot: ProductSnapshot, config: PlanningConfig = defaultConfig): AccessZone[] {
  const product = snapshot.product;
  const [w, , d] = node.asset.dimensions;
  const theta = node.rotation[1];
  const front: [number, number] = [Math.sin(theta), Math.cos(theta)];
  const zone = (who: AccessZone['who'], side: AccessZone['side'], depthUm: number): AccessZone => {
    const depthM = depthUm / UM_PER_M;
    const reach = (side === 'front' ? 1 : -1) * (d / 2 + depthM / 2);
    const centre: [number, number, number] = [node.position[0] + front[0] * reach, 0, node.position[2] + front[1] * reach];
    return { who, side, depthM, ring: planFootprintCorners(centre, [w, 0, depthM], -theta) as [number, number][] };
  };
  switch (product.placement) {
    case 'island':
      return [zone('customer', 'front', config.secondaryAisleUm), zone('customer', 'back', config.secondaryAisleUm)];
    case 'counter':
      return [zone('customer', 'front', config.mainAisleUm), zone('staff', 'back', config.staffSpaceUm)];
    case 'wall':
    case 'freestanding': {
      const customer = zone('customer', 'front', Math.max(product.clearances.frontUm, config.secondaryAisleUm));
      return product.serviceSide === 'rear' ? [customer, zone('staff', 'back', config.staffSpaceUm)] : [customer];
    }
  }
}

type Probe = { id: string; fixture: ItemNode; zone: AccessZone; isCounter: boolean };

/**
 * Each probe zone's reading from one entrance. Our aisle rules judge the floor inside the shop, as the
 * legacy rule measured from a point just inside the door: a reading bounded by an entrance door is the
 * doorway's (judged by its own rule) and counts as clear. Floor not reached at all reads 0.
 */
function measureFrom(copy: Nodes, entranceDoorId: string | undefined, entrances: ReadonlySet<string>): { doorId: string | null; widths: Map<string, number> } {
  setSdfChecks(true);
  const m = measureUsage(copy as never, usageShapes(copy as never), entranceDoorId ? { entranceDoorId } : {});
  const widths = new Map<string, number>();
  for (const room of m.groups.flatMap((g) => g.rooms)) {
    const byDoorway = room.passage?.by.some((b) => entrances.has(b.nodeId)) === true;
    widths.set(room.roomId, !room.reached ? 0 : byDoorway ? Infinity : (room.passage?.width ?? 0));
  }
  return { doorId: m.entranceDoorId, widths };
}

function widen(copy: Nodes, doorId: string, minWidth: number): void {
  const door = copy[doorId] as (AnyNode & { width?: number }) | undefined;
  if (door && typeof door.width === 'number' && door.width < minWidth) copy[doorId] = { ...door, width: minWidth } as AnyNode;
}

export function walkingFindings(nodes: Nodes, snapshots: readonly ProductSnapshot[], config: PlanningConfig = defaultConfig): WalkingFinding[] {
  const ids = Object.keys(nodes).sort();
  const probes: Probe[] = [];
  for (const id of ids) {
    const node = nodes[id]!;
    const ref = node.type === 'item' ? fixtureRefOf(node) : null;
    const snapshot = ref && snapshots.find((s) => s.productId === ref.productId && s.revision === ref.revision);
    if (!snapshot) continue;
    const fixture = node as ItemNode;
    for (const zone of fixtureAccessZones(fixture, snapshot, config))
      probes.push({ id: `zone_probe_${fixture.id}_${zone.side}`, fixture, zone, isCounter: snapshot.product.placement === 'counter' });
  }
  if (probes.length === 0) return [];

  const copy: Nodes = structuredClone(nodes);
  for (const p of probes) {
    const levelId = p.fixture.parentId!;
    copy[p.id] = ZoneNode.parse({ id: p.id, parentId: levelId, name: p.id, polygon: p.zone.ring }) as AnyNode;
    const level = copy[levelId] as AnyNode & { children: string[] };
    copy[levelId] = { ...level, children: [...level.children, p.id] } as AnyNode;
  }
  const minDoor = config.mainAisleUm / UM_PER_M + ENTRANCE_WIDENING_M;
  let entrances = ids.filter((id) => nodes[id]!.type === 'door' && (nodes[id]!.metadata as { retail?: { entrance?: unknown } })?.retail?.entrance === true);
  if (entrances.length === 0) {
    // None marked: Pascal's own choice of entrance, found first, then widened like a marked one.
    const found = measureFrom(copy, undefined, new Set()).doorId;
    entrances = found ? [found] : [];
  }
  for (const id of entrances) widen(copy, id, minDoor);
  const entranceSet = new Set(entrances);
  const readings = entrances.length > 0 ? entrances.map((id) => measureFrom(copy, id, entranceSet)) : [measureFrom(copy, undefined, entranceSet)];
  const main = readings[0]!;

  const out: WalkingFinding[] = [];
  const secondary = config.secondaryAisleUm / UM_PER_M;
  const passage = config.staffPassageUm / UM_PER_M;
  const mainAisle = config.mainAisleUm / UM_PER_M;
  const passes = (width: number, threshold: number): boolean => width >= threshold - READING_TOLERANCE_M;
  for (const p of probes) {
    let width = Infinity;
    let from: string | null = null;
    for (const r of readings) {
      const w = r.widths.get(p.id) ?? 0;
      if (w < width) [width, from] = [w, r.doorId];
    }
    const name = `"${p.fixture.name ?? p.fixture.id}" (${p.fixture.id})`;
    const base = { severity: 'warning' as const, nodeIds: [p.fixture.id], side: p.zone.side, who: p.zone.who, widthM: width, fromDoorId: from };
    const mm = (m: number): string => `${Math.round(m * 1000)} mm`;
    if (p.zone.who === 'staff') {
      if (!passes(width, passage))
        out.push({ ...base, type: 'retail_unreachable', thresholdM: passage, message: `Staff cannot get behind ${name}: the way in is narrower than ${mm(passage)}.` });
    } else if (!passes(width, passage)) {
      out.push({ ...base, type: 'retail_unreachable', thresholdM: secondary, message: `Customers cannot walk from the entrance to ${name}.` });
    } else if (!passes(width, secondary)) {
      out.push({ ...base, type: 'retail_aisle_narrow', thresholdM: secondary, message: `The way from the entrance to ${name} is narrower than ${mm(secondary)} somewhere.` });
    } else if (p.isCounter && p.zone.side === 'front') {
      const fromMain = main.widths.get(p.id) ?? 0;
      if (!passes(fromMain, mainAisle))
        out.push({ ...base, type: 'retail_main_aisle', widthM: fromMain, fromDoorId: main.doorId, thresholdM: mainAisle, message: `The main aisle from the entrance to ${name} is narrower than ${mm(mainAisle)} somewhere.` });
    }
  }
  const key = (f: WalkingFinding): string => `${f.type}|${f.nodeIds.join(',')}|${f.side}`;
  return out.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}
