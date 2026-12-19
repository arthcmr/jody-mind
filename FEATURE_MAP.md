# Jody mind: Feature map

Living documentation for humans and AI agents. When you add, change, or remove a feature, update this file in the same change; a stale map is a bug.

Last checked against the code: 2026-12-18 (PT).

## 1. Product overview

**What it is.** The judgment and expression layer of Jody. One pipeline turns anything that happens into at most one validated, reversible move on a board. See `docs/ARCHITECTURE.md`.

**Stack.** TypeScript 5.9.3 (strict), ESM, vitest for tests, vite for the dashboard, playwright for e2e (`scripts/e2e.mjs`). No runtime dependencies. All four are dev dependencies in `package.json`.

**Entry points.**

| Path | What it is |
| :-- | :-- |
| `src/index.ts` | The public barrel: `createMind` and everything the host needs |
| `src/mind.ts` | `createMind`, the pipeline |
| `src/ports.ts` | The ports a host supplies |
| `dashboard/` | A vite app for watching the mind, see `docs/fmap/dashboard.md`. Entry `dashboard/index.html`, config `dashboard/vite.config.ts` (port 5183). Docs: `docs/fmap/dashboard.md` |

**Package exports** (`package.json`, resolved from `dist/`):

| Subpath | Source | Holds |
| :-- | :-- | :-- |
| `jody-mind` | `src/index.ts` | The mind, types, ports, gates, validators, compile, detectors, learning |
| `jody-mind/sim` | `src/sim/index.ts` | `createSimHost`, `createScriptedModel`, `createLumenDay`, `runDay`, `checkStep` |
| `jody-mind/scenarios` | `src/scenarios/index.ts` | `SCENARIOS`, `runScenarios`, `runOne`, `summarize` |
| `jody-mind/openrouter` | `src/openrouter/index.ts` | `createOpenRouter`, lanes, `verifyLanes`, `keyStatus` |
| `jody-mind/server` | `src/server/index.ts` | `mintStarterKey`, `revokeKey`, `reportOutcomes`, `sanitizeReport`, `aggregateOutcomes` |

**Scripts** (`package.json`): `dev`, `build`, `build:dashboard`, `typecheck`, `test`, `test:watch`, `scenarios`, `check:pure`, `e2e`, `test:all`. `e2e` points at `scripts/e2e.mjs`.

## 2. Areas

Each area is one folder under `src/`. "Writes" lists the store kinds it puts into the `DerivedStore`, with their time to live (TTL). The store caps every TTL at 30 days.

### 2.1 types (`src/types/`)

Files: `board.ts`, `world.ts`, `move.ts`, `judge.ts`. All re-exported from `src/index.ts`.

- `board.ts`: `Rect`, `ParentRef`, `SourceRef`, `JodyMeta`, `Item`, `Op`, `Txn`, `ZoneName`, `BoardSnapshot` (a structural mirror of the kit), `isJodys(item)` (made by Jody), `textOf(item)` (the words a person reads on an item).
- `world.ts`: `Person`, `Role`, `CalEvent`, `Attendee`, `MailMessage`, `ChatMessage`, `BoardSignal`, `BoardSignalKind`, `Signal` (six kinds: mail, calendar, chat, board, ask, insight), `Insight`, `ThreadState`, `ThreadSummary`.
- `move.ts`: `MoveKind` (13 kinds), `JUDGE_MOVE_KINDS` (the 12 the judge may pick), `Anchor`, `Words`, `Payloads`, `Move`, `MoveDraft`, `Correction`, `Presence`, `Compiled`, `JournalEntry`, `Rung`, `Reversibility`, `Autonomy`.
- `judge.ts`: `Verdict`, `Ruling`, `Situation`, `SituationInput`, `Budgets`, `WakeUpRule`, `Attention`, `StyleProfile`, `Stakes`, `NeedsThem`, `Sure`, `Action`, `CanWait`.

