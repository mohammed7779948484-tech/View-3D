/**
 * Plan step 4 (docs/plans/pascal-first-plan.md): retail warnings while dragging a fixture, through
 * Pascal's own `NodeDefinition.placementNotice(node, { nodes, live })` extension point. Pure: the live
 * pose is merged on a copy. Expected values worked out by hand beside each case.
 *
 * Showcase 'nhf-6ft-extra-view-showcase': 1.8288 m wide, 0.5588 m deep (half sizes 0.9144 x 0.2794).
 * Wall unit 'nhf-s-1': 1.2192 x 0.508 m; placed at (4, 0.3) it snaps flush to wall 1 (z = 0), centre z 0.304, rotation 0.
 * L shop: x 0..12.345, z 0..5.545 plus x 0..8.24, z 5.545..8.76.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { ItemNode } from '@pascal-app/core';
import useScene from '@pascal-app/core/store';
import shop from '../../app/renderer/pascal/l-shop.json';
import { seedProducts } from '../../src/catalog/index';
import type { Product } from '../../src/core/index';
import { retailOperations, retailPlacementNotice } from '../../src/retail/index';

const LEVEL = 'level_klt5zj8qlh3s0bx3';
const ctx = { activeLevelId: LEVEL };
const SHOWCASE = 'nhf-6ft-extra-view-showcase';
const WALL_UNIT = 'nhf-s-1';

type Nodes = Record<string, any>;
let nodes: Nodes;

beforeEach(() => {
  const catalog = structuredClone(seedProducts) as Product[];
  const ops = retailOperations(() => catalog);
  useScene.getState().setScene(structuredClone(shop.nodes) as never, [...shop.rootNodeIds] as never);
  const place = (productId: string, x: number, z: number) => {
    const out = (ops.place_fixture as any)(useScene.getState().nodes, { productId, variantId: 'default', x, z }, ctx);
    useScene.getState().applyNodeChanges(out.changes as never);
  };
  place(SHOWCASE, 4, 3); // item_fx1
  place(SHOWCASE, 9, 3); // item_fx2, well apart from fx1
  place(WALL_UNIT, 4, 0.3); // item_fx3, flush on wall 1
  nodes = structuredClone(useScene.getState().nodes) as Nodes;
});

describe('retailPlacementNotice', () => {
  it('a well-placed showcase, stored pose, gives null', () => {
    expect(retailPlacementNotice(nodes.item_fx1, { nodes })).toBeNull();
  });

  it('a live pose on the first showcase names both and says retail_overlap; the stored pose gives null', () => {
    // fx2 live at (4.2, 3): 0.2 m from fx1 along x, rectangles 1.8288 m wide overlap by 1.6288 m.
    const notice = retailPlacementNotice(nodes.item_fx2, { nodes, live: { position: [4.2, 0, 3], rotation: 0 } });
    expect(notice).not.toBeNull();
    expect(notice!.detail).toBe('retail_overlap');
    expect(notice!.line).toContain('item_fx1');
    expect(notice!.line).toContain('item_fx2');
    expect(retailPlacementNotice(nodes.item_fx2, { nodes })).toBeNull();
  });

  it('a live pose outside the room is retail_outside_room', () => {
    // x 8.0856..9.9144, z 5.6206..6.1794 at (9, 5.9): crosses the L notch (x beyond 8.24 at z > 5.545).
    const notice = retailPlacementNotice(nodes.item_fx2, { nodes, live: { position: [9, 0, 5.9], rotation: 0 } });
    expect(notice?.detail).toBe('retail_outside_room');
    expect(notice!.line).toContain('item_fx2');
  });

  it('a live rotation of a quarter turn takes a wall unit off its wall: retail_not_on_wall', () => {
    expect(retailPlacementNotice(nodes.item_fx3, { nodes })).toBeNull();
    // Turned 90 degrees it spans z = centre +- 0.6096 (its 1.2192 m width): at z 0.304 it would go through
    // wall 1 (outside the room wins), so the live pose is moved in to z = 1.0 (z 0.39..1.61, inside), where
    // its back corners lie across x = 4.254, away from every wall.
    const notice = retailPlacementNotice(nodes.item_fx3, { nodes, live: { position: [4, 0, 1.0], rotation: Math.PI / 2 } });
    expect(notice?.detail).toBe('retail_not_on_wall');
    expect(notice!.line).toContain('item_fx3');
  });

  it('a plain item and a wall node give null', () => {
    const plain = ItemNode.parse({
      id: 'item_plain',
      position: [4, 0, 3],
      asset: { id: 'box', category: 'test', name: 'plain', thumbnail: '', src: 'asset://x', dimensions: [1, 1, 1] },
    });
    const withPlain = { ...nodes, item_plain: { ...plain, parentId: LEVEL } };
    expect(retailPlacementNotice(plain as never, { nodes: withPlain, live: { position: [4, 0, 3], rotation: 0 } })).toBeNull();
    expect(retailPlacementNotice(nodes.wall_lshop1, { nodes })).toBeNull();
  });

  it('does not mutate the nodes', () => {
    const before = structuredClone(nodes);
    retailPlacementNotice(nodes.item_fx2, { nodes, live: { position: [4.2, 0, 3], rotation: 1 } });
    expect(nodes).toEqual(before);
  });
});
