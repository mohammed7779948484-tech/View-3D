/**
 * The retail tools' contracts (plan step 3), in Pascal's `AgentToolContract` shape: zod only, so any
 * surface (the in-page MCP, a future chat) registers them from the same object. Coordinates are plain
 * numbers in metres in the scene's plan (x, z), as Pascal's own contracts keep them.
 */
import { z } from 'zod';
import type { AgentToolContract } from '@pascal-app/core/agent-tools';

const id = z.string().min(1).describe('A fixture node id (item_...).');
const items = z
  .array(z.object({ productId: z.string(), variantId: z.string(), quantity: z.number().int().positive() }))
  .describe('The products to lay out and how many of each.');

export const RETAIL_TOOL_CONTRACTS = [
  { name: 'read_catalog', title: 'Read catalog', description: "The shop owner's real products: sizes in micrometres, each variant's `placeable` (false when a size is unknown: it cannot be placed).", input: {} },
  {
    name: 'place_fixture',
    title: 'Place fixture',
    description: 'Places a real product variant at plan (x, z) metres, turned rotationDeg. A wall unit within 0.3 m of a wall is set flush against it. Refuses unknown_product, unknown_variant, unknown_size. Returns the new id and the retail findings that name it.',
    input: { productId: z.string(), variantId: z.string(), x: z.number(), z: z.number(), rotationDeg: z.number().optional() },
  },
  { name: 'move_fixture', title: 'Move fixture', description: 'Moves a fixture to plan (x, z) metres (wall units snap flush). Refuses not_a_fixture.', input: { id, x: z.number(), z: z.number() } },
  { name: 'rotate_fixture', title: 'Rotate fixture', description: 'Turns a fixture a quarter turn, square to its nearest wall. Refuses not_a_fixture.', input: { id } },
  { name: 'duplicate_fixture', title: 'Duplicate fixture', description: 'Copies a fixture beside itself along its width. Refuses not_a_fixture.', input: { id } },
  { name: 'delete_fixture', title: 'Delete fixture', description: 'Removes a fixture. Refuses not_a_fixture.', input: { id } },
  {
    name: 'propose_layout',
    title: 'Propose layout',
    description: 'Computes automatic layout options for the room (checkout block, wall units, island rows; ranked, score explained). Changes nothing; pass an option to apply_layout.',
    input: { items },
  },
  {
    name: 'apply_layout',
    title: 'Apply layout',
    description: 'Applies one proposed option as one undo step: fixtures only. Refuses stale_proposal when the room, the items, the planning numbers or a product changed since it was proposed.',
    input: {
      key: z.string(),
      items,
      changes: z.object({ create: z.array(z.any()).optional(), update: z.array(z.any()).optional(), delete: z.array(z.string()).optional() }),
    },
  },
  { name: 'retail_findings', title: 'Retail findings', description: 'Every retail finding of the scene: overlaps, outside the room, columns, doors, decompression, windows, wall units, access, aisles.', input: {} },
] as const satisfies readonly AgentToolContract[];
