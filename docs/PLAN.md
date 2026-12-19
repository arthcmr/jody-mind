# Jody mind: Plan

Written 2026-12-18 (PT), from the code as it is. Phase I and the acceptance numbers were added 2026-12-19 (PT), and those numbers were run that day.

## 1. Goal

Build the part of Jody that decides: what is happening, whether the person already knows, whether it can wait, and what single change on the board is worth making. Build it as a package that works alone, with a simulated host, before it is plugged into the real app. When it is plugged in, nothing in jody-app or jody-kit needs to be rewritten to make room for it, beyond the gaps listed in `docs/INTEGRATION.md` section 10.

The specs it implements live in `Intelligence3/docs`: `EXPRESSION_LAYER_SPEC.md` (moves), `COMMON_SENSE_SPEC.md` (when not to speak), `SCENARIOS.md` (the first 90 records) and `FIRST_WEEK_PLAN.md`. Phase I has its own spec here, `docs/PHASE_I_BOARD_FLUENCY.md`, with 14 more records (group WG).

## 2. Principles

1. Output is a move on the board, not chat text. Words are an optional short slot inside a move.
2. Their things are theirs. Jody adds, proposes and prepares. It does not edit what the person made unless told to.
3. Most of common sense is code: the moment, what they already know, whether it can wait, whether a number has a source.
4. The model supplies words and choices. Code supplies the rung, the delivery time, reversibility and autonomy.
5. Silence counts. "Nothing" is the common right answer.
6. Everything Jody does is reversible, says where it came from, and is recorded.
7. The mind works with no model. It is worse, not broken.
8. Content stays on the person's device. The server never sees it.

## 3. Scope

In scope:

- The pipeline, validators, compile step, journal and undo (`src/mind.ts`, `src/moves/`).
- The judge, the rung rule, the model-free judge and the prompts (`src/judge/`).
- Detectors, the board watcher, learning and ledgers.
- The OpenRouter client with lanes, and the server functions for keys and fleet counts.
- A simulated host, a simulated workday and the 104 scenario records.
- The widget catalog: the library as data, digests, the shortlist, the `widget` move (Phase I).
- A dashboard for watching all of that (written separately; see `docs/fmap/dashboard.md`).

Out of scope:

- Touching jody-app or jody-kit. They are read only here.
- Real Google or Slack adapters. The ports are defined; the adapters belong to the host.
- A deployed server. `src/server/` holds functions, not a service.
- Gmail drafting or sending. The mind emits an `action` event; the host runs it.

## 4. Phases

The right column maps to the phases of `Intelligence3/docs/IMPLEMENTATION_PLAN.md` (section 2 of that file).

