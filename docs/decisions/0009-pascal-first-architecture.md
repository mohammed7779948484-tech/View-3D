# 0009 Pascal-First architecture

**Status:** accepted (owner, 2026-12-02). **Supersedes** `0004` (build versus buy; removed, in git history), the
"integer-micrometre design document" of `0001` and principle 3 of `0008`, and phases 3 to 5 of
`0008`. `0003` (rule-based layout), `0005`, `0006` and `0007` (local Electron app) stand.
Plan: `../plans/pascal-first-plan.md`.

## Decision

Pascal (`@pascal-app/core`, `viewer`, `editor`, `nodes`, pinned at one exact version, see
decision 10) is the engineering
foundation of View-3D, not only its editor. Our code is a **retail extension of Pascal**: product
identity, retail rules, the retail layout search, imports and commercial outputs.

**Reuse order** for every feature:
1. native Pascal functionality;
2. configuring or extending native Pascal systems (plugins, registries, checks, operations);
3. a free, open-source, commercially usable library;
4. our own code, only for what is missing and retail-specific.

No parallel engine where Pascal provides one. A residential default is not a reason to reject a
Pascal system: measure it, then extend it for retail.

**No exception for retail logic or the layout engine** (owner, 2026-12-02). The same order applies
to furniture arrangement, wall placement, packing, row generation, spatial optimization, constraint
solving, candidate generation, scoring and ranking. Being "retail business logic" is not a reason
to keep a handwritten algorithm. Our code defines **what**: product semantics, retail constraints,
objectives and priorities (e.g. checkout block near the entrance, aisle widths, ranking key of
`0003`). The **how** (search, candidates, packing, collision, optimization) comes from Pascal
(`findValidPlacement`, `generatePlacementCandidates`, `furnish_room`/`place_in_room` patterns,
spatial grid, distribution) or a suitable free JavaScript/WASM library, chosen by focused Context7
queries and source inspection, and kept only if it holds the determinism and offline rules.
Existing handwritten algorithms in `src/layout` and `src/rules` are reviewed against this, including
code written earlier in this plan.

## Research workflow (mandatory)

