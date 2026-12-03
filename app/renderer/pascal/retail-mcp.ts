/**
 * Pascal's MCP server on the live scene (the editor's `useScene` store through `SceneBridge`), with
 * the retail tools registered by Pascal's own runner (`registerOperationTool`): each write is one
 * history step, a refusal is a coded tool error. Plan step 3, decision 0009 decision 3.
 */
import type { AgentOperation } from '@pascal-app/core/agent-operations';
import { createPascalMcpServer, SceneBridge } from '@pascal-app/mcp';
import { createSceneOperations } from '@pascal-app/mcp/operations';
import { registerOperationTool } from '@pascal-app/mcp/tools/shared-tools';
import type { Product } from '../../../src/core/index';
import type { PlanningConfig } from '../../../src/rules/index';
import {
  RETAIL_TOOL_CONTRACTS,
  projectSnapshots,
  retailFindings,
  retailLayout,
  retailOperations,
  walkingFindings,
} from '../../../src/retail/index';

type Nodes = Parameters<typeof retailFindings>[0];

export function createRetailMcpServer(options: { catalog: () => readonly Product[]; config?: PlanningConfig; activeLevelId?: () => string | null }) {
  const bridge = new SceneBridge();
  const server = createPascalMcpServer({ bridge });
  const operations = createSceneOperations({ bridge, ...(options.activeLevelId ? { activeLevelId: options.activeLevelId } : {}) });
  const writes = retailOperations(options.catalog, options.config);
  const reads: Record<string, AgentOperation<never>> = {
    read_catalog: () => ({
      result: {
        products: options.catalog().map((p) => ({ ...p, variants: p.variants.map((v) => ({ ...v, placeable: v.widthUm !== null && v.depthUm !== null && v.heightUm !== null })) })),
      },
    }),
    retail_findings: (nodes) => {
      const scene = nodes as unknown as Nodes;
      const snapshots = projectSnapshots(scene);
      return { result: { findings: [...retailFindings(scene, snapshots, options.config), ...walkingFindings(scene, snapshots, options.config)] } };
    },
    propose_layout: ((nodes: unknown, input: { items: { productId: string; variantId: string; quantity: number }[] }) => {
      const out = retailLayout(nodes as Nodes, input.items, options.catalog(), options.config);
      return { result: out.ok ? { key: out.key, options: out.options } : { ok: false, code: out.code, message: out.message } };
    }) as unknown as AgentOperation<never>,
  };
  const readOnly = { readOnlyHint: true, destructiveHint: false };
  const write = { readOnlyHint: false, destructiveHint: false };
  for (const contract of RETAIL_TOOL_CONTRACTS) {
    const operation = (reads[contract.name] ?? (writes as Record<string, unknown>)[contract.name]) as AgentOperation;
    registerOperationTool(server, operations, { contract: contract as never, operation, annotations: reads[contract.name] ? readOnly : write });
  }
  return server;
}
