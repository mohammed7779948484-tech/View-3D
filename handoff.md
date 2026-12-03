# Handoff: Pascal-First

## 1. Where we are
- Milestones 1 to 3 merged (PRs 1-5 on `main`). Owner decision 2026-12-02: Pascal-First (`docs/decisions/0009-pascal-first-architecture.md`).
  Plan: `docs/plans/pascal-first-plan.md`. Branch `claude/laughing-ride-nffnxq`, draft PR 6.
- Done on this branch: Pascal 1.1.6, gates G1-G9 (results table at the end of the plan), the retail extension
  (`src/retail/`), the MCP proof (`app/renderer/pascal/retail-mcp.ts`), and the first step 4 increments: the
  project opens and saves in Pascal's window, with our retail panel (findings, products, layout) in Arabic and English.

## 2. Status
| Step | Status | Note |
|---|---|---|
| 0 Pascal 1.1.4 -> 1.1.6 | done | `test/pascal/api.test.ts`; CI green on Ubuntu and Windows |
| 1 Gates G1-G9 | done | results table at the end of the plan; G9 also covers the MiniZinc spike (not adopted) |
| 2 Retail extension | done (logic) | `src/retail/`: snapshots, fixture nodes, geometric + walking findings, operations, layout on the scene (stale refused), legacy import, scan import; parity: 23 legacy violation cases and 6 scenarios agree |
| 3 MCP proof + agent assessment | done in-process | `app/renderer/pascal/retail-mcp.ts` + its test; assessment in NOTES. Not done: a transport from outside the app (stdio/loopback via main) |
| 4 Pascal becomes the app | in progress | done: project opens/saves in Pascal's window; retail panel (findings, Place, layout, entrance marking, option score and leftovers, quote) in Arabic and English; warnings while dragging (`placementNotice`). Not done: wall-unit snapping while dragging (Pascal has no public floor-snap hook; only warnings), retiring editor-2d / view-3d / state and the main window's project screen |
| 5 Outputs | partly | bill of materials and quote (panel + PDF via printToPDF, Arabic and English). Pascal's own editor offers its floorplan/image exports; not yet checked offline in our window |
| Open | NOTES question 23 | the layout search's walking check: Usage Field is 0.1-0.25 s a measure, the search makes 153-683 per layout (G4 row) |

## 3. Next step
1. Owner's answer to question 23 decides how `src/layout` loses its legacy geometry (recommended: keep the
   legacy walking check as the search's pre-filter, Usage Field authoritative); until then `src/geometry`
   and `walkingViolations` stay.
2. Retire the legacy UI (editor-2d, view-3d, state, the project screen): the main window keeps the start
   screen (type walls, draw, import scan, open file, catalog, diagnostics) and hands every room to Pascal.
   Their e2e specs go with them only where a Pascal-window test covers the same behaviour.
3. Check Pascal's own floorplan/PDF/image exports offline in our window (no remote request).
4. MCP from outside the app, if the owner wants it (a loopback port is a new surface: ask first).

## 4. Waiting for the owner
- Question 23 (layout engine split), the upstream report of `planFootprintCorners` (public), the links of
  "AI Layout Studio" and "Aedifex".
- Run Diagnostics > Test 3D speed on the laptop once, send a photo (30 fps proof).
- Which real products open from the back; product sizes and prices (NOTES questions 1-5).
- Merging the draft PR of this branch.

## 5. How to resume
```bash
pnpm install
node node_modules/electron/install.js   # this container skips Electron's download script; run once
pnpm typecheck && pnpm test
xvfb-run -a pnpm test:e2e
```
Traps: Electron needs `--no-sandbox` as root (the e2e launcher adds it). Pascal needs WebGPU; tests
use `--enable-unsafe-webgpu --use-webgpu-adapter=swiftshader`. Usage Field checks are off until
`setSdfChecks(true)`. Context7 has no pages for usage-field, layout-clearance or distribution: read
the installed package's `exports` and `.d.ts`.

## 6. Decisions made
- 0009 Pascal-First, with its ten decisions; supersedes 0004, part of 0001, 0008 phases 3-5.
- Pascal residential defaults (0.90 m passage, 8 cm gap) never replace `src/rules/config.ts`.
- Not added without a failed gate: Recast Navigation, Flatten JS, OR-Tools.
