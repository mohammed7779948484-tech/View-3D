/**
 * Gate G4 of docs/plans/pascal-first-plan.md: Pascal's candidate search and spatial index on a
 * detached scene. Hand-worked cases in the L-shaped test shop; bare boxes in metres (no product).
 */
import { describe, expect, it } from 'vitest';
import { ItemNode } from '@pascal-app/core';
import {
  AGENT_OPERATIONS,
  addWallOpening,
  applySceneChanges,
  collectDoorKeepouts,
  findValidPlacement,
  generatePlacementCandidates,
} from '@pascal-app/core/agent-operations';
import { createSnapshotSpatialGrid } from '@pascal-app/core/spatial-grid';
import { measureUsage, setSdfChecks, usageShapes } from '@pascal-app/core/usage-field';
import shop from '../../app/renderer/pascal/l-shop.json';

const LEVEL = 'level_klt5zj8qlh3s0bx3';
type Nodes = Record<string, any>;
const ALONG = { x: 1, z: 0 };
const INWARD = { x: 0, z: 1 };
const ROOM = { minX: 0, maxX: 12.345, minZ: 0, maxZ: 8.76 };
const UNIT: [number, number, number] = [1.2, 1.5, 0.45];

/** The L shop with a 1.2 m door at the middle of wall 1 (x = 6.1725 on z = 0). */
function shopWithDoor(): Nodes {
  const nodes = structuredClone(shop.nodes) as Nodes;
  return applySceneChanges(nodes as never, addWallOpening(nodes as never, { kind: 'door', wallId: 'wall_lshop1', t: 0.5, width: 1.2, height: 2.1 }).changes) as Nodes;
}

describe('G4: candidates', () => {
  it('generatePlacementCandidates takes our own lateral and inset steps, in our order', () => {
    const c = generatePlacementCandidates({ x: 2, z: 0.3, rotationDeg: 0 }, { lateralsM: [0, 0.3, -0.3], insetsM: [0], along: ALONG, inward: INWARD });
    expect(c).toEqual([
      { x: 2, z: 0.3, rotationDeg: 0 },
      { x: 2.3, z: 0.3, rotationDeg: 0 },
      { x: 1.7, z: 0.3, rotationDeg: 0 },
    ]);
  });

  it('by default it steps INTO the room (0.25 m insets) before sliding 0.4 m along the wall: residential', () => {
    const c = generatePlacementCandidates({ x: 0, z: 0, rotationDeg: 0 }, { along: ALONG, inward: INWARD });
    expect(c.slice(0, 5)).toEqual([
      { x: 0, z: 0, rotationDeg: 0 },
      { x: 0, z: 0.25, rotationDeg: 0 },
      { x: 0, z: 0.5, rotationDeg: 0 },
      { x: 0, z: 0.75, rotationDeg: 0 },
      { x: -0.4, z: 0, rotationDeg: 0 },
    ]);
  });

  it('findValidPlacement: a unit against wall 1 in front of the door slides along the wall when insets are off', () => {
    // Keep-out (our 1.525 m approach, 0.455 m latch side): x 5.1125..7.2325. A 1.2 m unit centred at x clears it
    // when x + 0.6 <= 5.1125 - 0.02 margin... the first lateral step in our list that clears is -1.8 (x = 4.3725).
    const keep = collectDoorKeepouts(Object.values(shopWithDoor()) as never, { clearDepth: 1.525, sidePad: 0.455 }).map((k) => k.aabb);
    const r = findValidPlacement({
      primary: { x: 6.1725, z: 0.275, rotationDeg: 0 },
      dimensions: UNIT,
      doorKeepouts: keep,
      occupied: [],
      roomBounds: ROOM,
      along: ALONG,
      inward: INWARD,
      lateralsM: [0, -0.6, 0.6, -1.2, 1.2, -1.8, 1.8],
      insetsM: [0],
    });
    expect(r.candidate).toEqual({ x: 6.1725 - 1.8, z: 0.275, rotationDeg: 0 });
  });

  it('is deterministic and fast: 1000 calls give one answer, well under 1 ms each', () => {
    const keep = collectDoorKeepouts(Object.values(shopWithDoor()) as never).map((k) => k.aabb);
    const args = { primary: { x: 6.1725, z: 0.3, rotationDeg: 0 }, dimensions: UNIT, doorKeepouts: keep, occupied: [], roomBounds: ROOM, along: ALONG, inward: INWARD };
    const first = JSON.stringify(findValidPlacement(args));
    const t0 = performance.now();
    for (let i = 0; i < 1000; i++) expect(JSON.stringify(findValidPlacement(args))).toBe(first);
    expect((performance.now() - t0) / 1000).toBeLessThan(1);
  });
});

