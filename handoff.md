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
| 1 Gates G1-G9 | done | results and classes in the plan's gate table; tests in `test/pascal/` and `test/spikes/g7-*`, `g8-*` |
| 2 Retail extension | done (logic) | `src/retail/`: snapshots, fixture nodes, geometric + walking findings, operations, layout on the scene (stale refused), legacy import, scan import; parity: 23 legacy violation cases and 6 scenarios agree. UI and worker wiring are step 4 |
| 3 MCP proof + agent assessment | done in-process | `app/renderer/pascal/retail-mcp.ts` + `test/app/renderer/pascal/retail-mcp.test.ts`; assessment in NOTES. Electron transport (stdio/loopback) is step 4 |
| 4 Pascal becomes the app, legacy retired | to do | only after the step 2 replacements |
| 5 Outputs | to do | |
| Open problem | NOTES question 22 | intermittent popErrorScope on Ubuntu CI |

## 3. Next step
Step 4: the Pascal window opens and saves real projects (legacy files through `importLegacyDocument`),
our panels (catalog, findings, layout options, scan review) as Pascal host panels in Arabic and English,
the MCP server reachable on loopback from Electron's main; then retire the legacy editors and engines
the gates marked "replace" (G2, G3, G6, G7), updating ARCHITECTURE.md and test/architecture each time.
Known limits: the layout search still runs on src/layout + src/rules (G9 kept the retail objectives; its
validity machinery is to move onto src/retail checks); the Usage Field reads ~5 mm low under 0.6 m.

## 4. Waiting for the owner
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
