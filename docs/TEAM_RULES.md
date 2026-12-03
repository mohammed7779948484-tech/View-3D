# Team Rules

Every agent reads this file before acting. Source: the owner's intake answers and plan review
(2026-11-09/10).

## Goal and definition of done

- Product: a 3D store-layout planner for New Horizon Fixture. One user (the shop owner).
- Milestones 1 to 3 are done (engine, app shell, manual and automatic layout). Current work and
  its definition of done: `plans/pascal-first-plan.md` (Pascal-First, `decisions/0009`).

## Never without the owner's explicit yes

1. Hosting or any online service (relay, database, domain, update server). V1 has none: it is a
   laptop-only, fully local Electron app (owner decision 2026-11-11).
2. Anything that costs money. Budget is $0: free and open-source only.
3. Merging pull requests. We open draft PRs; the owner merges.
4. Product data and prices. Website values are `unverified` until the owner confirms them.
5. Secrets, deployments, anything public.

## Working rules

- A claim counts only with evidence from a tool run: passing test, type check, measured number,
  screenshot or diff. "Should work" is not evidence.
- A failing test comes first. No failing test means the requirement is not understood: ask.
- Never weaken, skip or delete a test to get green.
- Never invent product dimensions. Unknown stays `unknown` and is flagged. Synthetic products are
  allowed only in `test/fixtures`, marked `testOnly`, and never appear in the real catalog.
- No new dependency without a reason in the PR and an entry in `STACK.md`.
- No refactors beyond the issue. No over-engineering: one package with internal folders; split
  only when a real need appears.
- Stuck for 20 minutes: write one question, park the issue, move on.
- Tests and implementation go in separate commits, test first. Work ships as draft PRs.
- Pascal-First (`decisions/0009`): look for the native Pascal system first (Context7, then the
  installed package's source), extend it, then a free library, then our own code.
  This includes the layout engine and retail rules: reuse algorithms, define only retail
  semantics, constraints and objectives.
- Reports go to the owner at the end of each milestone and whenever a decision is needed.

- One subagent only: test-writer (Sonnet 5.5) writes the failing tests; the main agent reviews
  them, then writes the implementation. No other subagents. See "Who does the work" below.

## Product principles

1. The measurement is the truth: what is on screen matches reality.
2. Deterministic calculation, validation and layout. Same input gives the same result.
3. One source of truth: the Pascal scene graph for geometry; the catalog and the project's
   immutable product snapshots for product specifications (`decisions/0009`).
4. Real products only.
5. A sales tool before a design tool: fast, convincing, Arabic-friendly (RTL).
6. Simple for a non-engineer.

## Context for later milestones

- Owner's computer: Windows, with two graphics chips: NVIDIA RTX 5070 Ti and Intel built-in. The
  test on the Intel chip is the one that counts, because it stands for weaker computers. Keep 3D
  light.
- V1 is a laptop-only, fully local Electron desktop app (unsigned installer; one-time SmartScreen
  warning accepted). No phone screen, PWA, sync or hosting in V1 (`decisions/0007`).
- Room input: drawn or typed in Pascal, plus import of files from a separate scan app (RoomTrace
  first; one adapter per source into one normalized model, `decisions/0009`).
- Photoreal rendering with headless Blender, and any Python tooling, come after V1.

## Who does the work

The owner's first brief described a crew of subagents (Scout, Breaker, Builders, Prover,
Reviewer). He withdrew that on 2026-11-10 because of token cost. Now: **one subagent only:
test-writer (Sonnet 5.5) writes the failing tests; the main agent reviews them, then writes the
implementation. No other subagents** (`.claude/agents/test-writer.md`). The main agent keeps the
same discipline in a different form:

| Was a role | Is now a step |
|---|---|
| Scout | Research before building (Context7, then the installed source), proven by a spike test, recorded in `STACK.md` |
| Breaker | The failing test, written by the test-writer subagent, reviewed by the main agent, committed on its own before the change |
| Builder | The change, in the folder `ARCHITECTURE.md` names |
| Prover | A fresh clone, clean install, full suite, on Ubuntu and Windows CI |
| Reviewer | An independent review in a separate session, arranged by the owner; its findings are fixed test-first |

Reports to the owner use: ISSUE, TEST, EVIDENCE, NEXT STEP.