describe('G4: Pascal\'s own placement and index', () => {
  it('place_in_room sets a wall-bound piece 5 cm off the wall face (residential), so it cannot place a flush wall unit', () => {
    // Wall 6 runs along x = 0, 0.10 m thick (face at x = 0.05). A counter 0.4572 m deep, turned to face the room,
    // has its centre at 0.05 + 0.05 gap + 0.2286 = 0.3286; flush would be 0.2786.
    const asset = { id: 'test-counter', category: 'counter', name: 'counter', thumbnail: '/t.png', src: '/x.glb', dimensions: [1.2192, 1.524, 0.4572] };
    const out = AGENT_OPERATIONS.place_in_room(shopWithDoor() as never, { assetId: asset.id, zoneId: 'zone_bdgrfgndi2bnio2w' } as never, { activeLevelId: LEVEL, catalog: [asset] } as never);
    const node = out.changes!.create![0]!.node as { position: number[] };
    expect(node.position[0]).toBeCloseTo(0.3286, 4);
  });

  it('createSnapshotSpatialGrid reads obstacles through the node registry: with no kind registered (a worker without @pascal-app/nodes) a placed item is no obstacle', () => {
    // canPlaceOnFloorFootprints asks nodeRegistry.get(type).capabilities.floorPlaced; the app registers the kinds
    // from @pascal-app/nodes (a React/three package) in the page. Its test is plan boxes (footprintBoundsXZ), as G2.
    const nodes = shopWithDoor();
    const item = ItemNode.parse({ id: 'item_a', parentId: LEVEL, position: [3, 0, 3], asset: { id: 'b', category: 't', name: 'a', thumbnail: '/t.png', src: '/x.glb', dimensions: UNIT } });
    nodes[item.id] = item;
    nodes[LEVEL].children.push(item.id);
    const grid = createSnapshotSpatialGrid(() => nodes as never, () => LEVEL);
    expect(grid.canPlaceOnFloor(LEVEL, [3.5, 0, 3], UNIT, [0, 0, 0])).toEqual({ valid: true, conflictIds: [] });
    // Two drafts placed at once are still checked against each other by their boxes.
    expect(grid.canPlaceOnFloorFootprints(LEVEL, [
      { position: [8, 0, 3], dimensions: UNIT, rotation: [0, 0, 0] },
      { position: [8.5, 0, 3], dimensions: UNIT, rotation: [0, 0, 0] },
    ]).valid).toBe(false);
  });

  it('the Usage Field is a validator, not an inner-loop check: one measure of 30 fixtures takes tens to hundreds of ms', () => {
    const nodes = shopWithDoor();
    for (let i = 0; i < 30; i++) {
      const it = ItemNode.parse({ id: `item_${i}`, parentId: LEVEL, position: [1 + (i % 6) * 1.8, 0, 2 + Math.floor(i / 6) * 1.3], asset: { id: 'b', category: 't', name: 'b', thumbnail: '/t.png', src: '/x.glb', dimensions: UNIT } });
      nodes[it.id] = it;
      nodes[LEVEL].children.push(it.id);
    }
    setSdfChecks(true);
    const t0 = performance.now();
    measureUsage(nodes as never, usageShapes(nodes as never), { cell: 0.05 });
    const ms = performance.now() - t0;
    // Recorded, not a budget: ~95 ms at 5 cm and ~250 ms at 2 cm on the CI-class container (2026-12-02).
    expect(ms).toBeGreaterThan(10);
  });
});
