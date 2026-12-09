# Plan: Pascal-First View-3D

**Status:** accepted 2026-12-02 (`../decisions/0009-pascal-first-architecture.md`). Replaces the
remaining parts of the former Milestone 2-4 plan (in git history) (Milestones 2 and 3 are done; its section 3 "outputs" is
redone here as step 6). Work on one branch, small coherent commits, test first, CI green on Ubuntu
and Windows after every step.

Every step starts with the research workflow of 0009 (focused Context7 queries; the installed
package's exports, declarations and source where Context7 is silent) and ends with evidence from a
tool run. Gates are implementation steps, not reports: each gate's result is a row in the table at
the end of this file and decides what the next step builds.

## Step 0. Pascal 1.1.6

Upgrade `core`, `viewer`, `editor`, `nodes` from 1.1.4 to 1.1.6 in one exact-version command,
following `../UPGRADING_PASCAL.md` (changelog, assets, icons, remote URLs, caches, `.d.ts` shim,
WebGPU gate test). Re-check that every API in 0009's table is still public.
**Done when:** typecheck, Vitest, e2e and the packaged-app Pascal tests are green; one copy of each
package; no `next`; no remote request. Also fix NOTES question 22 (popErrorScope) if 1.1.6 does not.

## Step 1. Gates (spike tests in `test/spikes/` or `test/pascal/`, existing Vitest/Playwright only)

Ground truth: hand-worked cases in `test/oracle` style plus the existing scenarios (L-shaped,
angled entrance, columns, rotated shop, real products). Each gate states resolution, approximation
and tolerance separately and classifies the subsystem (replace / extend / retain).

| Gate | Pascal side | Compared with |
|---|---|---|
| G1 Product as node | native `ItemNode` holding product id, variant id, revision; size derived from the snapshot; schema, store, undo, save/load, Usage Field, Spatial Grid, Layout Clearance and rendering all read it | `src/core` Product/Placement, `src/catalog` |
| G2 Footprints and collisions | `plan-footprint`, `findItemItemCollisions`, `canPlaceOnFloorFootprints`, `floorItemFit`, `collectDoorKeepouts` (rotated fixtures in angled shops: AABB versus true footprint) | `src/geometry` rect/overlap, `validateLayout` overlap/outside/column/blocked-door |
| G3 Walking access | `measureUsage`/`usageShapes`/`usageIssues` with `setSdfChecks(true)`; our thresholds applied to its measured widths: secondary aisle, main aisle to checkout, every customer and staff zone, several entrances | `walkingViolations`, `accessZones` |
| G4 Candidate search | `generatePlacementCandidates`, `findValidPlacement`, `classifyPlacement`, `createSnapshotSpatialGrid` on a detached scene; speed and determinism | `src/layout` phases and `src/layout/state.ts` checks |
| G5 Measurements | `@pascal-app/lingo` | `test/core/length-input` tables (ft-in, fractions, Arabic digits) |
| G6 Scene operations | agent operations / `apply_patch` semantics: one undo step, refusals, save and reopen byte-stable, deterministic | `app/renderer/state` |
| G7 GLB contract | glTF Transform (`readBinary`, `getBounds`) + Khronos gltf-validator | `src/model-contract` tests |
| G8 Local MCP | `@pascal-app/mcp` (same version) on stdio/loopback, offline, Windows; routed to the app's live scene | none (new) |
| G9 Layout algorithms | Pascal's placement/furnish/distribution functions first, then free JS/WASM libraries for packing, row generation, constraint solving and optimization (Context7 per concern, then source); deterministic and offline | every algorithm in `src/layout` (search, cash-wrap, walls, island-grid, score, rank) and the geometric parts of `src/rules`; each kept only if no reusable algorithm fits, with the reason recorded |

## Step 2. Retail extension on Pascal

Code: pure retail logic in `src/retail/` (imports Pascal core public subpaths and our `src/catalog`,
`src/rules/config.ts`; no React, no Electron); UI in `app/renderer/pascal/`.

1. **Products** (G1): catalog -> project product snapshot -> fixture node. Unknown size, product or
   price cannot be placed, by UI or agent. Catalog edits never change a saved project.
2. **Retail checks**: our thresholds and rules as `registerSceneCheck` + `placementNotice`, built on
   G2/G3 results; findings in Arabic and English by code (`app/renderer/i18n`).
3. **Shared operations**: place, move, rotate (quarter turn to the nearest wall), duplicate, delete,
   snap to wall / back to back, as agent operations used by the UI and MCP. Business rules enforced
   inside them.
4. **Layout**: the retail objectives and priorities of `0003` (checkout block, wall units, island
   rows, ranking key, explained score) expressed as constraints and objectives, computed by the
   algorithms G4 and G9 selected; handwritten search, packing or row code stays only where G9 found
   nothing suitable; runs on a detached snapshot in the worker;
   result applied as one undoable change to retail fixtures only; stale proposals refused (room
   geometry, product revisions, config).
5. **Import** (0009 decision 5): normalized floorplan model; RoomTrace adapter; scene built with
   Pascal room/wall/opening operations; review screen, warnings and provenance kept; doors only from
   reliable data or the owner's review.
6. **Legacy projects**: one importer from the old design-document JSON to a Pascal scene + product
   snapshots, so the owner's saved files still open.

**Done when:** every legacy layout scenario reproduces its option 1 (fixtures placed, complete
checkout block, no violation) within the gate's stated tolerance, deterministically, and the
oracle agrees.

## Step 3. MCP proof and agent assessment

Scripted local calls (a Vitest or Playwright test, no model): read the real catalog; place, move,
rotate, delete; receive retail findings; generate and apply a layout; undo; save and reopen; all on
the app's live scene. Then a short written assessment (in `../NOTES.md`) of Pascal's agent
infrastructure, AI Layout Studio, SceneSmith, OpenPlan3D and Aedifex: licence, what is reusable,
what not. No assistant is built.

## Step 4. Pascal becomes the app

Start screen opens the project in Pascal (in the main window or its window, whichever the CSP and
security tests allow); our panels (catalog, products, layout options, findings, import review) as
Pascal host panels/views, Arabic and English; save/open through `app/main` dialogs.
Then retire, each only after its gate and Step 2 replacement are green: `app/renderer/editor-2d`,
`app/renderer/view-3d`, `app/renderer/state`, the old document path in `app/renderer/storage`, and
the parts of `src/geometry`, `src/rules`, `src/layout`, `src/render-svg`, `src/model-contract` and
`src/core` the gates marked "replace". Update `ARCHITECTURE.md` and `test/architecture` with each
removal.

## Step 5. Outputs (former M4)

Pascal-native first: floorplan PDF and sheets, snapshot images (`createSnapshotPipeline`), GLB/USDZ.
Ours only where missing: bill of materials and quote from the product snapshots (integer cents,
unverified and unknown prices marked, never summed silently); Arabic sheet through Electron
`printToPDF` where Pascal's PDF cannot shape Arabic.

## Final acceptance

- The unsigned Windows installer installs and runs offline; the owner draws or imports a shop,
  places real products by hand or automatically, sees retail findings, undoes, saves, reopens and
  exports, in Arabic or English.
- No legacy editor or second geometry engine remains in production.
- Vitest, e2e (also against the packaged app) and CI on Ubuntu and Windows are green.

## Gate results

| Gate | Result | Class | Evidence |
|---|---|---|---|
| Step 0 Pascal 1.1.6 | Done 2026-12-02. One copy of each package, no `next`; same subpath exports; every 0009 API public; no new icon, sound or Iconify name | - | `test/pascal/api.test.ts`; typecheck, 973 Vitest, 141 e2e, packaged-app `pascal.spec` + `smoke.spec` green locally |
| G1 Product as node | Pass. Native `ItemNode` holds product id, variant id, revision in `metadata.retail`; size = snapshot variant µm / 1e6 into `asset.dimensions` [w, h, d], scale fixed at 1. Store create = one undo step; undo/redo and save/load keep it byte-stable. Usage Field reads its true rotated footprint (corner within 1e-6 m of the hand value; Pascal marks it `approx`, "a catalogue model: its box", so its findings are informational until the fixture has a script or baked outline). Layout Clearance and `floorItemFit` read it. Resolution: float metres, every seed size round-trips to the micrometre. Rendering: placeholder `asset://` model, proven in Step 4 | Replace `Placement` (src/core) by `ItemNode` + `metadata.retail`; extend with `src/retail` snapshots; retain `Product`/catalog | `test/retail/product-node.test.ts` (16 tests) |
| G2 Footprints and collisions | Measured. `findItemItemCollisions` reads plan AABBs: exact for unturned fixtures, but two 45° fixtures with a true 0.10 m gap are reported as overlapping. Usage Field prisms give the true rotated rectangle; `polygon-boolean` intersection/difference on them is exact to its 0.1 mm grid (0.2 m² overlap read within 1e-4 m²; column overlap 0.04 m² likewise). A 1 mm overlap is found with `planFootprintCorners(..., inset 0.4 mm)`, 0.5 mm is not. `planFootprintCorners` turns opposite to three.js: call it with −rotation (proven equal to the Usage Field). Pascal's room checks (`floorItemFit`, `classifyPlacement` with room bounds) miss a fixture 0.88 m² outside an L-shaped room; `difference(footprint, zone)` finds it. `collectDoorKeepouts` defaults to 0.65 m × (door + 0.10 m), residential; with `clearDepth` 1.525 and `sidePad` 0.455 it holds our ADA zone | Replace `src/geometry` rect/overlap and `validateLayout` overlap/outside/column with retail checks built on Pascal footprints + `polygon-boolean`; extend door keep-outs by configuration (swing shape: G3) | `test/pascal/g2-footprints.test.ts` (10 tests) |
| G3 Walking access | Pass with a retail extension. `measureUsage` on a detached copy with a probe zone over the floor to reach (a fixture's customer or staff zone, the checkout front) gives the widest path's width from the entrance, refined to the mm and naming its bounds: gaps of 0.80, 0.95, 1.00 and 1.30 m read exactly; a closed row reads `reached: false`; `entranceDoorId` measures from each entrance (several entrances: the smallest reading counts); deterministic; about 0.3 s per measure on the 95 m² shop (2 cm field). Pascal counts the doorway in the route: a 0.9 m door (0.86 m between jambs) bounds every reading, so the measuring copy widens the entrance opening (or the door gets its own rule). Below Pascal's 0.60 m unit of passage the floor is a pocket and the reading is ~5 mm low (0.50 -> 0.495, 0.60 -> 0.595; exact from 0.62 m), so our 600 mm staff way is judged conservatively within 5 mm. Our thresholds (915 / 1200 / 600 mm) are applied to the readings; Pascal's 0.90 m `PASSAGE_M` and its findings are not used | Replace `walkingViolations`/`walkableRegion` (clipper offsets) by Usage Field readings; extend with probe zones and our thresholds; `accessZones` (where the zones are) retained as retail semantics | `test/pascal/g3-walking.test.ts` (7 tests) |
| G4 Candidate search | Partial reuse. `generatePlacementCandidates` and `findValidPlacement` are deterministic and fast (well under 1 ms a call) and take our own lateral/inset steps; by default they step 0.25 m into the room before sliding 0.4 m along the wall (residential), and they test plan AABBs (G2: false overlaps for turned fixtures). `place_in_room` sets wall-bound pieces 5 cm off the wall face and one item at a time, so it cannot build flush wall runs. `createSnapshotSpatialGrid` finds obstacles through the node registry (`@pascal-app/nodes`, registered in the page), so a worker without it sees none; its test is plan boxes. The Usage Field takes ~95 ms (5 cm) to ~250 ms (2 cm) per measure of 30 fixtures, against ~0.2 s for a whole legacy layout: it validates finished options and live edits, it cannot be the per-candidate check Measured 2026-12-03 for moving the search's walking check onto the Usage Field: the legacy engine runs 153 to 683 walking checks per layout (l-shape-with-column 683 in 611 ms, angled-wall 232 in 203 ms, small-overfull 376 in 350 ms, protected-doorway 153 in 95 ms, angled-entrance 317 in 149 ms, walls-full 284 in 404 ms); at 0.1-0.25 s per Usage Field measure that is about 15 s to nearly 3 min per layout. Checking each finished option with the Usage Field and repairing by its named bounds drops fixtures the in-loop check keeps (option 1 would no longer match). Open for the owner (NOTES question 23): keep the legacy walking check (clipper offsets) as the search's fast pre-filter with the Usage Field authoritative for every finished option and live edit, or accept a much slower layout. Owner answer 2026-12-09: option (a), the legacy walking check stays as the pre-filter; every option carries the Usage Field and retail findings of the scene it makes (`LayoutProposal.findings`, test/retail/layout.test.ts) | Extend: candidates from `generatePlacementCandidates` with our flush stops (insets 0), validity from G2 exact footprints and configured door keep-outs; the walking check of the search loop is decided in step 2.4 with a measured prototype (Usage Field per option with repair by its named bounds, or a coarse field) | `test/pascal/g4-candidates.test.ts` (7 tests) |
| G5 Measurements | Partial. Pascal's `measurement('length', unit)` (core/agent-tools, lingo 0.5.0 inside) reads 16 of our hand-worked lengths to the micrometre, ft-in and fractions included. It refuses Arabic-Indic digits (`٣٠٠٠`, `1٫5 m`), reads `1.2M` as a concentration, and reads `1,5` as 1.5 mm where ours asks for a point (it does refuse `1,200`). Arabic-friendly input is a principle, so a wrapper would need half our parser | Retain `src/core/length-input` for the owner's input; agent and MCP inputs use Pascal's `measurement` as they do; revisit at a lingo upgrade | `test/pascal/g5-measurements.test.ts` (19 tests) |
| G6 Scene operations | Pass with one limit. Agent operations plan `{ result, changes }` without touching the store; the host's `applyNodeChanges` is one undo step, also for several operations merged with `mergeSceneChanges`; undo restores the scene document byte for byte; moves are deterministic; refusals throw `AgentRefusal` with a code and leave the store unchanged. `move_node` reads `to` as [x, z] and `rotation` in degrees. `duplicate_node` copies `metadata.retail` but draws a random id per call, so a deterministic layout cannot use it for its ids | Replace `app/renderer/state` (document store, `placement-commands`) by Pascal's store + retail agent operations (same `{ result, changes }` shape, `AgentRefusal` codes); our place/duplicate assign deterministic ids | `test/pascal/g6-operations.test.ts` (6 tests) |
| G7 GLB contract | Pass, new libraries. Pascal has no model contract (it reads only material names, `readGlbSurfaces`). glTF Transform measures from the vertices: the exact box 1.2 × 2.1 × 0.4 m, a translated node, and a lying min/max header still read right, where our validator trusts the header (it reports a 1.5 m width); external buffers are refused offline. The Khronos validator names the lying header (`ACCESSOR_MIN/MAX_MISMATCH`) and errors on glTF 1.0 | Replace the GLB reading and measuring in `src/model-contract` by glTF Transform + the Khronos validator; retain our contract rules (size within 1 mm of the variant, floor origin, file name) | `test/spikes/g7-glb-contract.test.ts` (7 tests); `docs/STACK.md` |
| G8 Local MCP | Pass in-process. `createPascalMcpServer({ bridge: new SceneBridge() })` binds the editor's own `useScene` store, so the MCP edits the scene the app shows (no second scene): `get_scene` reads it, `apply_patch` places a real product made by `fixtureNode`, `undo` removes it, a bad patch is a coded tool error that changes nothing, and no fetch is made. Transport here is the SDK's in-memory pair; stdio/loopback from Electron's main to the page and the Windows run are step 3 | New (adopt `@pascal-app/mcp` 1.1.6 in the page, retail tools registered with `registerOperationTool`) | `test/spikes/g8-mcp.test.ts` (5 tests); `docs/STACK.md` |
| G9 Layout algorithms | Assessed (Context7: `/soimy/maxrects-packer`, `/lume/kiwi`, `/jwally/jslpsolver`; Pascal source). Wall phase: Pascal candidates + G2 checks replace `wallStops`/`placeOnWalls` machinery; `place_in_room`/`furnish_room` (residential gaps, one item, room types) and `@pascal-app/editor/distribution` (pipe and duct runs with ports) do not fit. Island rows: no Pascal equivalent; maxrects packs rectangles into bins with no aisle, front-access or main-aisle semantics; Kiwi solves continuous linear constraints but row count and order are discrete; kept as retail semantics on Pascal checks. Search (16 orderings per counter wall and row direction) is an exhaustive enumeration of a tiny discrete space; an MILP cannot express the walking rules (non-linear) and adds float ties; kept. Score and rank are the retail objectives of 0003 (a sort), ours by definition. Geometric parts of `src/rules`: replaced per G2 and G3. No library added Added 2026-12-02 after review: MiniZinc for JavaScript 4.6.0 (MPL-2.0; Context7 `/websites/minizinc_dev_en`): under Node it drives a native executable, only its browser build runs Gecode as WebAssembly in a worker; spiked offline in Chromium (every request served from the package): a trivial model solves in 0.2-0.5 s, but a plain cm-grid retail packing (8 real-size fixtures, entrance clear space, 0.915 m front aisles as `diffn` over inflated rectangles, maximise placed) hit its 60 s limit with 3 of 8 placed and no proof of optimum; the legacy engine lays out a whole scenario in ~0.2 s. Not adopted; a row-based formulation is the way to revisit it. Also checked: the cabinet-run machinery (`runWallConstraints`, `fillCabinetContinuousSpan`) is internal to `@pascal-app/nodes`; only kitchen-specific `validateCabinetRun` is public. | Replace machinery as stated; keep island-grid, search, score, rank as retail objectives with the reason above; their walking check is the pre-filter of question 23 (a), Pascal's findings decide each option | this row; `docs/NOTES.md` 2026-12-02 G9 |
