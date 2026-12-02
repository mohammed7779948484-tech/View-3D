# Handoff: Pascal-First

## 1. Where we are
- Milestones 1 to 3 merged (PRs 1-5 on `main`). Pascal 1.1.4 runs as a preview window (0008 phase 1).
- Owner decision 2026-12-02: Pascal-First (`docs/decisions/0009-pascal-first-architecture.md`).
  Plan: `docs/plans/pascal-first-plan.md`. Branch `claude/laughing-ride-nffnxq`.
- Last commit: the 0009 documentation (see `git log -1`). No code changed yet.

## 2. Status
| Step | Status | Note |
|---|---|---|
| 0 Pascal 1.1.4 -> 1.1.6 | done | `test/pascal/api.test.ts`; CI green on Ubuntu and Windows |
| 1 Gates G1-G9 | done | results and classes in the plan's gate table; tests in `test/pascal/` and `test/spikes/g7-*`, `g8-*` |
| 2 Retail extension | started | `src/retail/` holds product snapshots and fixture nodes (G1) |
| 3 MCP proof + agent assessment | to do | G8 proved the in-process server on the live store |
| 4 Pascal becomes the app, legacy retired | to do | only after the step 2 replacements |
| 5 Outputs | to do | |
| Open problem | NOTES question 22 | intermittent popErrorScope on Ubuntu CI |

## 3. Next step
Step 2.2: retail checks (`registerSceneCheck`) from G2 (exact footprints + polygon-boolean, door
keep-outs with our numbers) and G3 (Usage Field readings on probe zones, entrance widened in the
measuring copy). Gate findings that shape it: `planFootprintCorners` needs -rotation; Pascal's
booleans snap to 0.1 mm; the Usage Field is ~0.1-0.25 s a measure (a validator, not a loop check);
`duplicate_node` ids are random.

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
