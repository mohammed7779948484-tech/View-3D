/**
 * The project text the main window hands to Pascal's window, as a Pascal scene; and a scene as file
 * text. A saved scene (`view3d-scene`) opens as it is; a legacy design document is built with
 * Pascal's own operations (importLegacyDocument, plan step 2.6). Pure.
 */
import { importLegacyDocument } from '../../../src/retail/index';
import { readDocument } from '../storage/project-file';

export const SCENE_FORMAT = 'view3d-scene';
export const SCENE_VERSION = 1;
export type SceneFile = { nodes: Record<string, unknown>; rootNodeIds: string[] };

export function isSceneFile(json: unknown): json is { format: typeof SCENE_FORMAT; version: number; scene: SceneFile } {
  const j = json as { format?: unknown; version?: unknown; scene?: { nodes?: unknown; rootNodeIds?: unknown } } | null;
  return j !== null && typeof j === 'object' && j.format === SCENE_FORMAT && j.version === SCENE_VERSION && typeof j.scene?.nodes === 'object' && Array.isArray(j.scene?.rootNodeIds);
}

export function sceneFromProjectText(text: string): { ok: true; scene: SceneFile } | { ok: false; message: string } {
  const clean = text.startsWith('﻿') ? text.slice(1) : text;
  try {
    const json: unknown = JSON.parse(clean);
    if (isSceneFile(json)) return { ok: true, scene: json.scene };
  } catch {
    // Not JSON: readDocument says so below.
  }
  const read = readDocument(clean);
  if (!read.ok) return { ok: false, message: read.message };
  const built = importLegacyDocument(read.document);
  return { ok: true, scene: { nodes: built.nodes, rootNodeIds: built.rootNodeIds } };
}

/** Two-space JSON with one final newline, as project files are written. */
export const sceneFileText = (scene: SceneFile): string => `${JSON.stringify({ format: SCENE_FORMAT, version: SCENE_VERSION, scene }, null, 2)}\n`;
