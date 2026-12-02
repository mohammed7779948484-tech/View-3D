/**
 * Plan step 5 (docs/plans/pascal-first-plan.md, "Outputs"): the bill of materials and quote from the
 * project's product snapshots. Money is integer cents. An unknown price is never summed (not as 0),
 * an unverified price is flagged, and the total is final only when every line is priced AND verified.
 *
 * Ground truth by hand, from src/catalog/seed.ts (real prices, all 'unverified'):
 *   6FT EXTRA VIEW SHOWCASE  nhf-6ft-extra-view-showcase           70000 cents
 *   6FT FULL VIEW LED SHOWCASE nhf-6ft-full-view-led-lights-showcase 60000 cents
 *   nhf-c                                                           24000 cents
 * Synthetic (test/fixtures, testOnly, 'verified', price null) products get a price here, in cents, to
 * exercise verified totals. Tolerance: exact integers.
 */
import { describe, expect, it } from 'vitest';
import type { Product } from '../../src/core/index';
import { seedProducts } from '../../src/catalog/index';
import { billOfMaterials, importLegacyDocument } from '../../src/retail/index';
import { testBin, testGondolaSmall, testShowcase } from '../fixtures/products';
import { makeDoc, place, rectRoom } from '../rules/helpers';

const seed = (id: string): Product => seedProducts.find((p) => p.id === id)!;
const extraView = seed('nhf-6ft-extra-view-showcase'); // 70000, unverified
const fullView = seed('nhf-6ft-full-view-led-lights-showcase'); // 60000, unverified
const nhfC = seed('nhf-c'); // 24000, unverified
const nhfJan = seed('nhf-jan'); // size unknown: cannot be placed
const showcase12500: Product = { ...testShowcase, priceCents: 12500 }; // verified
const bin999: Product = { ...testBin, priceCents: 999 }; // verified

const room = rectRoom(8000, 8000);
const sceneOf = (products: readonly Product[], placed: readonly Product[]) =>
  importLegacyDocument(
    makeDoc(room, products, placed.map((p, i) => place(`p${i + 1}`, p, 1000 + i * 1500, 3000))),
  ).nodes;
const line = (bom: ReturnType<typeof billOfMaterials>, productId: string) =>
  bom.lines.find((l) => l.productId === productId);

