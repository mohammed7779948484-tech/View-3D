# Documentation

| Read this | For |
|---|---|
| [`../CLAUDE.md`](../CLAUDE.md) | The short brief every session starts from: principles, commands, hard rules |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | How the code is organised, what may import what, where new code goes |
| [`TEAM_RULES.md`](TEAM_RULES.md) | The owner's rules: what needs his yes, how work is proven |
| [`STACK.md`](STACK.md) | Every dependency with version, licence, evidence and the alternatives |
| [`NOTES.md`](NOTES.md) | Running log, planning numbers with their sources, open questions for the owner |
| [`decisions/`](decisions/) | Short decision records |
| [`plans/pascal-first-plan.md`](plans/pascal-first-plan.md) | The current plan (Pascal-First, 2026-12-02) |
| [`plans/M2-M4-plan.md`](plans/M2-M4-plan.md) | Milestones 2 and 3 (done); history |
| [`UPGRADING_PASCAL.md`](UPGRADING_PASCAL.md) | How to move Pascal to a new version |
| [`../snapshots/README.md`](../snapshots/README.md) | The layout gallery, before and after |

## Decision records

| # | Decision |
|---|---|
| [0001](decisions/0001-units-and-precision.md) | Lengths are integer micrometres; exact integer geometry |
| [0002](decisions/0002-local-web-app-pwa.md) | A local-first web app installed as a PWA (superseded by 0007) |
| [0003](decisions/0003-rule-based-layout-engine.md) | A deterministic rule-based layout engine with a small exhaustive search |
| [0004](decisions/0004-build-vs-buy.md) | What we build and what we take from libraries (superseded by 0009) |
| [0005](decisions/0005-snapshots.md) | SVG snapshots are committed and compared; PNGs are generated |
| [0006](decisions/0006-engine-speed-and-worker.md) | Engine speed target, and running it off the UI thread |
| [0007](decisions/0007-local-electron-desktop-app.md) | V1 is a laptop-only, fully local Electron desktop app |
| [0008](decisions/0008-pascal-editor-foundation.md) | Pascal Editor packages as the editing layer (phases 3-5 revised by 0009) |
| [0009](decisions/0009-pascal-first-architecture.md) | Pascal-First: Pascal is the foundation, our code a retail extension |
