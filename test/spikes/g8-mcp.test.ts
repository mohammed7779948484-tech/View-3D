/**
 * Gate G8 of docs/plans/pascal-first-plan.md: Pascal's MCP server (@pascal-app/mcp, same version as
 * core, MIT) on the live scene. `new SceneBridge()` binds the editor's own `useScene` store, so a
 * client's calls edit the one scene the app shows (no second authoritative scene). Transport here:
 * the SDK's in-memory pair; nothing leaves the process (global fetch is made to fail the test).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPascalMcpServer, SceneBridge } from '@pascal-app/mcp';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import useScene from '@pascal-app/core/store';
import { seedProducts } from '../../src/catalog/index';
import { fixtureNode, snapshotProduct } from '../../src/retail/index';
import shop from '../../app/renderer/pascal/l-shop.json';

const LEVEL = 'level_klt5zj8qlh3s0bx3';
const fetchSpy = vi.fn(() => Promise.reject(new Error('no network in G8')));
let client: Client;

const call = async (name: string, args: Record<string, unknown>) => {
  const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; structuredContent?: any; content: { text?: string }[] };
  return { error: r.isError === true, data: r.structuredContent ?? JSON.parse(r.content[0]?.text ?? 'null') };
};

beforeAll(async () => {
  vi.stubGlobal('fetch', fetchSpy);
  useScene.getState().setScene(structuredClone(shop.nodes) as never, [...shop.rootNodeIds] as never);
  useScene.temporal.getState().clear();
  const server = createPascalMcpServer({ bridge: new SceneBridge() });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'g8-spike', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
});

afterAll(() => vi.unstubAllGlobals());

describe('G8: Pascal MCP on the live scene', () => {
  it('lists the scene tools (apply_patch, get_scene, verify_scene, undo)', async () => {
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const n of ['apply_patch', 'get_scene', 'verify_scene', 'undo']) expect(names).toContain(n);
  });

  it('get_scene reads the store the app shows: the six walls of the L shop', async () => {
    const { data } = await call('get_scene', {});
    const walls = Object.values(data.nodes as Record<string, { type: string }>).filter((n) => n.type === 'item' || n.type === 'wall');
    expect(walls.filter((n) => n.type === 'wall')).toHaveLength(6);
  });

  it('apply_patch places a real product as a fixture node in the live store; undo takes it out', async () => {
    const showcase = seedProducts.find((p) => p.id === 'nhf-6ft-extra-view-showcase')!;
    const made = fixtureNode({ snapshot: snapshotProduct(showcase), variantId: 'default', id: 'item_mcp1', x: 3, z: 3, rotationDeg: 0 });
    if (!made.ok) throw new Error(made.code);
    const r = await call('apply_patch', { patches: [{ op: 'create', node: made.node, parentId: LEVEL }] });
    expect(r.error, JSON.stringify(r.data)).toBe(false);
    const live = useScene.getState().nodes as Record<string, any>;
    expect(live.item_mcp1.metadata.retail.productId).toBe('nhf-6ft-extra-view-showcase');
    expect(live.item_mcp1.asset.dimensions).toEqual(made.node.asset.dimensions);
    await call('undo', { steps: 1 });
    expect((useScene.getState().nodes as Record<string, unknown>).item_mcp1).toBeUndefined();
  });

  it('a refused patch is a coded tool error and changes nothing', async () => {
    const before = Object.keys(useScene.getState().nodes).length;
    const r = await call('apply_patch', { patches: [{ op: 'update', id: 'wall_lshop1', data: { type: 'item' } }] });
    expect(r.error).toBe(true);
    expect(Object.keys(useScene.getState().nodes)).toHaveLength(before);
  });

  it('made no network request', () => {
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
