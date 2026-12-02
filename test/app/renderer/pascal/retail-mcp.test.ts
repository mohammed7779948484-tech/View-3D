/**
 * Plan step 3 (docs/plans/pascal-first-plan.md; decision 0009 decision 3): the local MCP proof. A client
 * (in-memory transport, no model) calls the retail tools of `createRetailMcpServer` on the app's live
 * scene, Pascal's `useScene` store: read the real catalog; place, move, rotate, duplicate, delete; get
 * retail findings; propose and apply a layout; undo; save and reopen. Nothing leaves the process.
 *
 * Room: the first layout scenario (L-shaped shop, test fixtures) imported with no placements, level
 * 'level_v3d'. Hand-worked ground truth used below:
 * - the first fixture placed gets the id item_fx1, the next item_fx2 (smallest free `item_fx<n>`);
 * - rotate_fixture turns a fixture standing at 0 degrees in an axis-aligned room by +90 degrees
 *   (the quarter-turn rule) = PI/2 rad;
 * - duplicate_fixture puts the copy one fixture-width along the fixture's own x axis: a 1.5 m showcase at
 *   rotation 0 gives a copy 1.5 m to the +x side;
 * - two fixtures on the same spot overlap.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import useScene from '@pascal-app/core/store';
import { seedProducts } from '../../../../src/catalog/index';
import { importLegacyDocument, RETAIL_TOOL_CONTRACTS } from '../../../../src/retail/index';
import { createRetailMcpServer } from '../../../../app/renderer/pascal/retail-mcp';
import { scenarios } from '../../../layout/scenarios';
import { makeDoc } from '../../../rules/helpers';
import { testShowcase } from '../../../fixtures/products';

const LEVEL = 'level_v3d';
const request = scenarios[0]!;
const catalogProducts = [...new Map(request.items.map((i) => [i.product.id, i.product])).values()];
const unknownSizeProduct = seedProducts.find((p) => p.id === 'nhf-s')!;
const catalog = [...catalogProducts, unknownSizeProduct];
const items = request.items.map((i) => ({ productId: i.product.id, variantId: i.variantId, quantity: i.quantity }));

const fetchSpy = vi.fn(() => Promise.reject(new Error('no network in the MCP proof')));
let client: Client;

type Result = { error: boolean; data: any; text: string };
const call = async (name: string, args: Record<string, unknown> = {}): Promise<Result> => {
  const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; structuredContent?: any; content: { text?: string }[] };
  const text = r.content?.map((c) => c.text ?? '').join('\n') ?? '';
  let data = r.structuredContent;
  if (data === undefined) {
    try {
      data = JSON.parse(r.content?.[0]?.text ?? 'null');
    } catch {
      data = null;
    }
  }
  return { error: r.isError === true, data, text: text + JSON.stringify(data ?? null) };
};

const emptyRoom = () => importLegacyDocument(makeDoc(request.room, [], []));
const loadEmptyRoom = () => {
  const doc = emptyRoom();
  useScene.getState().setScene(structuredClone(doc.nodes) as never, [...doc.rootNodeIds] as never);
  useScene.temporal.getState().clear();
};
const live = () => useScene.getState().nodes as Record<string, any>;
const snapshotOfStore = () => structuredClone(live());
const fixtures = () => Object.values(live()).filter((n) => n.type === 'item' && n.metadata?.retail?.productId);
const listOf = (data: any, key: string): any[] => (Array.isArray(data) ? data : data[key]);
const findings = async () => listOf((await call('retail_findings')).data, 'findings');
const place = (x: number, z: number, productId = testShowcase.id) => call('place_fixture', { productId, variantId: testShowcase.variants[0]!.id, x, z });

beforeAll(async () => {
  vi.stubGlobal('fetch', fetchSpy);
  loadEmptyRoom();
  const server = createRetailMcpServer({ catalog: () => catalog, activeLevelId: () => LEVEL });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'retail-mcp-proof', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
});

beforeEach(loadEmptyRoom);
afterAll(() => vi.unstubAllGlobals());

describe('the retail MCP server on the live scene', () => {
  it('lists every retail tool and Pascal apply_patch, undo and get_scene', async () => {
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const n of ['read_catalog', 'place_fixture', 'move_fixture', 'rotate_fixture', 'duplicate_fixture', 'delete_fixture', 'propose_layout', 'apply_layout', 'retail_findings'])
      expect(names).toContain(n);
    for (const n of ['apply_patch', 'undo', 'get_scene']) expect(names).toContain(n);
    expect(RETAIL_TOOL_CONTRACTS.map((c: { name: string }) => c.name).sort()).toEqual(
      ['apply_layout', 'delete_fixture', 'duplicate_fixture', 'move_fixture', 'place_fixture', 'propose_layout', 'read_catalog', 'retail_findings', 'rotate_fixture'],
    );
  });

  it('read_catalog returns the catalog with placeable flags (an unknown-size product reads false)', async () => {
    const r = await call('read_catalog');
    expect(r.error, r.text).toBe(false);
    const products = listOf(r.data, 'products');
    expect(products.map((p) => p.id).sort()).toEqual(catalog.map((p) => p.id).sort());
    const flags = (id: string) => products.find((p) => p.id === id).variants.map((v: any) => v.placeable);
    expect(flags(testShowcase.id)).toEqual([true]);
    expect(flags(unknownSizeProduct.id)).toEqual([false]);
  });

  it('place_fixture puts a real product in the live store; an unknown product is a coded tool error and changes nothing', async () => {
    const r = await place(2, -5);
    expect(r.error, r.text).toBe(false);
    expect(live().item_fx1?.metadata?.retail?.productId).toBe(testShowcase.id);
    expect(live().item_fx1.position[0]).toBeCloseTo(2, 6);
    expect(live().item_fx1.position[2]).toBeCloseTo(-5, 6);
    expect(live().item_fx1.parentId).toBe(LEVEL);

    const before = snapshotOfStore();
    const bad = await place(2, -5, 'no-such-product');
    expect(bad.error).toBe(true);
    expect(bad.text).toContain('unknown_product');
    expect(live()).toEqual(before);
  });

  it('place_fixture refuses a product of unknown size (unknown_size) and changes nothing', async () => {
    const before = snapshotOfStore();
    const r = await call('place_fixture', { productId: unknownSizeProduct.id, variantId: 'default', x: 2, z: -5 });
    expect(r.error).toBe(true);
    expect(r.text).toContain('unknown_size');
    expect(live()).toEqual(before);
  });

  describe('each write tool is one undo step on the live store', () => {
    it('move_fixture', async () => {
      await place(2, -5);
      const before = snapshotOfStore();
      const r = await call('move_fixture', { id: 'item_fx1', x: 3, z: -6 });
      expect(r.error, r.text).toBe(false);
      expect(live().item_fx1.position[0]).toBeCloseTo(3, 6);
      expect(live().item_fx1.position[2]).toBeCloseTo(-6, 6);
      await call('undo', { steps: 1 });
      expect(live()).toEqual(before);
    });

    it('rotate_fixture turns it +90 degrees (quarter-turn rule)', async () => {
      await place(2, -5);
      const before = snapshotOfStore();
      const r = await call('rotate_fixture', { id: 'item_fx1' });
      expect(r.error, r.text).toBe(false);
      expect(live().item_fx1.rotation[1]).toBeCloseTo(Math.PI / 2, 9);
      await call('undo', { steps: 1 });
      expect(live()).toEqual(before);
    });

    it('duplicate_fixture adds item_fx2 one width (1.5 m) along the fixture x axis', async () => {
      await place(2, -5);
      const before = snapshotOfStore();
      const r = await call('duplicate_fixture', { id: 'item_fx1' });
      expect(r.error, r.text).toBe(false);
      expect(live().item_fx2.position[0]).toBeCloseTo(3.5, 6);
      expect(live().item_fx2.position[2]).toBeCloseTo(-5, 6);
      expect(fixtures()).toHaveLength(2);
      await call('undo', { steps: 1 });
      expect(live()).toEqual(before);
    });

    it('delete_fixture', async () => {
      await place(2, -5);
      const before = snapshotOfStore();
      const r = await call('delete_fixture', { id: 'item_fx1' });
      expect(r.error, r.text).toBe(false);
      expect(live().item_fx1).toBeUndefined();
      await call('undo', { steps: 1 });
      expect(live()).toEqual(before);
    });

    it('a refused write (not a fixture) is a coded tool error and changes nothing', async () => {
      const before = snapshotOfStore();
      const r = await call('delete_fixture', { id: 'wall_v3d1' });
      expect(r.error).toBe(true);
      expect(r.text).toContain('not_a_fixture');
      expect(live()).toEqual(before);
    });
  });

  it('retail_findings lists a retail_overlap naming both fixtures placed on the same spot', async () => {
    expect(await findings()).toEqual([]);
    await place(2, -5);
    await place(2, -5);
    const overlap = (await findings()).filter((f) => f.type === 'retail_overlap');
    expect(overlap).toHaveLength(1);
    expect([...overlap[0].nodeIds].sort()).toEqual(['item_fx1', 'item_fx2']);
  });

  it('propose_layout changes nothing; apply_layout of option 1 lands as one undo step and leaves no findings', async () => {
    const before = snapshotOfStore();
    const proposed = await call('propose_layout', { items });
    expect(proposed.error, proposed.text).toBe(false);
    expect(live()).toEqual(before);
    const { key, options } = proposed.data as { key: string; options: { rank: number; score: number; unplaced: unknown[]; changes: any }[] };
    expect(typeof key).toBe('string');
    expect(options.length).toBeGreaterThan(0);
    const option = options.find((o) => o.rank === 1)!;
    expect(option).toBeDefined();

    const applied = await call('apply_layout', { key, items, changes: option.changes });
    expect(applied.error, applied.text).toBe(false);
    const want = option.changes.create.map((c: any) => c.node);
    expect(want.length).toBeGreaterThan(0);
    expect(fixtures().map((n) => n.id).sort()).toEqual(want.map((n: any) => n.id).sort());
    for (const w of want) {
      const got = live()[w.id];
      expect(got.position).toEqual(w.position);
      expect(got.rotation).toEqual(w.rotation);
      expect(got.metadata.retail).toEqual(w.metadata.retail);
    }
    expect(await findings()).toEqual([]);

    await call('undo', { steps: 1 });
    expect(live()).toEqual(before);
    expect(fixtures()).toEqual([]);
  }, 180_000);

  it('apply_layout of a proposal made before a door moved is a tool error naming stale_proposal', async () => {
    const proposed = await call('propose_layout', { items });
    const { key, options } = proposed.data as { key: string; options: { changes: any }[] };
    const door = live().door_entrance;
    const moved = await call('apply_patch', { patches: [{ op: 'update', id: 'door_entrance', data: { position: [door.position[0] + 0.5, door.position[1], door.position[2]] } }] });
    expect(moved.error, moved.text).toBe(false);
    const before = snapshotOfStore();
    const r = await call('apply_layout', { key, items, changes: options[0]!.changes });
    expect(r.error).toBe(true);
    expect(r.text).toContain('stale_proposal');
    expect(live()).toEqual(before);
  }, 180_000);

  it('save and reopen: get_scene loaded back into the store gives the same findings and snapshots', async () => {
    await place(2, -5);
    await place(2, -5);
    const findingsBefore = await findings();
    expect(findingsBefore.length).toBeGreaterThan(0);
    const siteBefore = structuredClone(live().site_v3d.metadata.retail.products);
    expect(siteBefore).toHaveLength(1);

    const saved = JSON.parse(JSON.stringify((await call('get_scene')).data));
    useScene.getState().setScene({} as never, [] as never);
    expect(fixtures()).toEqual([]);
    useScene.getState().setScene(saved.nodes, saved.rootNodeIds);

    expect(await findings()).toEqual(findingsBefore);
    expect(live().site_v3d.metadata.retail.products).toEqual(siteBefore);
  });

  it('made no network request', () => {
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
