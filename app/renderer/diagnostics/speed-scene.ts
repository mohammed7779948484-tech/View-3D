/**
 * The fixed test shop of the owner's 3D speed proof (TEAM_RULES: 30 fps on the laptop's integrated graphics):
 * the L-shaped test shop of the Windows trial plus 60 real fixtures, as in decisions/0008's measurement (60
 * shelf units). Pure and deterministic. The shop is only drawn, never checked: its site keeps no product
 * snapshots, and Pascal's window shows no retail panel while it measures.
 *
 * Grid, worked by hand: the stand showcase 'nhf-s-1' is 48 x 20 in = 1.2192 x 0.508 m. Six columns at a 1.3 m
 * pitch from x = 0.85 (edges 0.2404 to 7.9596, inside the full-height part of the L, x < 8.24) and ten rows at a
 * 0.8 m pitch from z = 0.6 (edges 0.346 to 8.054, inside z < 8.76): gaps 0.0808 m and 0.292 m, so none overlap.
 */
import { seedProducts } from '../../../src/catalog/index';
import { fixtureNode, snapshotProduct } from '../../../src/retail/index';
import lShop from '../pascal/l-shop.json';

const PRODUCT_ID = 'nhf-s-1';
const COLUMNS = 6;
const ROWS = 10;
const X0_M = 0.85;
const Z0_M = 0.6;
const X_PITCH_M = 1.3;
const Z_PITCH_M = 0.8;

type Node = { id: string; type: string; parentId?: string | null; children?: string[]; metadata?: Record<string, unknown> } & Record<string, unknown>;

export function speedTestScene(): { nodes: Record<string, Node>; rootNodeIds: string[] } {
  const nodes = structuredClone(lShop.nodes) as unknown as Record<string, Node>;
  const level = Object.values(nodes).find((n) => n.type === 'level')!;
  const product = seedProducts.find((p) => p.id === PRODUCT_ID)!;
  const snapshot = snapshotProduct(product);
  const ids: string[] = [];
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const id = `item_speed${row * COLUMNS + column + 1}`;
      const made = fixtureNode({ snapshot, variantId: 'default', id, x: X0_M + column * X_PITCH_M, z: Z0_M + row * Z_PITCH_M, rotationDeg: 0 });
      if (!made.ok) throw new Error(`speed test shop: ${made.message}`);
      nodes[id] = { ...(made.node as unknown as Node), parentId: level.id };
      ids.push(id);
    }
  }
  nodes[level.id] = { ...level, children: [...(level.children ?? []), ...ids] };
  return { nodes, rootNodeIds: [...lShop.rootNodeIds] };
}
