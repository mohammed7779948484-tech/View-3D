/** The fixed test shop of the owner's 3D speed proof: the L-shaped shop with exactly 60 real fixtures, all inside it. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isPlaceable, seedProducts } from '../../../../src/catalog/index';
import { fixtureFootprint, fixtureRefOf, snapshotProduct } from '../../../../src/retail/index';
import { speedTestScene } from '../../../../app/renderer/diagnostics/speed-scene';

type Pt = [number, number];
type Node = { id: string; type: string; parentId?: string | null; children?: string[]; polygon?: Pt[]; asset?: { dimensions: number[] }; [k: string]: unknown };

const L_SHOP = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../app/renderer/pascal/l-shop.json'), 'utf8')) as {
  nodes: Record<string, Node>;
  rootNodeIds: string[];
};

/** Signed area (shoelace): positive when counter-clockwise. */
function signedArea(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i]!;
    const [x2, y2] = p[(i + 1) % p.length]!;
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}
const ccw = (p: Pt[]): Pt[] => (signedArea(p) < 0 ? [...p].reverse() : p);

/** Sutherland-Hodgman: `subject` (any simple polygon) clipped by the convex `clip`; the signed area of the result is the overlap area. */
function clipArea(subject: Pt[], clipPoly: Pt[]): number {
  const clip = ccw(clipPoly);
  let out: Pt[] = ccw(subject);
  for (let i = 0; i < clip.length && out.length > 0; i++) {
    const a = clip[i]!;
    const b = clip[(i + 1) % clip.length]!;
    const side = (p: Pt): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const cur = input[j]!;
      const prev = input[(j + input.length - 1) % input.length]!;
      const sc = side(cur);
      const sp = side(prev);
      if (sc >= 0) {
        if (sp < 0) out.push(cross(prev, cur, sp, sc));
        out.push(cur);
      } else if (sp >= 0) out.push(cross(prev, cur, sp, sc));
    }
  }
  return out.length < 3 ? 0 : Math.abs(signedArea(out));
}
function cross(p: Pt, q: Pt, sp: number, sq: number): Pt {
  const t = sp / (sp - sq);
  return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
}

const zone = Object.values(L_SHOP.nodes).find((n) => n.type === 'zone')!;
const ROOM = zone.polygon!;

describe('speedTestScene', () => {
  const scene = speedTestScene();
  const all = Object.values(scene.nodes) as unknown as Node[];
  const fixtures = all.filter((n) => fixtureRefOf(n) !== null);

  it('keeps every node of the L-shaped test shop unchanged and the same roots', () => {
    expect(scene.rootNodeIds).toEqual(L_SHOP.rootNodeIds);
    for (const [id, node] of Object.entries(L_SHOP.nodes)) {
      if (node.type === 'level') expect(scene.nodes[id], id).toMatchObject({ type: 'level', parentId: node.parentId });
      else expect(scene.nodes[id], id).toEqual(node);
    }
    // the L room has 6 walls and one zone: nothing but fixtures was added
    expect(all.filter((n) => n.type === 'wall')).toHaveLength(6);
    expect(all.filter((n) => n.type === 'zone')).toHaveLength(1);
    expect(all.length).toBe(Object.keys(L_SHOP.nodes).length + 60);
  });

  it('has exactly 60 fixtures with distinct ids, all children of the level', () => {
    expect(fixtures).toHaveLength(60);
    expect(new Set(fixtures.map((n) => n.id)).size).toBe(60);
    const level = Object.values(scene.nodes).find((n) => (n as Node).type === 'level') as unknown as Node;
    for (const f of fixtures) {
      expect(f.parentId, f.id).toBe(level.id);
      expect(level.children, f.id).toContain(f.id);
    }
  });

  it('uses only real seed products with known sizes, the size and revision of the catalog entry', () => {
    for (const f of fixtures) {
      const ref = fixtureRefOf(f)!;
      const product = seedProducts.find((p) => p.id === ref.productId);
      expect(product, `${f.id}: ${ref.productId}`).toBeDefined();
      expect(isPlaceable(product!, ref.variantId), f.id).toBe(true);
      expect(ref.revision, f.id).toBe(snapshotProduct(product!).revision);
      const v = product!.variants.find((x) => x.id === ref.variantId)!;
      const [w, h, d] = f.asset!.dimensions;
      expect(w!).toBeCloseTo(v.widthUm! * 1e-6, 9);
      expect(h!).toBeCloseTo(v.heightUm! * 1e-6, 9);
      expect(d!).toBeCloseTo(v.depthUm! * 1e-6, 9);
    }
  });

  it('puts every fixture footprint inside the L-shaped room zone', () => {
    for (const f of fixtures) {
      const foot = fixtureFootprint(f as never) as Pt[];
      const inside = clipArea(ROOM, foot);
      expect(inside, `${f.id} lies outside the room`).toBeCloseTo(clipArea(foot, foot), 6);
    }
  });

  it('has no two fixtures overlapping (touching is fine)', () => {
    const feet = fixtures.map((f) => ({ id: f.id, foot: fixtureFootprint(f as never) as Pt[] }));
    for (let i = 0; i < feet.length; i++) {
      for (let j = i + 1; j < feet.length; j++) {
        expect(clipArea(feet[i]!.foot, feet[j]!.foot), `${feet[i]!.id} overlaps ${feet[j]!.id}`).toBeLessThan(1e-6);
      }
    }
  });

  it('is deterministic: two calls give identical JSON', () => {
    expect(JSON.stringify(speedTestScene())).toBe(JSON.stringify(speedTestScene()));
  });

  it('checks the helpers themselves on hand-worked cases', () => {
    const sq = (x: number, y: number, s: number): Pt[] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
    expect(clipArea(sq(0, 0, 2), sq(1, 1, 2))).toBeCloseTo(1, 9); // overlap is the unit square
    expect(clipArea(sq(0, 0, 1), sq(1, 0, 1))).toBeCloseTo(0, 9); // touching edge
    expect(clipArea(sq(0, 0, 1), sq(3, 3, 1))).toBeCloseTo(0, 9); // apart
    // the L room: a 2x2 square wholly inside the notch-free part is inside, one in the notch is not
    expect(clipArea(ROOM, sq(1, 1, 2))).toBeCloseTo(4, 9);
    expect(clipArea(ROOM, sq(9, 0.5, 4))).toBeLessThan(16); // sticks out past x = 12.345
    expect(clipArea(ROOM, sq(10, 6, 1))).toBeCloseTo(0, 9); // in the cut-out corner of the L (x > 8.24, y > 5.545)
  });
});
