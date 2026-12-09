# Architecture

The single source of truth for how the code is organised and grown. If the code and this
document disagree, fix one of them in the same change. `test/architecture/imports.test.ts`
enforces the import rules below.

## 1. The idea in one picture

Target (Pascal-First, `decisions/0009`, `plans/pascal-first-plan.md`):

```
   Pascal scene graph (metres)  <- the only editable geometry      catalog + project product
   walls, openings, columns, fixture nodes                         snapshots <- the only product specs
        |                                                                   |
        +---- Pascal native: editor, floorplan, WebGPU viewer, history, Usage Field, Spatial Grid,
        |     Layout Clearance, floorItemFit, verifyScene, agent operations, MCP, exports
        |
        +---- src/retail (ours, pure): product -> node, retail checks (registerSceneCheck,
              placementNotice), shared operations, retail layout search, import normalization, BOM
```

Nothing keeps its own copy of the layout: findings, layout options, plans, BOM and exports are
derived from the scene and the snapshots each time.

**Transition.** The legacy editors are retired (plan step 4, owner 2026-12-09): `editor-2d`,
`view-3d`, `state`, the project screen and `src/capture` are gone, and every room is drawn and
edited in Pascal's window. The integer-micrometre design document (`src/core`) stays as the legacy
project file format (imported by `importLegacyDocument`) and as the layout engine's input.
`src/geometry` and `src/rules` stay only as the layout search's own validity check, its fast
pre-filter (NOTES question 23, option a): nothing else judges a layout with them; Pascal's checks
and Usage Field decide every finished option and every live edit. Sections 2 to 9 below still
describe those kept parts.
Where they conflict with 0009 for new code, 0009 wins: new retail logic goes in `src/retail/`
(imports `@pascal-app/core` public subpaths, `src/catalog`, `src/rules/config.ts`; no React, no
Electron), its UI in `app/renderer/pascal/`.

## 2. Module map

One package, folders under `src/`. Each folder exports its public API from `index.ts`; import
from the folder's index, not from files inside another folder.

| Folder | Owns | Public API (main names) |
|---|---|---|
| `src/core` | Units and the design-document schema | `toUm`, `fromUm`, `formatLength`, `DesignDocumentSchema`, `parseDesignDocument`, `migrate`, types `DesignDocument`, `Room`, `Opening`, `Product`, `Variant`, `Placement` |
| `src/geometry` | Exact 2D geometry on integer micrometres | `cross`, `orientation`, `area2`, `pointInPolygon`, `validateRoomOutline`, `wallSegments`, `rectCorners`, `rectsOverlap`, `rectInsidePolygon`, `rectIntersectsPolygon`, `minClearance`, `openingSegment`, `doorSwingZone`, `insetPolygon`, `offsetPolygon`, `unionPolygons`, `differencePolygons`, `intersectPolygons` |
| `src/catalog` | The real product list, the owner's catalog file and its edits | `seedProducts`, `findProduct`, `isPlaceable`, `seedCatalog`, `parseCatalog`, `serializeCatalog`, `ownerProduct`, `addProduct`, `updateProduct`, `removeProduct`, `confirmProduct` |
| `src/rules` | Planning numbers, and the layout search's validity rules (its pre-filter; Pascal judges the result) | `defaultConfig`, `configSources`, `validateRoom`, `normalizeOutline`, `keepClearZones`, `accessZones`, `validateLayout`, `walkingViolations` |
| `src/layout` | Automatic layout | `autoLayout`, `describeObstacles`, types `LayoutRequest`, `LayoutOption`, `LayoutResult` |
| `src/render-svg` | The 2D plan as SVG; PNG export | `renderPlanSvg` (portable), `svgToPng` in `png.ts` (Node only) |
| `src/import-scan` | Room scans: one adapter per scan app (RoomTrace JSON v2), shared normalization | `importRoomTrace`, `readRoomTrace`, `normalizeScan` |
| `src/model-contract` | The model contract for product 3D files (`docs/MODEL_CONTRACT.md`) | `validateModel`, types `ModelProblem`, `ModelResult` |
| `src/retail` | The retail extension of Pascal (0009): product snapshots and revisions, fixtures as Pascal `ItemNode`s | `productRevision`, `snapshotProduct`, `fixtureNode`, `fixtureRefOf`, `fixtureSizeProblem`, types `ProductSnapshot`, `FixtureRef` |

