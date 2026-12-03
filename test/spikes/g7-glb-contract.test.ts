/**
 * Gate G7 of docs/plans/pascal-first-plan.md: the GLB model contract. glTF Transform (`readBinary`,
 * `getBounds`, MIT) and the Khronos glTF validator (Apache-2.0) against our hand-built boxes and our
 * validator (src/model-contract), which reads the accessors' declared min/max and needs no library.
 * Pascal reads only material names from a GLB (`readGlbSurfaces`), so it has no contract to reuse.
 */
import { describe, expect, it } from 'vitest';
import { NodeIO, getBounds } from '@gltf-transform/core';
// @ts-expect-error gltf-validator ships no type declarations
import validator from 'gltf-validator';
import { validateModel } from '../../src/model-contract/index';
import { testWallShelf } from '../fixtures/products';
import { boxGlb, glbContainer } from '../model-contract/glb';

// The test wall shelf (testOnly) is 1.2 m wide (X), 2.1 m high (Y), 0.4 m deep (Z).
const GOOD = { min: [-0.6, 0, -0.2] as [number, number, number], max: [0.6, 2.1, 0.2] as [number, number, number] };
const NAME = 'test-wall-shelf__default.glb';

/** The same box, but its POSITION accessor declares a 1.5 m width it does not have (a lying header). */
function lyingBox(): Uint8Array {
  const glb = boxGlb(GOOD);
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength)));
  json.accessors[0].min[0] = -0.75;
  json.accessors[0].max[0] = 0.75;
  const binStart = 20 + jsonLength;
  const bin = glb.subarray(binStart + 8, binStart + 8 + view.getUint32(binStart, true));
  return glbContainer(JSON.stringify(json), bin);
}

const bounds = async (bytes: Uint8Array) => {
  const doc = await new NodeIO().readBinary(bytes);
  return getBounds(doc.getRoot().listScenes()[0]!);
};
const issues = async (bytes: Uint8Array) => (await validator.validateBytes(bytes, { maxIssues: 50 })).issues;

describe('G7: glTF Transform measures from the vertices', () => {
  it('the exact box: 1.2 x 2.1 x 0.4 m, centred on the floor', async () => {
    const b = await bounds(boxGlb(GOOD));
    expect(b.max[0]! - b.min[0]!).toBeCloseTo(1.2, 6);
    expect(b.max[1]! - b.min[1]!).toBeCloseTo(2.1, 6);
    expect(b.max[2]! - b.min[2]!).toBeCloseTo(0.4, 6);
    expect(b.min[1]).toBeCloseTo(0, 6);
  });

  it('a node moved 100 mm sideways: x from -0.5 to 0.7', async () => {
    const b = await bounds(boxGlb({ ...GOOD, nodeTranslation: [0.1, 0, 0] }));
    expect(b.min[0]).toBeCloseTo(-0.5, 6);
    expect(b.max[0]).toBeCloseTo(0.7, 6);
  });

  it('a lying min/max header: the vertices still measure 1.2 m, while our validator trusts the header and sees 1.5 m', async () => {
    const b = await bounds(lyingBox());
    expect(b.max[0]! - b.min[0]!).toBeCloseTo(1.2, 6);
    const ours = validateModel(lyingBox(), NAME, testWallShelf, 'default');
    expect(ours.ok).toBe(false);
    expect(!ours.ok && ours.problems.map((p) => p.code)).toContain('size-mismatch');
  });

  it('refuses an external buffer offline: readBinary throws, no fetch', async () => {
    await expect(new NodeIO().readBinary(boxGlb({ ...GOOD, externalBuffer: true }))).rejects.toThrow(/external/i);
  });
});

describe('G7: the Khronos validator', () => {
  it('finds no error in the exact box', async () => {
    expect((await issues(boxGlb(GOOD))).numErrors).toBe(0);
  });

  it('names the lying header: ACCESSOR_MIN_MISMATCH and ACCESSOR_MAX_MISMATCH', async () => {
    const codes = (await issues(lyingBox())).messages.map((m: { code: string }) => m.code);
    expect(codes).toContain('ACCESSOR_MIN_MISMATCH');
    expect(codes).toContain('ACCESSOR_MAX_MISMATCH');
  });

  it('reports an unsupported version (1.0) as an error', async () => {
    expect((await issues(boxGlb({ ...GOOD, version: '1.0' }))).numErrors).toBeGreaterThan(0);
  });
});
