# Handoff: Pascal-First

## 1. Where we are
- Milestones 1 to 3 merged (PRs 1-5), Pascal-First work up to 2026-12-09 merged (PR 6). Owner decision 2026-12-02:
  Pascal-First (`docs/decisions/0009-pascal-first-architecture.md`). Plan: `docs/plans/pascal-first-plan.md`.
  Branch `claude/laughing-ride-nffnxq`, draft PR 7.
- Owner answers 2026-12-09 (NOTES): question 23 option (a); wall units snap on release; retire the legacy editors;
  no MCP loopback port.
- Pascal's window is the app's only editor. The main window is a start screen: New shop, Open a project (saved
  scene or legacy design document), Import a shop scan, Catalog, Diagnostics (layout speed test).

## 2. Status
| Step | Status | Note |
|---|---|---|
| 0 Pascal 1.1.4 -> 1.1.6 | done | `test/pascal/api.test.ts` |
| 1 Gates G1-G9 | done | results table at the end of the plan; question 23 answered (a) |
| 2 Retail extension | done | `src/retail/`; each layout option now carries Pascal's findings (retail checks + Usage Field) |
| 3 MCP proof + agent assessment | done in-process | `app/renderer/pascal/retail-mcp.ts`; no transport from outside the app (loopback not approved) |
| 4 Pascal becomes the app | done | start screen hands every room to Pascal (a scan is reviewed there first: findings, each window added with its sill or left out); editor-2d, view-3d, state, project screen, src/capture and the hand-snap rules removed; wall units snap on release in the drop's undo step (`snap-on-drop.ts`, unit tests; no e2e drag in Pascal's 3D window); `src/geometry` + `src/rules` remain only as the layout search's pre-filter |
| 5 Outputs | done | Pascal's Export section (Settings tab): floor-plan PDF and GLB saved through the native save dialog, offline (`test/e2e/pascal-exports.spec.ts`; `blob-stream` shim); our bill of materials and quote PDF (Arabic and English). Pascal's own PDF uses Latin fonts only: Arabic text goes through our quote PDF |

## 3. Next step
1. Final acceptance on Windows: the packaged installer job of PR 7 green, then the owner tries it on the laptop.
2. MCP from outside the app only if the owner says yes (a loopback port is a new surface).

## 4. Waiting for the owner
- Merging draft PR 7.
- The upstream report of `planFootprintCorners` (public), the links of "AI Layout Studio" and "Aedifex".
- Which real products open from the back; product sizes and prices (NOTES questions 1-5).
- Run Diagnostics > Test 3D speed once on the laptop and send a photo (the 30 fps proof, now on Pascal's viewer).
- The scan review's diagonal check went with the old wall table; walls that do not close (gap over 10 mm) are
  reported by `retail_walls_open` in Pascal's findings.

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
- Layout engine (question 23 a): legacy walking check = search pre-filter; Pascal findings decide every option and edit.
