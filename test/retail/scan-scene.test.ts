/**
 * Plan step 2.5 (docs/plans/pascal-first-plan.md; decision 0009, decision 5): a room scan becomes a
 * Pascal scene. Ground truth is the owner's RoomTrace sample (test/fixtures/scans), read through
 * importRoomTrace; its corners are worked out by hand in test/import-scan/roomtrace.test.ts (7 corners,
 * 0 doors). Frame rule (importLegacyDocument): a room point (x, y) um is Pascal plan (x / 1e6, -y / 1e6).
 * Tolerance: 1e-9 m on the zone, 1 um on the round trip.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importRoomTrace } from '../../src/import-scan/index';
import type { ScanImportResult } from '../../src/import-scan/index';
import { importLegacyDocument, roomFromScene } from '../../src/retail/index';
import * as retail from '../../src/retail/index';
import { makeDoc } from '../rules/helpers';

type Vec = [number, number];
type Nodes = Record<string, any>;
type Scan = ScanImportResult & { ok: true };
type Scene = { nodes: Nodes; rootNodeIds: string[]; warnings: { code: string; message: string }[] };

const sample = JSON.parse(readFileSync(resolve(import.meta.dirname, '../fixtures/scans/roomtrace-sample.json'), 'utf8'));
const source = { kind: 'roomtrace' as const, fileName: 'roomtrace-sample.json' };

function scanOf(json: unknown): Scan {
  const r = importRoomTrace(json);
  if (!r.ok) throw new Error(`fixture did not import: ${JSON.stringify(r.errors)}`);
  return r;
}
const withDoors = (n: number): unknown => {
  const copy = JSON.parse(JSON.stringify(sample));
  copy.rooms[0].doors = Array.from({ length: n }, (_, i) => ({ id: `door-${i}` }));
  return copy;
};
const build = (scan: Scan, name = 'Scanned shop'): Scene => (retail as any).sceneFromScan(scan, source, name);
const mapPoint = (p: { x: number; y: number }): Vec => [p.x / 1e6, -p.y / 1e6];
const nodesOfType = (s: Scene, type: string): any[] => Object.values(s.nodes).filter((n) => n.type === type);

/** Same cyclic sequence of points: some rotation of `b` (same direction or reversed) matches `a` within tol. */
function sameCycle(a: Vec[], b: Vec[], tol: number): boolean {
  if (a.length !== b.length) return false;
  const n = a.length;
  const close = (p: Vec, q: Vec): boolean => Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol;
  for (const seq of [b, [...b].reverse()]) {
    for (let s = 0; s < n; s++) if (a.every((p, i) => close(p, seq[(i + s) % n]!))) return true;
  }
  return false;
}

describe('sceneFromScan: the RoomTrace sample becomes a scene', () => {
  const scan = scanOf(sample);
  const outline = scan.room.outline;

  it('is exported by the retail extension', () => {
    expect(typeof (retail as any).sceneFromScan).toBe('function');
  });

  it('has one wall per room corner (7 walls) and no products', () => {
    const scene = build(scan);
    expect(outline).toHaveLength(7);
    expect(nodesOfType(scene, 'wall')).toHaveLength(7);
    expect(nodesOfType(scene, 'item')).toHaveLength(0);
  });

  it('has one zone whose polygon is the room outline under (x/1e6, -y/1e6), as a cycle', () => {
    const zones = nodesOfType(build(scan), 'zone');
    expect(zones).toHaveLength(1);
    expect(sameCycle(zones[0].polygon, outline.map(mapPoint), 1e-9)).toBe(true);
  });

  it('is exactly the scene importLegacyDocument builds for that room with no products or placements', () => {
    const legacy = importLegacyDocument(makeDoc(scan.room, [], []) as never) as unknown as Scene;
    // The room takes its name from the document, so build with makeDoc's name.
    const scene = build(scan, 'Test document');
    const stripMeta = (nodes: Nodes): Nodes => {
      const copy = JSON.parse(JSON.stringify(nodes));
      for (const n of Object.values(copy) as any[]) if (n.type === 'site') delete n.metadata;
      return copy;
    };
    expect(Object.keys(scene.nodes).sort()).toEqual(Object.keys(legacy.nodes).sort());
    expect(scene.rootNodeIds).toEqual(legacy.rootNodeIds);
    for (const type of ['wall', 'zone', 'window', 'building', 'level']) {
      const pick = (s: Scene): Nodes => Object.fromEntries(Object.entries(stripMeta(s.nodes)).filter(([, n]) => (n as any).type === type));
      expect(pick(scene), type).toEqual(pick(legacy));
    }
  });

  it('keeps the provenance on the site node: source, findings and pendingWindows exactly', () => {
    const site = nodesOfType(build(scan), 'site')[0];
    expect(site.metadata.retail.import).toEqual({ source, findings: scan.findings, pendingWindows: scan.pendingWindows });
    // the sample has a window without a sill height (pending) and the 'no-doors' / 'axes-assumed' findings
    expect(scan.pendingWindows).toHaveLength(1);
    expect(scan.findings.map((f) => f.code)).toContain('window-sill-unknown');
  });

  it('invents no door: the scene has no door node', () => {
    expect(nodesOfType(build(scanOf(withDoors(2))), 'door')).toHaveLength(0);
    expect(nodesOfType(build(scan), 'door')).toHaveLength(0);
  });

  it('warns doors-need-review only when the scan counted doors, naming the count', () => {
    expect(scan.findings.map((f) => f.code)).toContain('no-doors');
    expect(build(scan).warnings.map((w) => w.code)).not.toContain('doors-need-review');
    const three = build(scanOf(withDoors(3))).warnings.filter((w) => w.code === 'doors-need-review');
    expect(three).toHaveLength(1);
    expect(three[0]!.message).toContain('3');
  });

  it('round trip: roomFromScene gives back the room outline (cyclic, within 1 um)', () => {
    const back = roomFromScene(build(scan).nodes as never);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    const a = back.room.outline.map((p) => [p.x, p.y] as Vec);
    const b = outline.map((p) => [p.x, p.y] as Vec);
    expect(sameCycle(a, b, 1)).toBe(true);
  });

  it('is deterministic (byte-identical twice) and does not mutate the scan', () => {
    const frozen = JSON.stringify(scan);
    const one = JSON.stringify(build(scan));
    const two = JSON.stringify(build(scan));
    expect(one).toBe(two);
    expect(JSON.stringify(scan)).toBe(frozen);
  });
});
