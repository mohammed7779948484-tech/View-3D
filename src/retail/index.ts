/** Retail extension of Pascal (decision 0009): product identity, snapshots and fixture nodes. */
export { productRevision, snapshotProduct } from './product-snapshot';
export type { ProductSnapshot } from './product-snapshot';
export { fixtureNode, fixtureRefOf, fixtureSizeProblem } from './fixture-node';
export type { FixtureNodeResult, FixtureRef, FixtureSizeProblem } from './fixture-node';
export { fixtureFootprint, registerRetailChecks, retailFindings } from './checks';
export type { RetailFinding, RetailFindingType } from './checks';
export { fixtureAccessZones, walkingFindings } from './walking';
export type { AccessZone, WalkingFinding, WalkingFindingType } from './walking';
export { projectSnapshots, retailOperations } from './operations';
export type { RetailOperations } from './operations';
export { importLegacyDocument } from './legacy-import';
export type { ImportWarning, UnplacedFixture } from './legacy-import';
export { layoutKey, retailLayout, roomFromScene } from './layout';
export type { LayoutItemRef, LayoutProposal } from './layout';
export { fixtureFromPlacement } from './legacy-import';
export { sceneFromScan } from './scan-scene';
export type { ScanSource } from './scan-scene';
export { RETAIL_TOOL_CONTRACTS } from './agent-tools';
