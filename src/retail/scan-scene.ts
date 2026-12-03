/**
 * A room scan as a Pascal scene (plan step 2.5, decision 0009 decision 5). The scan app's file goes
 * through its adapter and the shared normalization (src/import-scan) into one normalized room; that
 * room is built with Pascal's own room operations exactly as a legacy room is (importLegacyDocument).
 * The scan's findings and the windows it could not place stay on the site node for the owner's
 * review, with where they came from. Doors are never invented: a scan only counts them.
 */
import type { AnyNode } from '@pascal-app/core';
import { SCHEMA_VERSION } from '../core/index';
import type { ScanImportResult } from '../import-scan/index';
import { importLegacyDocument, SITE_ID } from './legacy-import';
import type { ImportWarning } from './legacy-import';

export type ScanSource = { kind: 'roomtrace'; fileName: string };

export function sceneFromScan(
  scan: Extract<ScanImportResult, { ok: true }>,
  source: ScanSource,
  name: string,
): { nodes: Record<string, AnyNode>; rootNodeIds: string[]; warnings: ImportWarning[] } {
  const built = importLegacyDocument({ schemaVersion: SCHEMA_VERSION, id: 'scan', name, room: scan.room, products: [], placements: [] });
  const notRead = scan.findings.find((f) => f.code === 'doors-not-read');
  const doorCount = notRead && notRead.code === 'doors-not-read' ? notRead.count : 0;
  const warnings = [...built.warnings];
  if (doorCount > 0)
    warnings.push({ code: 'doors-need-review', message: `The scan found ${doorCount} door(s) but not where they are; add them on the plan.` });
  const site = built.nodes[SITE_ID]!;
  const metadata = (site.metadata ?? {}) as Record<string, unknown>;
  const retail = (metadata.retail ?? {}) as Record<string, unknown>;
  const nodes = {
    ...built.nodes,
    [SITE_ID]: { ...site, metadata: { ...metadata, retail: { ...retail, import: { source, findings: scan.findings, pendingWindows: scan.pendingWindows } } } } as AnyNode,
  };
  return { nodes, rootNodeIds: built.rootNodeIds, warnings };
}

