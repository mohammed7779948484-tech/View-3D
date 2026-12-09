/**
 * Wall units snap on release (owner, 2026-12-09). Pascal's move tool commits a dropped pose as one
 * undo step; when the editor's moving node goes back to null we replace that pose by the wall unit's
 * flush pose (`snapOnDrop`) with history paused, so the snap belongs to the drop's undo step: undo
 * goes back to before the drop, redo gives the snapped pose (zundo: undo moves the current state to
 * `futureStates`). Placement warnings while dragging stay Pascal's `placementNotice`.
 */
import useScene from '@pascal-app/core/store';
import type { AnyNode, AnyNodeId } from '@pascal-app/core';
import { snapOnDrop } from '../../../src/retail/index';

type Nodes = Record<string, AnyNode>;
type Pose = { position: readonly number[]; rotation: unknown };
/** A zustand-like store (Pascal's `useInteractionScope`) and how to read the node being moved from its state. */
type StoreLike<S> = { getState(): S; subscribe(listener: (state: S, prev: S) => void): () => void };
type Moving = { id: string } | null;

/** Moves a dropped wall unit flush on its wall inside the last undo step. True when it moved. */
export function settleDrop(id: string): boolean {
  const snap = snapOnDrop(useScene.getState().nodes as unknown as Nodes, id);
  if (snap === null) return false;
  const history = useScene.temporal.getState();
  const tracking = history.isTracking;
  history.pause();
  try {
    useScene.getState().updateNode(id as AnyNodeId, snap as never);
  } finally {
    if (tracking) useScene.temporal.getState().resume();
  }
  return true;
}

const poseOf = (id: string): Pose | null => {
  const node = (useScene.getState().nodes as unknown as Nodes)[id] as (AnyNode & Pose) | undefined;
  return node ? { position: node.position, rotation: node.rotation } : null;
};
const samePose = (a: Pose | null, b: Pose | null): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Settles each node the editor drops: when the moving node goes back to null with a changed pose. A
 * cancelled move (pose unchanged) is left alone. Pascal 1.1.6 keeps the moving node in
 * `useInteractionScope` (`setMovingNode` drives it); `movingOf` reads it from that store's state.
 */
export function watchDrops<S>(store: StoreLike<S>, movingOf: (state: S) => Moving = (state) => (state as { movingNode: Moving }).movingNode): () => void {
  let started: { id: string; pose: Pose | null } | null = null;
  return store.subscribe((state) => {
    const now = movingOf(state);
    if (now !== null) {
      if (started?.id !== now.id) started = { id: now.id, pose: poseOf(now.id) };
      return;
    }
    const moved = started;
    started = null;
    if (moved !== null && !samePose(moved.pose, poseOf(moved.id))) settleDrop(moved.id);
  });
}
