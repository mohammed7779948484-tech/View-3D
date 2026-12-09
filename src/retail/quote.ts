/**
 * Bill of materials and quote (plan step 5): from the scene's fixtures and the project's product
 * snapshots, never the live catalog. Integer cents; an unknown price is never summed, an unverified
 * one is marked; the total is final only when every line is priced and verified.
 */
import type { AnyNode } from '@pascal-app/core';
import { fixtureRefOf } from './fixture-node';
import { projectSnapshots } from './operations';

export type BomLine = {
  productId: string;
  variantId: string;
  name: string;
  variantLabel: string;
  quantity: number;
  unitPriceCents: number | null;
  lineTotalCents: number | null;
  price: 'verified' | 'unverified' | 'unknown';
};
export type Bom = { lines: BomLine[]; knownTotalCents: number; unpricedQuantity: number; unverifiedLines: number; complete: boolean };

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function billOfMaterials(nodes: Record<string, AnyNode>): Bom {
  const snapshots = projectSnapshots(nodes);
  const lines = new Map<string, BomLine>();
  for (const id of Object.keys(nodes).sort()) {
    const ref = fixtureRefOf(nodes[id]);
    if (!ref) continue;
    const key = `${ref.productId}\u0000${ref.variantId}\u0000${ref.revision}`;
    const line = lines.get(key);
    if (line) {
      line.quantity += 1;
      continue;
    }
    const product = snapshots.find((s) => s.productId === ref.productId && s.revision === ref.revision)?.product;
    const variant = product?.variants.find((v) => v.id === ref.variantId);
    const unit = product?.priceCents ?? null;
    lines.set(key, {
      productId: ref.productId,
      variantId: ref.variantId,
      name: product?.name ?? ref.productId,
      variantLabel: variant?.label ?? ref.variantId,
      quantity: 1,
      unitPriceCents: unit,
      lineTotalCents: null,
      price: unit === null || !product ? 'unknown' : product.verification === 'verified' ? 'verified' : 'unverified',
    });
  }
  const sorted = [...lines.values()]
    .map((l) => ({ ...l, lineTotalCents: l.unitPriceCents === null ? null : l.unitPriceCents * l.quantity }))
    .sort((a, b) => cmp(a.name, b.name) || cmp(a.variantLabel, b.variantLabel) || cmp(a.productId, b.productId));
  const knownTotalCents = sorted.reduce((sum, l) => sum + (l.lineTotalCents ?? 0), 0);
  const unpricedQuantity = sorted.reduce((sum, l) => sum + (l.unitPriceCents === null ? l.quantity : 0), 0);
  const unverifiedLines = sorted.filter((l) => l.price === 'unverified').length;
  return { lines: sorted, knownTotalCents, unpricedQuantity, unverifiedLines, complete: sorted.every((l) => l.price === 'verified') };
}
