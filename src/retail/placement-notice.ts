/**
 * Retail warnings while a fixture is dragged in Pascal's editor (plan step 4), through Pascal's own
 * extension point `NodeDefinition.placementNotice`: the geometric retail findings of the scene with the
 * node at its in-flight pose; of those that name it, the most direct (its own place before the access around it). A warning, never a block. Pure.
 */
import type { AnyNode } from '@pascal-app/core';
import { retailFindings } from './checks';
import { fixtureRefOf } from './fixture-node';
import { projectSnapshots } from './operations';

/** While dragging, the fixture's own place matters first; blocked access around it last. */
const NOTICE_ORDER: readonly string[] = [
  'retail_unknown_product',
  'retail_size_edited',
  'retail_outside_room',
  'retail_overlap',
  'retail_column',
  'retail_blocked_door',
  'retail_decompression',
  'retail_window_blocked',
  'retail_not_on_wall',
  'retail_access_blocked',
];
const rank = (type: string): number => {
  const i = NOTICE_ORDER.indexOf(type);
  return i < 0 ? NOTICE_ORDER.length : i;
};

export type LivePose = { position: [number, number, number]; rotation: number };

export function retailPlacementNotice(node: AnyNode, ctx: { nodes: Readonly<Record<string, AnyNode>>; live?: LivePose }): { line: string; detail?: string } | null {
  if (node.type !== 'item' || fixtureRefOf(node) === null) return null;
  const item = node as AnyNode & { position: [number, number, number]; rotation: [number, number, number] };
  const posed = ctx.live ? { ...item, position: ctx.live.position, rotation: [item.rotation[0], ctx.live.rotation, item.rotation[2]] } : item;
  const nodes = { ...ctx.nodes, [node.id]: posed as AnyNode } as Record<string, AnyNode>;
  const mine = retailFindings(nodes, projectSnapshots(nodes)).filter((f) => f.nodeIds.includes(node.id));
  const found = mine.sort((a, b) => rank(a.type) - rank(b.type))[0];
  return found ? { line: found.message, detail: found.type } : null;
}