Before each meaningful technical step (geometry, spatial analysis, validation, scene operations,
rendering, UI, serialization, import/export):
1. Focused Context7 queries, one concern each (`/pascalorg/editor`, `/websites/deepwiki_pascalorg_editor`,
   and the library's own ID).
2. Where Context7 has no coverage (it has none for `usage-field`, `layout-clearance`, `distribution`),
   read the installed package: its `exports` map, `.d.ts` declarations, implementation and tests.
3. Confirm the API is **publicly exported in the installed version** and runs (a spike test).
   Documentation for Pascal's main branch may describe APIs we do not have.

Context7 is a coding tool, not only a research tool. Query it **while writing each call**: the
exact signature, parameters and units, return shape, refusal codes, defaults and recommended
usage pattern, so the code is written right the first time. Each query also looks for related or
more advanced functions that do the job better (a batch form, a detached-snapshot variant, a
hook already wired to the store). No call to an unfamiliar API is written from memory or guessed;
when Context7 lacks it, the installed `.d.ts` and source are the reference.

## Native systems to build on (verified public in 1.1.4; re-verify after the 1.1.6 upgrade)

| Need | Pascal entry point |
|---|---|
| Walking access, passage widths, pinch points, pockets | `@pascal-app/core/usage-field`: `measureUsage`, `usageShapes`, `usageIssues` (off until `setSdfChecks(true)`) |
| Collisions, door keep-outs, candidate positions | `@pascal-app/core/agent-operations` (re-exports layout/door clearance): `findValidPlacement`, `generatePlacementCandidates`, `classifyPlacement`, `collectOccupiedFootprints`, `findItemItemCollisions`, `collectDoorKeepouts`, `findBlockedDoors`, `gapToWalls`, `layoutIssuesFromScene` |
| Spatial index, detached candidate layouts | `@pascal-app/core/spatial-grid`: `spatialGridManager`, `createSnapshotSpatialGrid`, `canPlaceOnFloorFootprints` |
| A floor item fits its room, clears doors | `@pascal-app/core/building`: `floorItemFit` |
| Footprints and polygon booleans | `@pascal-app/core/plan-footprint`, `@pascal-app/core/polygon-boolean` |
| Retail findings in the scene check | `registerSceneCheck`, `registerSceneReport` (`verifyScene`) |
| Warnings while dragging | `NodeDefinition.placementNotice` |
| Scene edits, one undo step | agent operations `{ result, changes }`, `apply_patch` semantics, `useScene` + zundo history |
| Rooms, walls, openings | `create_room`, `add_door`, `add_window`, `add_column` operations |
| Parametric products | `@pascal-app/core/procedural-items`, `@pascal-app/geometry-script` (compiles locally) |
| Runs along a wall | `@pascal-app/editor/distribution` (study fit before use) |
| Typed measurements | `@pascal-app/lingo` (dependency of Pascal) |
| Views and outputs | floorplan, WebGPU viewer, walkthrough, `createSnapshotPipeline`, floorplan PDF, GLB/USDZ/IFC export |
| Agents | `PluginAgentTools`, `AgentOperations`, `@pascal-app/mcp` (same version as core, MIT) |

## The ten decisions

1. **Pascal stays the foundation.** No second editor (Aedifex or other). Other projects are
   evaluated only for a specific gap.
2. **Shared programmatic operations.** Place, move, rotate, duplicate, delete, validate, distribute
   and apply-layout are Pascal agent operations used by both the UI and agents. Business rules live
   in these operations, not in UI components or prompts. No separate command framework.
3. **Local MCP proof before retiring the legacy editors.** Scripted local calls read the real
   catalog; place, move, rotate and delete fixtures; return retail findings; generate and apply a
   layout; undo; save and reopen. Pascal's MCP infrastructure, no live model, no subscription,
   loopback or stdio only, and the MCP acts on the app's live scene (no second authoritative scene).
4. **Agent architectures are assessed, not built.** Pascal's own agent infrastructure first, then
   the relevant parts of AI Layout Studio, SceneSmith, OpenPlan3D and Aedifex: licence and fit,
   written down. No whole projects, backends, Python or live inference.
5. **Source-independent import.** One small normalized floorplan model; RoomTrace is its first
   adapter. Built into the scene with Pascal's room/wall/opening operations, keeping the review
   screen, warnings and provenance. Door positions come only from reliable source data or the
   owner's review. Missing measurements are never invented.
6. **Product identity and immutable snapshots.** Every placed fixture references product id,
   variant id and product revision. The project stores each used product revision once; catalog
   edits never change a saved project. Pascal's size fields are derived from that snapshot and are
   not independently editable. Native `ItemNode` is tried first; a separate node kind only if a
   gate shows `ItemNode` cannot hold this. Unknown sizes, products and prices cannot be placed or
   invented by a person or an agent.
7. **Transactional layout application.** A layout option is computed on a detached snapshot and
   applied as one undoable change that touches retail fixtures only (walls, openings, columns,
   imported measurements and provenance untouched). A proposal is refused as stale when the room
   geometry, a product revision or the planning config changed since it was computed.
8. **One source of truth.** The Pascal scene graph is the only editable geometry. The catalog and
   the project's product snapshots are the only product specifications. Everything else is
   derived, read-only and disposable. No second full micrometre document; exact geometry is kept
   only where a test shows Pascal's metres cannot meet the 1 mm rule. Calculations, validation and
   layout stay deterministic; future AI suggestions need not be.
9. **No full AI assistant now.** Operations, the MCP proof and the assessment prepare it.
10. **Latest Pascal, then pinned.** Owner, 2026-12-02: move to the latest release to use its
    features. First step of the plan: `core`, `viewer`, `editor`, `nodes` (and `mcp`,
    `geometry-script` when adopted) to **1.1.6** (npm `latest`, released 2026-11-17), one exact
    version, following `../UPGRADING_PASCAL.md`, with the full suite and the packaged app green.
    After that, pin again: later upgrades are deliberate, one at a time, never mixed with feature
    work. Every API is verified against the installed version, not against main-branch docs.

## Evidence-based replacement

A subsystem is replaced only after a gate test on **independent ground-truth cases** (worked out by
hand, `test/oracle` style), not only by comparison with our engine. Each gate classifies the
subsystem: full replacement, partial reuse with a retail extension, or retained. Legacy code is
removed once its replacement is integrated and verified; two production engines are not kept.

Every gate keeps: our planning thresholds (`src/rules/config.ts`); access to each fixture's customer
and staff zones; several entrances; the main aisle to the checkout; angled and irregular shops;
rotated fixtures, columns, door swings; 1 mm dimensional truth; deterministic layout; offline
Windows. Each gate states measurement resolution (for example a 2 cm field), geometric
approximation (for example an axis-aligned box around a rotated fixture) and rule tolerance
separately. Pascal's residential defaults (0.90 m passage, 8 cm item gap) never replace ours
silently.

## Constraints

- Offline: no request leaves the machine (`0007`, `0008` phase 1 proofs stay).
- Free, open-source, commercially usable only; no paid service, cloud dependency or Python sidecar.
- Not added unless a gate shows Pascal cannot do the job: Recast Navigation, Flatten JS, OR-Tools.
- Candidates, adopted only through a spike and a `STACK.md` entry: glTF Transform and Khronos
  gltf-validator (GLB contract), `@pascal-app/mcp` (same version as core).
- Pascal's own UI stays English (`0008`); our screens and outputs stay Arabic and English.