| Phase here | Maps to | Built here | Waits for integration | Done when |
| :-- | :-- | :-- | :-- | :-- |
| A. Core types, ports, ops | Phase 0 and 1 (base) | Yes | No | The types mirror the kit's `Item`, `Op` and `Txn`; `applyOps` and `invertOps` round trip; `npm run check:pure` passes. |
| B. Eyes and expiry | Phase 1 | Yes: `buildSituation`, `createDerivedStore`, `forget(source)` | The host's store must follow the same 30 day contract and call `forget` on disconnect | A situation is built from calendar, attention and board with no model; every row has a TTL of at most 30 days. |
| C. Moves | Phase 2 | Yes: 13 kinds (14 with Phase I's `widget`), `compile`, journal, `undo`, validators M1 to M13 (M14 to M16 with Phase I) | Kit items K1 to K10 (`docs/INTEGRATION.md` section 10, item 8) | Every kind compiles to one agent transaction with an inverse; `undo` restores the board. |
| D. Judgment | Phase 3 | Yes: noise gate, cases, already knows, judge, rung rule, grounding | A real model key and `verifyLanes()` | The scenario groups MV, JD, AK, CS and GR pass except the skipped ones listed in `FEATURE_MAP.md` section 5. |
| E. Finished work | Phase 4 | Partly: `prepare` makes a task and a result card; `act()` emits an action event | The host must run the drafts, holds and sends with its own tools; the app has no Gmail send or draft tool yet | A chip tap leads to a real draft in the real thread. Not testable here. |
| F. First five minutes and first week | Phase 5 | Partly: `orgSketch`, `mapGaps`, `unlockQueue` | Real calendar history; most FW records are skipped | The ten FW records pass. Today 0 of 10 (all skipped). |
| G. Learning and feel | Phase 6 | Partly: `applyLearning`, `proposeShifts`, `sureReliability`, `explanationLevel`, `styleFrom` exist and are tested; two-dismissals rule runs inside `createMind` | The host must call `applyLearning` weekly and feed `styleFrom` | Rung table rows move for a real person after a month. Not testable here. |
| H. The second person | Phase 7 | Fleet counts only (`aggregateOutcomes`) | A deployed server and a second user | Out of scope. |
| I. Board fluency and the widget catalog | (none; from the jody-app integration) | Yes, built 2026-12-19 (PT): `CatalogPort`, digests, `shortlistWidgets`, the `widget` move, M14 to M16, the four widget signals, scenario group WG, a dashboard view | The app side is in jody-app behind `mind.widgets`; what is open is in `docs/INTEGRATION.md` section 10 (H1 to H8) | WG-1 to WG-14 pass, IN-11 runs, and the dashboard has a catalog view. What was built, step by step, is in the last section of `docs/PHASE_I_BOARD_FLUENCY.md`. |

## 5. Acceptance targets

Run on 2026-12-19 (PT), after Phase I:

- `npx vitest run`: 26 test files, 1842 tests, all passing.
- `npx vitest run tests/scenarios.test.ts`: 9 tests passed. The suite itself prints: 104 records, 79 passed, 0 failed, 25 skipped. Holdout records: 16 of 21 passed (the other 5 are among the skipped).
- By group (passed of total, skipped): MV 20 of 20 (0), JD 11 of 16 (5), AK 8 of 9 (1), CS 13 of 16 (3), GR 5 of 6 (1), IN 8 of 13 (5), FW 0 of 10 (10), WG 14 of 14 (0).
- `node scripts/check-pure.mjs`: passed, 69 files. `npx tsc -p tsconfig.json --noEmit`: no errors. `npm run test:all` last ran in full on 2026-12-18 (PT) and passed, including the dashboard build and the browser check; on 2026-12-19 only the typecheck, the purity check and the tests were re-run.

Targets to hold from now on:

1. Tests green, scenarios 0 failed.
2. The skipped count only goes down. A new skip needs a `CORE:` or `NOT BUILT:` reason.
3. Zero model calls for noise, for code findings, and for signals the person already knows about.
4. Every shown number, time, day, month and name is found in its evidence.
5. `FEATURE_MAP.md` matches the code.

## 6. Risks

| Risk | Why it matters | What reduces it |
| :-- | :-- | :-- |
| Model ids are unverified | The lanes use ids from the plan, not from OpenRouter's live list | Run `verifyLanes()` at setup and in CI (`docs/DECISIONS.md` MD-06) |
| The kit has no `Item.jody` | Meta must live under `data.jody` until it does | `metaIn: 'data'` (`MD-02`); the owner decides when the kit changes |
| The host's calendar data is thin | The app's normalizer drops fields the mind needs (`docs/INTEGRATION.md` section 10) | Fix in the host; until then detectors see fewer facts |
| No board operation log in the app | Board signals must be derived by diffing | A store subscription and a diff, with debounce (`INTEGRATION.md` sections 10 and 11) |
| Scripted model flatters the results | The simulated day uses scripted answers, so it proves the gates, not the model | The dashboard labels it; real traces are needed before tuning |
| Some scenario skip reasons are out of date | `CS-03`, `IN-09` and `JD-09` describe behavior the code now has in part | Re-check each against the code, then unskip or reword |
| Grounding is a string check | An invented name that opens a sentence and is not followed by a verb can pass (`MD-09`) | Keep the names list rich; add a test per miss |
| Google verification and the 30 day rule | Enforcement is dated by the host's plan, not here | The 30 day cap is enforced in the reference store; hosts must match it |