describe('billOfMaterials', () => {
  it('counts one line per product and variant, with integer line totals and flags unverified prices', () => {
    const nodes = sceneOf([extraView, nhfC], [extraView, nhfC, extraView, extraView, nhfC]);
    const bom = billOfMaterials(nodes);
    expect(bom.lines).toHaveLength(2);
    const a = line(bom, extraView.id)!;
    expect(a).toMatchObject({ variantId: 'default', name: extraView.name, quantity: 3, unitPriceCents: 70000, lineTotalCents: 210000, price: 'unverified' });
    expect(a.variantLabel).toBe(extraView.variants[0]!.label);
    expect(line(bom, nhfC.id)).toMatchObject({ quantity: 2, unitPriceCents: 24000, lineTotalCents: 48000, price: 'unverified' });
    expect(bom.knownTotalCents).toBe(258000); // 210000 + 48000
    expect(bom.unpricedQuantity).toBe(0);
    expect(bom.unverifiedLines).toBe(2);
    expect(bom.complete).toBe(false); // unverified prices: not final
  });

  it('never sums an unknown price: null line total, excluded from the total, counted as unpriced', () => {
    const nodes = sceneOf([extraView, testGondolaSmall], [extraView, testGondolaSmall, testGondolaSmall]);
    const bom = billOfMaterials(nodes);
    expect(line(bom, testGondolaSmall.id)).toMatchObject({ quantity: 2, unitPriceCents: null, lineTotalCents: null, price: 'unknown' });
    expect(bom.knownTotalCents).toBe(70000);
    expect(bom.unpricedQuantity).toBe(2);
    expect(bom.unverifiedLines).toBe(1);
    expect(bom.complete).toBe(false);
  });

  it('is complete, with the exact sum, when every line is priced and verified', () => {
    const nodes = sceneOf([showcase12500, bin999], [showcase12500, bin999, showcase12500]);
    const bom = billOfMaterials(nodes);
    expect(line(bom, showcase12500.id)).toMatchObject({ quantity: 2, unitPriceCents: 12500, lineTotalCents: 25000, price: 'verified' });
    expect(line(bom, bin999.id)).toMatchObject({ quantity: 1, unitPriceCents: 999, lineTotalCents: 999, price: 'verified' });
    expect(bom.knownTotalCents).toBe(25999);
    expect(bom.unpricedQuantity).toBe(0);
    expect(bom.unverifiedLines).toBe(0);
    expect(bom.complete).toBe(true);
  });

  it('uses the snapshot price, not the live catalog, after the catalog changes', () => {
    const live: Product = { ...showcase12500 };
    const nodes = sceneOf([live], [live, live]);
    live.priceCents = 1; // the catalog edit after import
    const bom = billOfMaterials(nodes);
    expect(line(bom, live.id)).toMatchObject({ unitPriceCents: 12500, lineTotalCents: 25000 });
    expect(bom.knownTotalCents).toBe(25000);
  });

  it('counts fixtures, not snapshots: a snapshot with no fixture gives no line', () => {
    const bom = billOfMaterials(sceneOf([showcase12500, bin999], [showcase12500]));
    expect(bom.lines.map((l) => l.productId)).toEqual([showcase12500.id]);
    expect(bom.knownTotalCents).toBe(12500);
  });

  it('does not list unplaced placements (unknown size) as lines', () => {
    const doc = makeDoc(room, [nhfJan, extraView], [place('p1', nhfJan, 1000, 3000), place('p2', extraView, 3000, 3000)]);
    const bom = billOfMaterials(importLegacyDocument(doc).nodes);
    expect(bom.lines.map((l) => l.productId)).toEqual([extraView.id]);
    expect(bom.knownTotalCents).toBe(70000);
    expect(bom.unpricedQuantity).toBe(0);
  });

  it('keeps a fixture whose snapshot is missing as an unknown line named by its product id', () => {
    const nodes = sceneOf([showcase12500, bin999], [showcase12500, bin999, bin999]);
    const site = nodes['site_v3d'] as any;
    site.metadata.retail.products = site.metadata.retail.products.filter((s: any) => s.productId !== bin999.id);
    const bom = billOfMaterials(nodes);
    expect(line(bom, bin999.id)).toMatchObject({ name: bin999.id, quantity: 2, unitPriceCents: null, lineTotalCents: null, price: 'unknown' });
    expect(bom.knownTotalCents).toBe(12500);
    expect(bom.unpricedQuantity).toBe(2);
    expect(bom.complete).toBe(false);
  });

  it('sorts lines by name, then variant label, then product id', () => {
    const nodes = sceneOf([bin999, showcase12500, extraView], [showcase12500, bin999, extraView]);
    // names: "6FT EXTRA VIEW SHOWCASE" < "TEST freestanding bin" < "TEST glass showcase"
    expect(billOfMaterials(nodes).lines.map((l) => l.productId)).toEqual([extraView.id, bin999.id, showcase12500.id]);
  });

  it('is deterministic: the same scene in another key order gives the same bill', () => {
    const nodes = sceneOf([showcase12500, bin999, nhfC], [bin999, showcase12500, nhfC, bin999]);
    const reversed = Object.fromEntries(Object.entries(nodes).reverse());
    expect(billOfMaterials(reversed)).toEqual(billOfMaterials(nodes));
  });

  it('an empty scene has no lines, a zero total and is complete', () => {
    expect(billOfMaterials(sceneOf([showcase12500], []))).toEqual({
      lines: [],
      knownTotalCents: 0,
      unpricedQuantity: 0,
      unverifiedLines: 0,
      complete: true,
    });
  });
});