## 3. Dependency direction

An arrow means "may import".

```
core        (imports nothing)
geometry    (imports nothing)
catalog     -> core
rules       -> core, geometry
layout      -> core, geometry, rules
render-svg  -> core, geometry
import-scan -> core, geometry, rules
model-contract -> core
retail      -> core, catalog, rules, layout, import-scan   (and @pascal-app/core public subpaths; layout = the retail search kept by gate G9)
```

- Nothing under `src/` imports from `test/`.
- `clipper2-ts` is imported only by `src/geometry/clip.ts`; `@resvg/resvg-js` only by
  `src/render-svg/png.ts`. A wrapped library has one importer so it can be replaced in one place.
- `core`, `geometry`, `catalog`, `rules`, `layout`, `import-scan`, `model-contract` and `retail` are portable: no Node built-ins and no
  DOM. They must run unchanged in a browser, a Web Worker and Node.
- `rules` does not import `catalog`: rules work on the products embedded in the document.

Adding a folder or an arrow means editing the table in `test/architecture/imports.test.ts` and
this section together.

## 4. Where new code goes

| You are adding | Put it in | And |
|---|---|---|
| A planning number (an aisle width, a depth) | `src/rules/config.ts` with its source in `configSources` | No number inline anywhere else |
| A validity rule | `src/rules/validate.ts` (a new `RuleId`); walking-type rules in `walkingViolations` | A "violates" and a "passes" test in `test/rules`, an oracle case in `test/oracle`, and the engine's local check (`localObstacle` in `src/layout/state.ts`) if the engine must respect it while placing |
| A check on the room itself | `src/rules/room.ts` (`validateRoom`) | A test per case in `test/rules/room.test.ts` |
| A new kind of fixture behaviour | A field on `Product` in `src/core/schema.ts` (bump nothing unless old documents break; see section 5), then `accessZones` in `src/rules/zones.ts`, then the engine phase that places it | Seed and test fixtures updated |
| A real product | `src/catalog/seed.ts`, website values only, `unverified` until the owner confirms | The table in `test/catalog/seed.test.ts` |
| A layout behaviour | `src/layout`, in the file of its phase (`cash-wrap.ts`, `walls.ts`, `island-grid.ts`, `score.ts`, `report.ts`) or as a search dimension in `search.ts`; shared state and checks in `state.ts`, public types in `types.ts`; no file over 400 lines (`test/architecture/layout-files.test.ts`) | A scenario in `test/layout/scenarios.ts`, a quality test, regenerated snapshots and `test/layout/golden-hashes.json` |
| A drawing change | `src/render-svg/plan.ts` | `test/render-svg`, regenerated snapshots |
| A new export (PDF, BOM, quote) | A new folder `src/export-<name>` that reads the document (and `render-svg` for the plan) | Its arrow added in section 3 and in the architecture test |
| Geometry | `src/geometry`, integer in and out | Property tests with fixed seeds |
| The app (Milestone 2 on) | `app/` beside `src/`, see section 9 | It imports the engine; the engine never imports it |

## 5. The design document

- Defined once, in `src/core/schema.ts` (zod). `parseDesignDocument` is the only way in.
- Self-contained: the products used are embedded, so a saved project never changes when the
  catalog changes.
- `schemaVersion` is checked by `migrate`. A change that old files cannot satisfy needs a new
  version and a migration step with a test; an added optional field does not.
- Frames: plan x to the right, y up; room outlines counter-clockwise; wall `i` runs from
  `outline[i]` to `outline[i + 1]`. A fixture's width runs along local +x, its depth along local
  +y, its FRONT faces local +y, and `rotationUdeg` turns it counter-clockwise.
