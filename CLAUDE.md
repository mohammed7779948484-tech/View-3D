# View-3D

A 3D store-layout planner for New Horizon Fixture (a store-fixture shop). One user: the shop
owner. He plans a customer's shop (any polygon), places real fixtures by hand or automatically,
and exports plans and quotes. V1 is a laptop-only, fully local Electron desktop app (no phone,
PWA, sync or hosting; `docs/decisions/0007`). It is built **Pascal-First**
(`docs/decisions/0009-pascal-first-architecture.md`): Pascal's packages are the foundation and our
code is a retail extension of them. Current plan: `docs/plans/pascal-first-plan.md`.

## Principles (non-negotiable)

1. The measurement is the truth: what is drawn matches reality (tolerance 1 mm).
2. Deterministic calculation, validation and layout: same input, same result. No random numbers,
   no clock. (Future AI suggestions need not be deterministic.)
3. One source of truth: the Pascal scene graph is the only editable geometry; the catalog and the
   project's immutable product snapshots are the only product specifications; everything else is
   derived and disposable.
4. Real products only. Never invent a dimension, product or price; unknown stays `unknown`, is
   flagged and cannot be placed, by a person or an agent.
5. A sales tool before a design tool: fast, convincing, Arabic-friendly (RTL).
6. Simple for a non-engineer.
7. Pascal-First: native Pascal, then configured or extended Pascal, then a free open-source
   library, then our own code for the missing retail part only. No parallel engines. No exception
   for retail logic or the layout engine: our code states product semantics, constraints,
   objectives and priorities; search, packing, candidates, optimization and scoring machinery are
   reused wherever a suitable one exists (0009).

## Commands

```bash
pnpm install
pnpm typecheck
pnpm test               # the Vitest suite; must be green before any push
pnpm test:e2e           # builds the app, then Playwright drives it (Linux: xvfb-run -a pnpm test:e2e); must be green too
pnpm package:win        # the unsigned Windows installer in release/ (the CI job builds and installs it)
pnpm snapshots:update   # rewrite the SVG snapshots after an intended change, then review them
pnpm snapshots:png      # render the snapshots to snapshots-png/ (not committed) to look at them
```

## Hard rules

- Read `docs/TEAM_RULES.md` before acting. Never without the owner's yes: hosting or online
  services, anything that costs money, merging PRs, product data and prices, secrets, anything public.
- A failing test first, in its own commit; then the change. Never weaken, skip or delete a test
  to get green. A claim counts only with output from a tool run.
- Research before each meaningful technical step: focused Context7 queries (one concern each);
  where Context7 is silent, the installed package's exports, `.d.ts`, source and tests. Use only
  APIs publicly exported by the installed version, proven by a spike test (0009).
- Use Context7 while writing code, not only for research: look up each unfamiliar function's exact
  signature, parameters, units, return shape and usage before calling it, and look for related,
  more advanced functions. Never write a call from memory or by guessing.
- Replace a subsystem only after a gate test on hand-worked ground truth; then delete the old code
  (0009, "Evidence-based replacement"). Pascal's residential defaults never replace our retail
  thresholds silently.
- Put code where `docs/ARCHITECTURE.md` says. `test/architecture/imports.test.ts` enforces the
  import directions; change the document and that test together, on purpose.
- Lengths: Pascal scene in metres; catalog and product snapshots keep integer micrometres;
  legacy `src/` code keeps its integer rules until it is retired.
- Free, open-source, offline only: no paid service, cloud dependency or Python sidecar. Pascal is
  pinned at one exact version; upgrades are deliberate (`docs/UPGRADING_PASCAL.md`).
- No new dependency without a reason in the PR and an entry in `docs/STACK.md`.
- No refactors beyond the issue. No speculative structure.
- One subagent only: test-writer (Sonnet 5.5) writes the failing tests; the main agent reviews
  them, then writes the implementation. No other subagents.
- Synthetic products live only in `test/fixtures`, marked `testOnly`.
- CI must be green on Ubuntu and Windows (the owner uses Windows).

## Skills (`.claude/skills/`, sources in `docs/STACK.md`)

- `test-driven-development`: red, green, refactor discipline
- `systematic-debugging`: find the root cause before fixing
- `verification-before-completion`: evidence from a tool run before claiming done
- `ponytail`: the smallest complete change
- `electron-best-practices`: Electron main/preload/renderer, IPC, security
- `vercel-react-best-practices`: React performance patterns
- `frontend-design`: UI design quality
- `shadcn`: shadcn/ui components
- `playwright-best-practices`: Playwright tests, incl. Electron
- `threejs-react-three-fiber`: three.js with React Three Fiber

Project docs win over skills: electron-builder (not Forge); our TDD flow uses the test-writer
subagent; ponytail must never remove validation, tests or the accuracy rules.

## Where things are

- `docs/ARCHITECTURE.md` how the code is organised and where new code goes
- `docs/decisions/` why the key choices were made (short records)
- `docs/STACK.md` every dependency, with alternatives
- `docs/NOTES.md` running log, planning numbers with sources, open questions for the owner
- `docs/plans/pascal-first-plan.md` the current plan (`M2-M4-plan.md` is history)
- `docs/UPGRADING_PASCAL.md` how to move Pascal to a new version
- `snapshots/README.md` the layout gallery
