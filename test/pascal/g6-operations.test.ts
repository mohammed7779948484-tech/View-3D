/**
 * Gate G6 of docs/plans/pascal-first-plan.md: scene operations. Pascal's agent operations plan an
 * edit as `{ result, changes }` without touching a store; the host applies `changes` with the
 * store's `applyNodeChanges` (one undo step); refusals throw `AgentRefusal` with a code.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { ItemNode } from '@pascal-app/core';
import useScene, { getSceneDocument } from '@pascal-app/core/store';
import { AGENT_OPERATIONS as OPS, mergeSceneChanges } from '@pascal-app/core/agent-operations';
import { isAgentRefusal } from '@pascal-app/core/agent-tools';
import shop from '../../app/renderer/pascal/l-shop.json';

const LEVEL = 'level_klt5zj8qlh3s0bx3';
const ctx = { activeLevelId: LEVEL };
const nodes = () => useScene.getState().nodes as never;
const past = () => useScene.temporal.getState().pastStates.length;
const fixture = (id: string, x: number, z: number) =>
  ItemNode.parse({ id, position: [x, 0, z], metadata: { retail: { productId: 'p', variantId: 'v', revision: 'r' } }, asset: { id: 'b', category: 't', name: id, thumbnail: '/t.png', src: '/x.glb', dimensions: [1.2, 1.5, 0.45] } });

beforeEach(() => {
  useScene.getState().setScene(structuredClone(shop.nodes) as never, [...shop.rootNodeIds] as never);
  useScene.getState().createNode(fixture('item_f1', 3, 3) as never, LEVEL as never);
  useScene.temporal.getState().clear();
});

describe('G6: operations plan, the host applies', () => {
  it('move_node: to is [x, z], rotation in degrees; planning leaves the store as it was; applying is one undo step', () => {
    const out = OPS.move_node(nodes(), { id: 'item_f1', to: [5, 4], rotation: 90 }, ctx);
    expect(out.changes).toEqual({ update: [{ id: 'item_f1', data: { position: [5, 0, 4], rotation: [0, Math.PI / 2, 0] } }] });
    expect((useScene.getState().nodes as any).item_f1.position).toEqual([3, 0, 3]);
    useScene.getState().applyNodeChanges(out.changes as never);
    expect(past()).toBe(1);
    useScene.temporal.getState().undo();
    expect((useScene.getState().nodes as any).item_f1.position).toEqual([3, 0, 3]);
  });

  it('is deterministic for moves: the same call twice gives the same outcome', () => {
    const a = OPS.move_node(nodes(), { id: 'item_f1', to: [5, 4], rotation: 90 }, ctx);
    expect(JSON.stringify(OPS.move_node(nodes(), { id: 'item_f1', to: [5, 4], rotation: 90 }, ctx))).toBe(JSON.stringify(a));
  });

  it('duplicate_node copies metadata.retail, but gives each copy a new random id (not deterministic)', () => {
    const a = OPS.duplicate_node(nodes(), { ids: ['item_f1'], offset: [1, 0, 0] }, ctx);
    const b = OPS.duplicate_node(nodes(), { ids: ['item_f1'], offset: [1, 0, 0] }, ctx);
    const copy = a.changes!.create![0]!.node as any;
    expect(copy.metadata.retail).toEqual({ productId: 'p', variantId: 'v', revision: 'r' });
    expect(copy.position).toEqual([4, 0, 3]);
    expect(copy.id).not.toBe(b.changes!.create![0]!.node.id);
  });

  it('several operations merged with mergeSceneChanges apply as ONE undo step', () => {
    const move = OPS.move_node(nodes(), { id: 'item_f1', to: [5, 4] }, ctx);
    const dup = OPS.duplicate_node(nodes(), { ids: ['item_f1'], offset: [0, 0, 2] }, ctx);
    useScene.getState().applyNodeChanges(mergeSceneChanges([move.changes!, dup.changes!]) as never);
    expect(past()).toBe(1);
    expect(Object.keys(useScene.getState().nodes).filter((k) => k.startsWith('item_'))).toHaveLength(2);
    useScene.temporal.getState().undo();
    expect(Object.keys(useScene.getState().nodes).filter((k) => k.startsWith('item_'))).toEqual(['item_f1']);
  });

  it('a refusal throws AgentRefusal with a code, and the store is unchanged', () => {
    let error: unknown;
    try {
      OPS.delete_node(nodes(), { id: 'item_none' }, ctx);
    } catch (e) {
      error = e;
    }
    expect(isAgentRefusal(error)).toBe(true);
    expect(typeof (error as { code: string }).code).toBe('string');
    expect(past()).toBe(0);
  });

  it('delete_node then undo restores the fixture byte for byte', () => {
    const before = JSON.stringify(getSceneDocument());
    useScene.getState().applyNodeChanges(OPS.delete_node(nodes(), { id: 'item_f1' }, ctx).changes as never);
    expect((useScene.getState().nodes as any).item_f1).toBeUndefined();
    useScene.temporal.getState().undo();
    expect(JSON.stringify(getSceneDocument())).toBe(before);
  });
});
