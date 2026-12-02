// Step 0 of docs/plans/pascal-first-plan.md: Pascal is pinned at 1.1.6, installed once, and every
// API in decision 0009's table ("Native systems to build on") is public in the installed version.
// Viewer and editor are not imported (they need a DOM/WebGPU); their typings are checked as text.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as usageField from '@pascal-app/core/usage-field';
import * as agentOps from '@pascal-app/core/agent-operations';
import * as spatialGrid from '@pascal-app/core/spatial-grid';
import * as building from '@pascal-app/core/building';
import * as planFootprint from '@pascal-app/core/plan-footprint';
import * as polygonBoolean from '@pascal-app/core/polygon-boolean';

const root = resolve(__dirname, '../..');
const PACKAGES = ['core', 'viewer', 'editor', 'nodes'] as const;
const WANTED = '1.1.6';

function readJson(path: string): Record<string, any> {
  return JSON.parse(readFileSync(path, 'utf8'));
}

describe('Pascal pin and install (0009, Step 0)', () => {
  for (const name of PACKAGES) {
    it(`@pascal-app/${name} is installed at ${WANTED}`, () => {
      const pkg = readJson(resolve(root, 'node_modules/@pascal-app', name, 'package.json'));
      expect(pkg.version).toBe(WANTED);
    });
    it(`root package.json pins @pascal-app/${name} at exactly ${WANTED}`, () => {
      const pkg = readJson(resolve(root, 'package.json'));
      expect(pkg.devDependencies[`@pascal-app/${name}`]).toBe(WANTED);
    });
  }

  for (const name of PACKAGES) {
    it(`exactly one @pascal-app+${name} copy in node_modules/.pnpm`, () => {
      const dirs = readdirSync(resolve(root, 'node_modules/.pnpm')).filter((d) =>
        d.startsWith(`@pascal-app+${name}@`),
      );
      expect(dirs).toHaveLength(1);
    });
  }

  it('node_modules/next does not exist', () => {
    expect(existsSync(resolve(root, 'node_modules/next'))).toBe(false);
  });
});

function expectFunctions(mod: Record<string, unknown>, names: string[]) {
  for (const n of names) expect(typeof mod[n], n).toBe('function');
}

describe('0009 API table is public in the installed Pascal', () => {
  it('core/usage-field', () => {
    expectFunctions(usageField, ['measureUsage', 'usageShapes', 'usageIssues', 'setSdfChecks']);
  });
  it('core/agent-operations', () => {
    expectFunctions(agentOps, [
      'findValidPlacement',
      'generatePlacementCandidates',
      'classifyPlacement',
      'collectOccupiedFootprints',
      'findItemItemCollisions',
      'collectDoorKeepouts',
      'findBlockedDoors',
      'gapToWalls',
      'layoutIssuesFromScene',
      'registerSceneCheck',
      'registerSceneReport',
      'verifyScene',
    ]);
  });
  it('core/spatial-grid', () => {
    expectFunctions(spatialGrid, ['createSnapshotSpatialGrid']);
    expect(typeof spatialGrid.spatialGridManager.canPlaceOnFloorFootprints).toBe('function');
    expect(typeof spatialGrid.SpatialGridManager).toBe('function');
  });
  it('core/building', () => {
    expectFunctions(building, ['floorItemFit']);
  });
  it('core/plan-footprint', () => {
    expectFunctions(planFootprint, ['planFootprintAABB', 'planFootprintCorners']);
  });
  it('core/polygon-boolean', () => {
    expectFunctions(polygonBoolean, ['union', 'difference', 'intersection', 'area']);
  });
  it('viewer typings declare createSnapshotPipeline', () => {
    const dts = readFileSync(
      resolve(root, 'node_modules/@pascal-app/viewer/dist/index.d.ts'),
      'utf8',
    );
    expect(dts).toContain('createSnapshotPipeline');
  });
});