- Derived data (footprints, zones, violations, scores, rows) is never stored in the document.

## 6. Units and precision

See `decisions/0001-units-and-precision.md`. In short: integer micrometres and micro-degrees;
names end in `Um` or `Udeg`; convert at the edges only (`toUm` on input, `formatLength` on
output); never multiply two coordinates outside `src/geometry/exact.ts`; contact tolerance 2 µm;
drawings within 1 mm of the document.

## 7. Conventions

**Naming and files.** Files are lower-case with dashes; one topic per file; a folder's
`index.ts` only re-exports. Types and functions are named for what they are in the shop
("aisle", "wall unit", "checkout block"), not for the algorithm. Every constant is named and
commented; no bare numbers in logic.

**Determinism.** No `Math.random`, no `Date`, no dependence on object key order or on the
order of an input array. Sort before you iterate when order could leak in. Compare distances
used as sort keys in whole millimetres, so a sub-micrometre difference never decides an order.

**Errors.**
- Something the owner or a file can cause (a bad room, an unknown size, a layout that breaks a
  rule) is returned as data with a stable code and a plain-English message: `RoomProblem`,
  `Violation`, `Unplaced`, `{ ok: false, errors }`. Never thrown.
- Something only a programming mistake can cause throws an `Error` (or `RangeError` for a bad
  argument), with a message that names the function.
- Messages are English sentences for now. Each carries a code, so translation (Arabic) can be
  added by code later without touching the logic.

**Tests** (`test/` mirrors `src/`).
- A failing test first, committed on its own, then the change.
- `test/fixtures`: rooms and synthetic products, all `testOnly`. `test/fixtures/rotate.ts`
  turns a whole room, for invariance tests.
- `test/layout/scenarios.ts`: the requests used by engine tests and the gallery.
- `test/oracle`: an independent judge that shares no code with `src/geometry`, `src/rules` or
  `src/layout`, with keep-clear areas worked out by hand per room. New rules get an oracle case.
- `test/snapshots`: SVG snapshots compared as text; see `decisions/0005-snapshots.md`.
- `test/architecture`: the import rules of section 3.
- After writing a test for a rule, break the rule once to see the test fail, then restore it.

## 8. Adding a dependency

1. Check `STACK.md`: is there already an answer for this capability?
2. Write a spike test in `test/spikes/libraries.test.ts` that proves it does the job.
3. Add the entry to `STACK.md`: version, release date, licence, evidence, alternatives, risk.
4. Pin the exact version. Wrap it in one file if it could ever be replaced.
5. Say why in the pull request. Paid or hosted things need the owner's yes first.

## 9. How the app will sit on the engine (Milestones 2 to 4)

Decided in outline (owner, 2026-11-11, `decisions/0007-local-electron-desktop-app.md`); details
in `plans/pascal-first-plan.md`. Built so far: `app/main` (the window, locked down; dialogs and file
access in `project-files.ts`), `app/preload` (the bridge), `app/shared` (types only: the bridge's
requests and results) and `app/renderer` (`storage/`, `i18n/`, the start screen, Pascal's window in `pascal/`; `components/ui/` holds the shadcn/ui components, `lib/utils.ts` their `cn()` helper, and
`globals.css` the Tailwind theme; renderer code imports them as `@/...`). The rest below is still planned.

V1 is a laptop-only, fully local **Electron** desktop app (electron-vite + electron-builder).

