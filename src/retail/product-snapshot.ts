/**
 * Product snapshots (decision 0009, decision 6): a project keeps each product revision it uses, so a
 * catalog edit never changes a saved project. The revision is derived from the product's content.
 */
import type { Product } from '../core/index';

export type ProductSnapshot = { productId: string; revision: string; product: Product };

/** JSON with object keys sorted, so the text depends only on the content, never on key order. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

/** FNV-1a, 64 bits, over the UTF-16 code units of the text: a stable content key, not a security hash. */
function fnv1a64(text: string): string {
  let hash = FNV64_OFFSET;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * FNV64_PRIME) & MASK64;
  }
  return hash.toString(16).padStart(16, '0');
}

/** The product's revision: 16 hex characters derived from its whole content. */
export const productRevision = (product: Product): string => fnv1a64(canonicalJson(product));

/** A frozen copy of the product as it is now, keyed by id and revision. */
export function snapshotProduct(product: Product): ProductSnapshot {
  const copy = structuredClone(product);
  return { productId: copy.id, revision: productRevision(copy), product: copy };
}
