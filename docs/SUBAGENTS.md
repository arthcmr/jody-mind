# Jody mind: Subagents

How the work was split between a lead and cheaper workers, and how to do it again. Written 2026-12-18 (PT). There is no build log in this package, so the file ownership below is reconstructed from the folder layout and the shared worker rules, and is marked where it is a guess.

## 1. The idea

The lead (the most capable model) keeps the parts where a wrong choice spreads: architecture, shared primitives and the board layer. Cheaper, faster workers take read only inventory work and high volume pattern work, where the pattern is already set and a test says whether it is right. Every worker is told the same rules in one shared file, and every change passes the same gates.

## 2. What the lead keeps

- Architecture and the pipeline: `src/mind.ts`.
- The contract with hosts: `src/ports.ts` and `src/types/`.
- The board layer: `src/moves/` (validators, compile, ops, placement, autonomy, grounding, journal, caps).
- The judge's core: `src/judge/rung.ts` and the prompts, because they set how loud Jody is.
- The frozen modules in `docs/BUILD_CONTRACTS.md`.
- The final review: reading every worker's diff against the spec, and deciding on every skipped record and every disagreement between the code and the spec.

## 3. What workers take

| Workstream | Typical files | Notes |
| :-- | :-- | :-- |
| Inventory (read only) | The inventories in `Intelligence3/docs/inventory/` | No code. Reports with file paths. |
| Detectors | `src/detectors/*.ts`, `tests/detectors.test.ts`, `tests/board-detector.test.ts` | One detector per task, following `docs/BUILD_CONTRACTS.md` section 11. |
| Learning and ledgers | `src/learn/*.ts`, `src/ledgers/ledgers.ts`, `tests/learn.test.ts`, `tests/ledgers.test.ts` | Pure functions with clear thresholds. |
| Fixtures and the simulated day | `src/sim/lumen.ts`, `tests/helpers.ts` | Invented data only. |
| Tests | `tests/*.test.ts` | One file per area. |
| Scenario records | `src/scenarios/records/*.ts` | One group per worker (MV, JD, AK, CS, GR, IN, FW, WG). |
| Widget catalog | `src/catalog/*.ts`, `src/types/catalog.ts`, `src/sim/catalog.ts`, `src/learn/widgets.ts`, `tests/catalog.test.ts`, `tests/learn-widgets.test.ts` | Pure data and code, no model. Follow `docs/BUILD_CONTRACTS.md` section 14. The wiring into `src/mind.ts` and the validators stay with the lead. |
| OpenRouter client and server functions | `src/openrouter/`, `src/server/` | The only folders allowed to use `fetch`. (Unverified which worker wrote them.) |
| Docs | `CLAUDE.md`, `AGENTS.md`, `README.md`, `FEATURE_MAP.md`, `docs/*.md` | Every claim checked against the code. |
| Dashboard | `dashboard/`, `docs/DESIGN_SYSTEM.md`, `docs/fmap/dashboard.md` | Separate from the core. |

## 4. File ownership

A worker creates and edits only the files its task lists. It never edits another file under `src/`, and it never edits another worker's files. Two workers must not own the same file. If a task needs a change in the lead's files, the worker stops and reports file, line, what the spec says and what the code does.

Shared rules every worker reads first, in one file (`COMMON.md`, kept outside the repo, so not citable here): read the specs, never touch jody-app, jody-kit, alvo-kit or Intelligence3, no state changing git commands, no new dependencies, purity, strict TypeScript, invented fixtures, plain text rules.

## 5. The rule about expectations

**A worker never bends an expectation to match the code.** An expectation comes from the spec or the written scenario bank. If the code does something else, the worker:

1. Leaves the test or record in place and marks it skipped with a typed reason: `CORE: <what the bank says>; code: <what the code does>` or `NOT BUILT: <what is missing>`.
2. Lists it in the final report with file, line, spec and code behavior.
3. Does not fix the core code.

`tests/scenarios.test.ts` enforces the format: every skip must start with `CORE: ` or `NOT BUILT: `. A skipped record is a to do, not a pass. The lead then decides whether the code or the spec is wrong.

Reasons go stale. The lead re-checks them when the code changes (three may be stale today; see `docs/DECISIONS.md` section 3).

## 6. The gates

Every worker, before reporting, runs and passes:

1. `npx tsc -p tsconfig.json --noEmit`. Errors in a file that belongs to someone else are ignored and named in the report.
2. `node scripts/check-pure.mjs`.
3. `npx vitest run <their test files>`.

The lead, before merging, runs `npm run test:all` (typecheck, purity, tests, build, dashboard build, e2e) and checks:

- `FEATURE_MAP.md` matches the code.
- Scenario failures are 0 and the skip count did not go up without a reason.
- No new runtime dependency (`package.json`), or a `docs/DECISIONS.md` row exists.
- No real name, email or data in any fixture.
- No em or en dash, exclamation mark or emoji in text a person would read.

## 7. The worker report

Under 300 words: files written, what is covered, every core bug or spec disagreement found, and anything the worker is unsure about. Mark each unsure claim "(unverified)". The lead reads the report, not the transcript.

## 8. Cost notes

Workers are cheaper because their tasks are narrow, have a clear test, and need little context. Do not hand a worker a task that needs a design decision: that stays with the lead. Do not run a worker on a file the lead is editing. Run workers in parallel only when their files do not overlap.
