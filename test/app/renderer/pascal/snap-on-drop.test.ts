/**
 * Wall units snap on release, in the same undo step (owner decision). The editor's move tool writes the
 * dropped pose as one tracked update; `settleDrop` then replaces that pose by the snapped one without adding a
 * second undo step, and `watchDrops` calls it when the editor's moving node goes back to null.
 *
 * Setup: wall unit 'nhf-s-1' (48 x 20 in: depth 0.508 m, half depth 0.254 m) placed at (3, 0.4) lands at
 * z = 0.05 + 0.254 = 0.304 (wall 1 face z 0.05, centred 0.1 m thick wall at z 0). A drop at (5, 0.35) has its back
 * 0.35 - 0.254 = 0.096 m from the face (< 0.3 m), so it settles at z 0.304, x 5.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import useScene from '@pascal-app/core/store';
import shop from '../../../../app/renderer/pascal/l-shop.json';
import { seedProducts } from '../../../../src/catalog/index';
import type { Product } from '../../../../src/core/index';
import { retailOperations } from '../../../../src/retail/index';
import { settleDrop, watchDrops } from '../../../../app/renderer/pascal/snap-on-drop';

const LEVEL = 'level_klt5zj8qlh3s0bx3';
const nodes = () => useScene.getState().nodes as any;
const temporal = () => useScene.temporal.getState();
const drop = (data: object) => useScene.getState().updateNode('item_fx1', data as never);

beforeEach(() => {
  const ops = retailOperations(() => structuredClone(seedProducts) as Product[]);
  useScene.getState().setScene(structuredClone(shop.nodes) as never, [...shop.rootNodeIds] as never);
  temporal().clear();
  const out = (ops.place_fixture as any)(nodes(), { productId: 'nhf-s-1', variantId: 'default', x: 3, z: 0.4 }, { activeLevelId: LEVEL });
  useScene.getState().applyNodeChanges(out.changes as never);
  temporal().clear();
});

describe('settleDrop', () => {
  it('snaps the dropped unit to z 0.304 inside the drop undo step: one past state, undo gives the pose before the drop, redo the snapped drop', () => {
    drop({ position: [5, 0, 0.35] });
    expect(temporal().pastStates.length).toBe(1);
    expect(settleDrop('item_fx1')).toBe(true);
    expect(nodes().item_fx1.position[0]).toBeCloseTo(5, 9);
    expect(nodes().item_fx1.position[2]).toBeCloseTo(0.304, 9);
    expect(temporal().pastStates.length).toBe(1);
    temporal().undo();
    expect(nodes().item_fx1.position[0]).toBeCloseTo(3, 9);
    expect(nodes().item_fx1.position[2]).toBeCloseTo(0.304, 9);
    temporal().redo();
    expect(nodes().item_fx1.position[0]).toBeCloseTo(5, 9);
    expect(nodes().item_fx1.position[2]).toBeCloseTo(0.304, 9);
  });

  it('leaves temporal tracking as it found it: paused stays paused, on stays on', () => {
    temporal().pause();
    drop({ position: [5, 0, 0.35] });
    expect(settleDrop('item_fx1')).toBe(true);
    expect(useScene.temporal.getState().isTracking).toBe(false);
    temporal().resume();
    drop({ position: [6, 0, 0.35] });
    expect(settleDrop('item_fx1')).toBe(true);
    expect(useScene.temporal.getState().isTracking).toBe(true);
    expect(nodes().item_fx1.position[2]).toBeCloseTo(0.304, 9);
  });

  it('a unit already flush gives false and changes nothing (same nodes object)', () => {
    const before = nodes();
    expect(settleDrop('item_fx1')).toBe(false);
    expect(nodes()).toBe(before);
  });
});

type Moving = { id: string } | null;
type FakeState = { movingNode: Moving };
/** A tiny zustand-like store holding only `movingNode`. */
function fakeEditor() {
  let state: FakeState = { movingNode: null };
  const listeners = new Set<(s: FakeState, p: FakeState) => void>();
  return {
    getState: () => state,
    subscribe(listener: (s: FakeState, p: FakeState) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setMoving(m: Moving) {
      const prev = state;
      state = { movingNode: m };
      for (const l of [...listeners]) l(state, prev);
    },
  };
}

describe('watchDrops', () => {
  it('settles the moved unit when movingNode goes back to null: z 0.304', () => {
    const editor = fakeEditor();
    const stop = watchDrops(editor as never);
    editor.setMoving({ id: 'item_fx1' });
    drop({ position: [5, 0, 0.35] });
    editor.setMoving(null);
    expect(nodes().item_fx1.position[0]).toBeCloseTo(5, 9);
    expect(nodes().item_fx1.position[2]).toBeCloseTo(0.304, 9);
    stop();
  });

  it('a cancelled move (set and cleared with no drop) leaves an earlier out-of-line edit at z 0.35', () => {
    const editor = fakeEditor();
    const stop = watchDrops(editor as never);
    drop({ position: [5, 0, 0.35] }); // made while not moving
    editor.setMoving({ id: 'item_fx1' });
    editor.setMoving(null);
    expect(nodes().item_fx1.position[2]).toBeCloseTo(0.35, 9);
    stop();
  });

  it('the returned function unsubscribes: a drop afterwards does nothing', () => {
    const editor = fakeEditor();
    const stop = watchDrops(editor as never);
    stop();
    editor.setMoving({ id: 'item_fx1' });
    drop({ position: [5, 0, 0.35] });
    editor.setMoving(null);
    expect(nodes().item_fx1.position[2]).toBeCloseTo(0.35, 9);
  });
});