```
app/                          the desktop app                         imports ->  src/*
  main/                       Electron main process: windows, native open/save dialogs,
                              all disk access, printToPDF (M4); pascal-protocol.ts maps view3d://app/<path>
                              to a file inside the built renderer folder (Pascal's window, decisions/0008)
  preload/                    the narrow, typed API the renderer may call (no Node in the renderer):
                              window.view3d = openProject, openScan, saveProject, onCloseRequested,
                              closeWindow, loadCatalog, saveCatalog (catalog.json in userData, M3),
                              openPascal(projectText?) (Pascal's window with the current project);
                              pascal.ts: Pascal's window's own bridge, window.view3dPascal = loadCatalog, loadProject
                              (with the main window's language), saveScene, saveQuotePdf (printToPDF in a hidden, script-less window)
  shared/                     types only, imported by main, preload and renderer
  renderer/                   the main window (React): the start screen only. New shop, Open a project (a saved
                              scene or a legacy design document) and Import a shop scan (made a Pascal scene by
                              src/retail sceneFromScan) all open Pascal's window; the catalog and diagnostics stay here
    start/                    scan-review.tsx: "Check the scan" before a scanned shop opens in Pascal
    diagnostics/              the owner's one-click speed tests: Pascal's 3D view with 60 fixtures (speed-scene.ts,
                              measured by pascal/speed-meter.tsx) and the layout in its worker
    worker/                   runs src/layout off the UI thread: layout.worker.ts answers with the JSON
                              text, so the page gets autoLayout's exact bytes; run-layout.ts starts and cancels a run
    catalog/                  the owner's catalog screen and product form (M3); the file itself is
                              read and written by app/main/catalog-file.ts
    storage/  i18n/           project files (via preload), Arabic/English
    pascal/                   Pascal's editor: the app's only editor (decisions/0008, 0009), its own page (index.html,
                              own CSP) in its own window, served as view3d://app/pascal/index.html. Its assets are local:
                              public/ (Pascal's icons and sounds; no textures, decisions/0008) and decoders/draco
                              (copied from three at build). host.tsx loads the project, retail-panel.tsx is our retail
                              panel, snap-on-drop.ts settles dropped wall units, webgpu-gate.ts asks for what Pascal
                              needs. shims/ replace next/image; pascal-editor.d.ts gives tsc the editor's types
src/                          the engine (this document)              never imports app/
  import-scan/    (M2)        one adapter per scan app -> one scan model -> shared normalization
                              -> core, geometry, rules
  export-bom/     (M4)        bill of materials and quote                       -> core
  export-sheet/   (M4)        dimensioned plan sheet as HTML + SVG              -> core, geometry, render-svg
  model-contract/ (M3)        validator for product 3D files                    -> core
```

- The renderer never touches the disk: file access goes through `app/main` behind the preload API.
  The renderer never names a path either: `app/main` shows the native dialog and remembers the
  current project file (only a file that is a valid project becomes current).
- Enforced by `test/architecture/imports.test.ts` ("architecture: app/"): `app/` holds only
  `main`, `preload` and `renderer`; the renderer imports no Node built-in and no `electron`, and
  nothing from `main` or `preload`; only `main` and `preload` import `electron`; only the preload
  uses `contextBridge` or `ipcRenderer`; `main` never imports the renderer; `src/` never imports `app/`.
- The window: `contextIsolation`, `sandbox`, no `nodeIntegration`; popups, navigation,
  permission requests and every `http(s)`/`ws(s)` request are refused; the renderer has a
  local-only Content Security Policy. `test/e2e/smoke.spec.ts` proves each of these.
- Build: `electron.vite.config.ts` (main and renderer into `out/`); packaging:
  `electron-builder.yml` (unsigned NSIS, fuses). Type checking: `tsconfig.node.json` (main and
  tool configs) and `tsconfig.web.json` (renderer, DOM and JSX), run by `pnpm typecheck`.
- Pascal's scene store (`useScene`, with its undo history) is the only editable copy; the retail
  panel derives findings, options and the quote from it on every change.
- `validateLayout` runs only inside the layout search (its pre-filter); `autoLayout` runs in a
  worker for the diagnostics speed test (`decisions/0006-engine-speed-and-worker.md`).
- The planned `src/` folders above are portable like the rest of `src/`. Each one's import arrow is
  added to section 3 and to `test/architecture/imports.test.ts` in the issue that creates it.
- PDF: the sheet content is portable (`src/export-sheet`); only the final `printToPDF` step lives
  in `app/main`.
- Later (not V1): headless Blender or Python tools can be started by `app/main`; they read the
  same design document and the model contract, nothing else.
