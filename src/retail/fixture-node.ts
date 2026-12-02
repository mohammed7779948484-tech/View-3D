/**
 * A placed fixture is a native Pascal ItemNode (gate G1, decision 0009 decision 6). It carries the
 * product id, variant id and product revision in `metadata.retail`; its size is derived from the
 * project's product snapshot and is not independently editable.
 */
import { ItemNode } from '@pascal-app/core';
import type { ProductSnapshot } from './product-snapshot';

export type FixtureRef = { productId: string; variantId: string; revision: string };

/** Metres per micrometre: the catalog keeps integer micrometres, Pascal's scene metres. */
const M_PER_UM = 1e-6;
/** A stored size may differ from the snapshot's by float noise only; half a micrometre is far below the 1 mm rule. */
const SIZE_TOLERANCE_M = 0.5e-6;
/** Fixtures carry no 3D model yet; a local placeholder URL Pascal's schema accepts (never fetched remotely). */
const FIXTURE_MODEL_SRC = 'asset://view3d/fixture-box';

export type FixtureNodeResult =
  | { ok: true; node: ItemNode }
  | { ok: false; code: 'unknown-variant' | 'unknown-size'; message: string };

export function fixtureNode(args: {
  snapshot: ProductSnapshot;
  variantId: string;
  id: string;
  x: number;
  z: number;
  rotationDeg: number;
}): FixtureNodeResult {
  const { product, revision } = args.snapshot;
  const variant = product.variants.find((v) => v.id === args.variantId);
  if (variant === undefined)
    return { ok: false, code: 'unknown-variant', message: `${product.id} has no variant ${args.variantId}` };
  if (variant.widthUm === null || variant.depthUm === null || variant.heightUm === null)
    return { ok: false, code: 'unknown-size', message: `${product.id} (${variant.id}) has an unknown size and cannot be placed` };
  const ref: FixtureRef = { productId: product.id, variantId: variant.id, revision };
  const node = ItemNode.parse({
    id: args.id,
    name: product.name,
    position: [args.x, 0, args.z],
    rotation: [0, (args.rotationDeg * Math.PI) / 180, 0],
    scale: [1, 1, 1],
    metadata: { retail: ref },
    asset: {
      id: `${product.id}:${variant.id}`,
      category: product.category,
      name: product.name,
      thumbnail: '',
      src: FIXTURE_MODEL_SRC,
      dimensions: [variant.widthUm * M_PER_UM, variant.heightUm * M_PER_UM, variant.depthUm * M_PER_UM],
    },
  });
  return { ok: true, node };
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** The product reference a fixture node carries, or null for any other node. */
export function fixtureRefOf(node: unknown): FixtureRef | null {
  if (node === null || typeof node !== 'object') return null;
  const { type, metadata } = node as { type?: unknown; metadata?: unknown };
  if (type !== 'item' || metadata === null || typeof metadata !== 'object') return null;
  const retail = (metadata as { retail?: unknown }).retail;
  if (retail === null || typeof retail !== 'object') return null;
  const { productId, variantId, revision } = retail as Record<string, unknown>;
  if (!isText(productId) || !isText(variantId) || !isText(revision)) return null;
  return { productId, variantId, revision };
}

export type FixtureSizeProblem = { code: 'unknown-product' | 'size-edited'; message: string };

/** Whether a fixture still has its product's size: its snapshot exists, scale is 1, dimensions match. */
export function fixtureSizeProblem(node: ItemNode, snapshots: readonly ProductSnapshot[]): FixtureSizeProblem | null {
  const ref = fixtureRefOf(node);
  const snapshot = ref && snapshots.find((s) => s.productId === ref.productId && s.revision === ref.revision);
  const variant = ref && snapshot?.product.variants.find((v) => v.id === ref.variantId);
  if (!ref || !variant || variant.widthUm === null || variant.depthUm === null || variant.heightUm === null)
    return { code: 'unknown-product', message: `${node.id} names no product of this project` };
  const expected = [variant.widthUm * M_PER_UM, variant.heightUm * M_PER_UM, variant.depthUm * M_PER_UM];
  const scaled = node.scale.some((s) => s !== 1);
  const resized = expected.some((v, i) => Math.abs((node.asset.dimensions[i] ?? Number.NaN) - v) > SIZE_TOLERANCE_M);
  if (scaled || resized)
    return { code: 'size-edited', message: `${node.id} no longer has the size of ${ref.productId} (${ref.variantId})` };
  return null;
}