Writes: nothing. Tests: type use is covered by every test file; runtime helpers by `tests/compile.test.ts`. Gaps: `JodyMeta` (the kit's K1) is not in the kit yet, so `metaIn: 'data'` is the working mode.

### 2.2 ports (`src/ports.ts`)

Interfaces only: `Clock`, `CalendarPort`, `MailPort`, `BoardPort`, `AttentionPort`, `PeoplePort`, `DerivedStore`, `ModelPort`, `Ports`, plus `Lane`, `ModelRequest`, `ModelReply`.

Tests: exercised through `createSimHost` in `tests/mind.test.ts` and `tests/smoke.test.ts`. Gaps: no Drive port, no chat port (chat signals are pushed in by the host), no tool port (the mind never runs tools; it emits `action` events).

### 2.3 situation (`src/situation/build.ts`)

Builds the present moment by code, before any model runs.

- `buildSituation(input)`: day kind, part of day, meeting or focus block, breakpoint, board counts, budgets, `next_reachable`, `next_brief_at`.
- `describeSituation(s)`: a few stable lines for the prompt.
- `boardReading(board)`, `attending(e)`, `isMeeting(e)`, `isExternal(e, selfEmail)`.

Writes: nothing. Tests: `tests/situation.test.ts`. Gaps: week kind is found by title words only ("board meeting", "offsite", "launch").

### 2.4 priors (`src/priors/`)

- `priors.ts`: `PRIORS` (office sense as data, 39 entries; each says whether code or the judge enforces it), `priorsFor(text, max)` (the judge-enforced ones whose trigger matches, five at most).
- `noise.ts`: `signalNoise`, `mailNoise`, `askedDirectly`. Ends a signal before any model: own messages, automatic replies, calendar notices, newsletters, no-reply senders, receipts, personal and all-day calendar entries, working location entries, channel chat that does not mention the person.

Writes: nothing. Tests: `tests/noise.test.ts`. Gaps: `PRIORS` names `detectors/slots.ts` for the working-hours rule. That file does not exist (see scenario CS-01 in section 5).

### 2.5 cases (`src/cases/cases.ts`)

One matter, one voice. `createCases(store)` returns `attach`, `get`, `byKey`, `save`, `recordSaid`, `close`, `open`. `keysOf(signal)` makes the stable keys (`thread:`, `event:`, `chat:`, `insight:`, `item:`, `ask:`). A signal joins a case by key, or by a similar title with a shared person within 14 days.

Writes: `case` (30 days, source `google`). Tests: `tests/cases.test.ts`. Gaps: a chat message and a mail thread never share a key (scenario JD-03).

### 2.6 knows (`src/knows/alreadyKnows.ts`)

`alreadyKnows(input)` returns whether the person already knows, why (`KnowsReason`: they_replied, they_read_it, they_made_it, they_responded, in_front_of_them, already_said, someone_answered, owner_has_it) and what to do instead (`close`, `none`, `quiet`, `refresh`). Code only.

Writes: nothing. Tests: `tests/knows.test.ts`. Gaps: scenario AK-02 (a read thread that was asked directly).

### 2.7 judge (`src/judge/`)

- `rung.ts`: `rule(input)` (the rung from a verdict, in three steps), `canItWait`, `matchWakeUp`, `DEFAULT_TABLE`, `DEFAULT_BUDGETS`, `RungTable`.
- `heuristic.ts`: `heuristicVerdict` (the model-free judge), `deadlineIn` (deadline words code can resolve).
- `prompt.ts`: `judgeRequest`, `writerRequest`, `parseVerdict`, `parseDraft`, `JUDGE_SYSTEM`, `WRITER_SYSTEM`, `JUDGE_SCHEMA`, `WRITER_SCHEMA`, `parseAnchor`.
- `evidence.ts`: `evidenceOf`, `senderOf`, `senderName`, `titleOf`, `textOf` (what a signal says, for the judge, the writer and the grounding check).

Writes: nothing. Tests: `tests/rung.test.ts`, `tests/heuristic.test.ts`, `tests/prompt.test.ts`. Gaps: `session_id` defaults to the constant `jody` unless the host passes `MindConfig.session_id` (an opaque id, never an email).

### 2.8 moves (`src/moves/`)

- `caps.ts`: `CAPS`, `formCap`, `ownWords`, `wordsCapFor`.
- `validate.ts`: `validate(move, ctx)` (validators M1 to M13), `shownText`. `validate.types.ts` re-exports types.
- `grounding.ts`: `checkGrounding(text, ctx)`, `extract`.
- `autonomy.ts`: `reversibilityOf`, `resolveAutonomy`, `earned`.
- `compile.ts`: `compile`, `anchorItem`, `resolveProposal`, `metaOf`.
- `ops.ts`: `applyOps`, `invertOps`, `agentTxn`, `sameBoard`.
- `placement.ts`: `SIZE`, `freeSpot`, `beside`, `zoneRect`, `userSectionAt`, `inView`.
- `journal.ts`: `createJournal(store)`: `record`, `undo`, `list`, `get`, `since`.

Writes: `journal` (30 days; source `google` when any source is calendar, mail, sent mail or drive, else `jody`). Tests: `tests/validate.test.ts`, `tests/grounding.test.ts`, `tests/autonomy.test.ts`, `tests/compile.test.ts`, `tests/ops.test.ts`. Gaps: `userSectionAt` is exported but no code in `src/` calls it (unverified: reserved for placement rule "not inside a section they made").

### 2.9 detectors (`src/detectors/`)

Code that finds things without a model. Each is a `Detector` (`id`, `about`, `run(ctx)` returning `Insight[]`).

- `calendar.ts`: `collisions`, `needsResponse`, `unpreparedMeeting`, `heavyDay`, plus helpers `tidyLine`, `shortTitle`, `whenLabel`.
- `mail.ts`: `waitingOnYou` (two or more working days), `waitingOnThem` (three or more), `workingDaysSince`. Sees subject, people and times, never message text.
- `firstweek.ts`: `orgSketch`, `mapGaps`, `unlockQueue`, `unlockQueueDetector` (never pushes).
- `board.ts`: `watchItem` (the board watcher), `namedIn`, `whenIn`.
- `index.ts`: `DEFAULT_DETECTORS` (nine), re-exports. `types.ts`: `Detector`, `DetectorContext`.

Writes: nothing (findings become signals). Tests: `tests/detectors.test.ts`, `tests/board-detector.test.ts`. Gaps: detectors never see board items (scenarios CS-08, FW-03); none reads sent mail (FW-04).

### 2.10 learn (`src/learn/`)

- `shifts.ts`: `proposeShifts`, `applyLearning(store, ledgers, now)`, `currentShifts`, constants (`MIN_OUTCOMES` 8, `QUIETER_AT` 0.6, `SOONER_AT` 0.85, `LOCKOUT_MS` 7 days, `WINDOW_MS` 30 days), `WELCOME`, `UNWELCOME`.
- `reliability.ts`: `sureReliability`, `calibrationWarning`, `ENOUGH`.
- `decay.ts`: `explanationLevel`, `countByKind`.
- `style.ts`: `styleFrom`, `STEP`, `MAX_MOVE`.
- `index.ts`: `earnedKinds` and re-exports.

Writes: `rung_shift` (30 days), `learn_run` (30 days). Tests: `tests/learn.test.ts`. Gaps: `createMind` calls `applyLearning` from `tick()` at most once a day (it limits itself to one run a week); `styleFrom` and `explanationLevel` are not wired yet (about once a week). Nothing calls `styleFrom` or `explanationLevel` inside the mind.

### 2.11 ledgers (`src/ledgers/ledgers.ts`)

`createLedgers(store, tz)`: `counters`, `bump`, `nudged`, `wasAsked`, `recordAsked`, `outputs`, `recordOutput`, `reactedTo`, `recordReaction`, `outcome`, `outcomes`, `days`. Types: `Counters`, `Outcome`, `OutcomeKind`.

Writes: `counters` (30 days, one row per local day), `asked` (7 days), `output` (2 days), `reaction` (30 days), `outcome` (30 days). Tests: `tests/ledgers.test.ts`. Gaps: `ignored` is a valid `OutcomeKind` but nothing in the mind records it.

### 2.12 store (`src/store/derived.ts`)

`createDerivedStore(clock)`: the in-memory reference `DerivedStore`, plus `size()` and `dump()`. `MAX_TTL_MS` (30 days) is enforced here. `confirmed` rows never expire and survive `forget`. `sweep(now)` removes expired rows.

Writes: it is the store. Tests: covered in `tests/mind.test.ts` and `tests/cases.test.ts` (no dedicated file; unverified). Gaps: hosts need their own persistent version with the same contract.

### 2.13 openrouter (`src/openrouter/`)

- `client.ts`: `createOpenRouter(config)` (a `ModelPort` plus `lanes`), `buildBody`, `verifyLanes`, `keyStatus`, `OpenRouterError`, `OPENROUTER_URL`.
- `lanes.ts`: `DEFAULT_LANES` (nine), `DEFAULT_PROVIDER` (zero data retention, no data collection), `mergeLanes`.

Writes: nothing. Tests: `tests/openrouter.test.ts`. Gaps: model ids are not yet checked against OpenRouter's live list; run `verifyLanes()` at setup. The `enrich` lane sets `zdr: false`. No lane is wired to the pipeline except `judge`, `judge_escalated` and `writer`; the others are defined only.

### 2.14 server (`src/server/`)

- `keys.ts`: `mintStarterKey`, `revokeKey`, `KeyError`.
- `fleet.ts`: `reportOutcomes` (client side), `sanitizeReport`, `aggregateOutcomes`.

Writes: nothing. Tests: `tests/server.test.ts`. Gaps: no HTTP handler, no deployment. These are functions a route would call.

### 2.15 sim (`src/sim/`)

- `host.ts`: `createSimHost`, `createScriptedModel`, `SIM_ZONES`, `SIM_VIEW`. An in-memory host: the real mind runs against it.
- `lumen.ts`: `createLumenDay`, `runDay`, `checkStep`. One simulated workday at an invented company. The model is scripted and the dashboard says so.
- `types.ts`: `DayStep`, `SimDay`, `ScenarioResult`.

Writes: uses `createDerivedStore`. Tests: `tests/lumen.test.ts`, `tests/smoke.test.ts`. Gaps: none known.

### 2.16 scenarios (`src/scenarios/`)

`index.ts`: `SCENARIOS` (90 records), `runScenarios`, `runOne`, `summarize`. `types.ts`: `Scenario`, `checks()` and the fixture builders. `run.ts`: the runner. `records/`: `mv.ts` (20), `jd.ts` (16), `ak.ts` (9), `cs.ts` (16), `gr.ts` (6), `in.ts` (13), `fw.ts` (10). A record with a `skip` string starting `CORE:` or `NOT BUILT:` is shown but not checked.

Writes: nothing. Tests: `tests/scenarios.test.ts`. Gaps: 26 skipped, listed in section 5.

### 2.17 mind (`src/mind.ts`)

`createMind(ports, config)` returns a `Mind`: `ingest`, `tick`, `scan`, `ask`, `undo`, `resolve`, `act`, `situation`, `decisions`, `held`, `summary`, `forget`, `on`, and the `journal`, `cases` and `ledgers`. Types: `MindConfig`, `Mind`, `Decision`, `DecisionOutcome`, `HeldMove`, `MindEvent`, `DaySummary`. Also exports `moveWords`.

Writes: `held` (7 days, source `google` when any source is mail, calendar or drive, else `jody`), `verdict` (30 days), `rung_shift` (30 days, written when two dismissals in a row or one "marked wrong"). Tests: `tests/mind.test.ts`, `tests/lumen.test.ts`, `tests/scenarios.test.ts`. Gaps: `config.detectors` defaults to none, so `scan()` does nothing unless the host passes `DEFAULT_DETECTORS`. The decision log keeps the last 1000 decisions in memory only.

### 2.18 Dashboard

Dashboard: see `docs/fmap/dashboard.md`.

### 2.19 util (`src/util/`)

`text.ts`: `words`, `wordCount`, `truncateWords`, `sentences`, `skeleton`, `newId`, `resetIds`, `norm`, `overlap`. `time.ts`: `MIN`, `HOUR`, `DAY`, `local`, `hm`, `nextLocalTime`, `clock12`, `dayLabel`, `overlaps`. Tests: covered through `tests/situation.test.ts` and others (no dedicated file).

## 3. Conventions and invariants

**Pipeline order in `createMind`** (`pipeline` in `src/mind.ts`): situation, noise, case, already knows, judge, rung, write, validate, hold or compile, apply, journal, ledgers. Board gestures go to `gesture`; typed asks go to `answer`. Details: `docs/ARCHITECTURE.md` section 3.

**One live item per case.** Validator M3 turns a second `place` into a `note` on the case item, and a second `prepare` into a `refresh`.

**Code owns rung, reversibility and autonomy.** The model supplies `stakes`, `needs_them`, `sure`, `action` and an intent. `rule()` makes the rung. `reversibilityOf(tool)` and `resolveAutonomy` set the rest. `deliver_at` comes from `rule()`.

**Caps** (`CAPS` in `src/moves/caps.ts`):

| Cap | Words |
| :-- | :-- |
| word | 1 |
| note | 12 |
| line | 25 |
| question | 15 |
| option | 3 |
| prose | 40 |
| list items | 3 to 5, each 12 |
| why | 12 |
| quote | 20 |
| surface (all of Jody's own words before a tap) | 40 |

**The 30 day limit.** `createDerivedStore` caps every TTL at `MAX_TTL_MS` (30 days). `forget(source)` deletes every non confirmed row from that source (`google`, `slack`). `case`, `journal` and `held` rows carry source `google` when they came from Google data.

**Rung ladder.** 0 nothing, 1 quiet note, 2 rides with the brief, 3 on the board at a breakpoint, 4 a line in the bubble, 5 a notification. Rung 5 needs a confirmed wake-up rule and a deadline that cannot wait. Learning never earns an interruption (`src/judge/rung.ts`: a "sooner" shift stops at rung 3).

**Budgets** (`DEFAULT_BUDGETS`): 5 nudges a day (2 on a non workday), 20 minutes between nudges, 3 things waiting on the person, 12 Jody items in view, 3 open questions, 5 unrequested questions a day, 3 board reactions a day.

## 4. User flows

### 4.1 A mail arrives

1. The host calls `mind.ingest({ kind: 'mail', ... })`.
2. `signalNoise` drops newsletters, receipts, no-reply senders and the person's own mail. An automatic reply on a thread Jody is waiting on becomes a quiet note there.
3. `buildSituation` reads the moment. `cases.attach` joins or opens a case.
4. `alreadyKnows` checks whether they replied, read it, or someone else answered. If so the signal ends, or the case closes.
5. The judge (a model, or `heuristicVerdict` with no model) returns fixed words. `rule()` turns them into a rung and a delivery time.
6. The writer (a model, or a code line) writes one move. `validate` checks it. A failed grounding check gets one rewrite, then a code line at rung 3 or higher, else silence.
7. The move is delivered, or held until the person can be reached. The journal and ledgers record it.

### 4.2 The person writes a note

1. The host emits a board signal `created` or `edited` on their sticky.
2. The mind waits `settle_ms` (2 seconds by default) of stillness, tracked in memory.
3. On `tick()`, `watchItem` reads the note with code only. It may find a calendar clash, a free time, a named person to draft to, a meeting with no time, or an open matter. It leaves one quiet note on the item.
4. At most three reactions a day, one per item (`board_reactions_per_day`, `reaction` kind).

### 4.3 The person hands an item to Jody

1. The host emits `handed_to_jody`, or the person types and the host calls `mind.ask(text, item)`.
2. Both reach `answer`: an instructed move at rung 3, never scored or filtered by the noise gates.
3. The writer is given the typed text, the item, and the people the org map knows. If nothing can be grounded, Jody says so plainly: "I could not do that from what I can see."
4. With no model, Jody says "No model is connected, so this has to wait."

### 4.4 Something waits for the brief

1. `rule()` sets `deliver_at` to `next_brief_at` for rung 2, or to the next breakpoint for rung 3.
2. `land` stores the move as `held` (7 days).
3. `tick()` calls `release`. A held move whose case closed meanwhile is dropped and counted as handled while waiting. Others are validated again and delivered.
4. After rung 2 items land, one line goes to the bubble: "N things came in overnight. They are on your board."

## 5. Later work

Taken from the skipped scenario records (`NOT BUILT:` means nothing exists; `CORE:` means the code disagrees with the spec). Reasons are shortened from `src/scenarios/records/*.ts`. Counts: 26 skipped of 90.

| Id | Kind | One line reason |
| :-- | :-- | :-- |
| JD-03 | CORE | A Slack mention and a mail thread never share a case key, so a second card appears. |
| JD-06 | NOT BUILT | Bundling several rung 2 asks into one ask with three drafts. |
| JD-09 | CORE | The sixth unrequested question should become an act with Undo. The record says the budget is never read. `validate` M11 does read it and holds the ask, so this skip reason may be out of date (unverified). |
| JD-13 | NOT BUILT | The one time offer to act automatically at the fifth unchanged approval. |
| JD-16 | NOT BUILT | Ageing out a staged outward reply after three days. |
| AK-02 | CORE | A read thread should get a note if something is owed; the code ends silently, or goes on to a rung 3 line. |
| CS-01 | NOT BUILT | Slot proposals that drop times outside both people's working hours (`detectors/slots.ts` does not exist). |
| CS-03 | CORE | An automatic reply should leave "out until" on the item; the noise gate drops it first. (`src/mind.ts` now has a special case for a waiting thread, so this may be partly done; unverified.) |
| CS-08 | CORE | A collision should be a note on the tentative event; the insight has no anchor, so it lands in To sort at rung 1. |
| GR-02 | NOT BUILT | A date tool for the repair step to call. |
| IN-05 | CORE | Opening a note three hours late should make the next one quieter. |
| IN-09 | CORE | "That is wrong" should remove the item and say what Jody will stop flagging. (`src/mind.ts` now removes the item and says "Removed. I will flag fewer like this."; the exact sentence in the record is not produced. Unverified whether this closes it.) |
| IN-10 | NOT BUILT | A handler for the `autonomy_changed` gesture. |
| IN-11 | NOT BUILT | A dock gesture (`BoardSignalKind` has no dock event). |
| IN-12 | NOT BUILT | A handler for the `linked` gesture. |
| IN-13 | NOT BUILT | Looking things up for a typed question. |
| FW-01 | NOT BUILT | A refresh of the Today widget with a fact beside each meeting. |
| FW-02 | CORE | One closed question about who reports to you and who is on the board; the code gives a plain line. |
| FW-03 | CORE | Two notes on events and a place for Dana in Now; detectors give unanchored stickies. |
| FW-04 | NOT BUILT | Reading sent mail for a dated promise. |
| FW-05 | NOT BUILT | Style calibration and a proposed wake-up rule question. |
| FW-06 | NOT BUILT | The end of day line and the "what I learned" page. |
| FW-07 | NOT BUILT | Reading goals from a Drive deck (no Drive port). |
| FW-08 | NOT BUILT | Learning the person's mail clearing time, a "no 1:1 in five weeks" detector, and the owner hand off. |
| FW-09 | NOT BUILT | The weekly review page and its two asks. |
| FW-10 | NOT BUILT | Standing rules and the shorthand that follows. |

Other gaps found while writing this map:

- `npm run test:all` passes end to end as of 2026-12-18 (PT).
- `styleFrom` and `explanationLevel` are not wired into `createMind` (see 2.10). `applyLearning` runs from `tick()`.
- Lanes `triage`, `scout`, `enrich`, `batch_memory`, `weekly_review` and `deep` are defined in `DEFAULT_LANES` but no pipeline step uses them (2.13).

**Phase I (spec only, written 2026-12-19 PT).** `docs/PHASE_I_BOARD_FLUENCY.md` specifies a `CatalogPort` (the widget library as data), widget digests in `BoardSnapshot`, a `widget` move kind, validators M14 to M16, a code shortlist for choosing among dozens of widgets, four widget board signals, and scenario group WG (14 records). Nothing in `src/` has changed for it. It closes IN-11 when built.
