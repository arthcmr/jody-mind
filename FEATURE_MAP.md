# Jody mind: Feature map

Living documentation for humans and AI agents. When you add, change, or remove a feature, update this file in the same change; a stale map is a bug.

Last checked against the code: 2026-12-19 (PT) for Phase I (the widget catalog, `docs/PHASE_I_BOARD_FLUENCY.md`) and for `src/types/board.ts` (MD-23); everything else 2026-12-18 (PT). Hosted by jody-app behind its `mind.on` switch since 2026-12-19: see `docs/INTEGRATION.md` section 0.

## 1. Product overview

**What it is.** The judgment and expression layer of Jody. One pipeline turns anything that happens into at most one validated, reversible move on a board. See `docs/ARCHITECTURE.md`.

**Stack.** TypeScript 5.9.3 (strict), ESM, vitest for tests, vite for the dashboard, playwright for e2e (`scripts/e2e.mjs`). No runtime dependencies. All four are dev dependencies in `package.json`.

**Entry points.**

| Path | What it is |
| :-- | :-- |
| `src/index.ts` | The public barrel: `createMind` and everything the host needs. It re-exports `src/types/catalog.ts` and `src/catalog/` whole; `src/learn/widgets.ts` and `src/sim/catalog.ts` come out through `src/learn/index.ts` and `src/sim/index.ts` |
| `src/mind.ts` | `createMind`, the pipeline |
| `src/ports.ts` | The ports a host supplies |
| `dashboard/` | A vite app for watching the mind, see `docs/fmap/dashboard.md`. Entry `dashboard/index.html`, config `dashboard/vite.config.ts` (port 5183). Docs: `docs/fmap/dashboard.md` |

**Package exports** (`package.json`, resolved from `dist/`):

| Subpath | Source | Holds |
| :-- | :-- | :-- |
| `jody-mind` | `src/index.ts` | The mind, types, ports, gates, validators, compile, detectors, learning |
| `jody-mind/sim` | `src/sim/index.ts` | `createSimHost`, `createScriptedModel`, `createLumenDay`, `runDay`, `checkStep`, `SIM_CATALOG`, `SIM_EXTRA_CARDS`, `syntheticCatalog` |
| `jody-mind/scenarios` | `src/scenarios/index.ts` | `SCENARIOS`, `runScenarios`, `runOne`, `summarize` |
| `jody-mind/openrouter` | `src/openrouter/index.ts` | `createOpenRouter`, lanes, `verifyLanes`, `keyStatus` |
| `jody-mind/server` | `src/server/index.ts` | `mintStarterKey`, `revokeKey`, `reportOutcomes`, `sanitizeReport`, `aggregateOutcomes` |

**Scripts** (`package.json`): `dev`, `build`, `build:dashboard`, `typecheck`, `test`, `test:watch`, `scenarios`, `check:pure`, `e2e`, `test:all`. `e2e` points at `scripts/e2e.mjs`.

## 2. Areas

Each area is one folder under `src/`. "Writes" lists the store kinds it puts into the `DerivedStore`, with their time to live (TTL). The store caps every TTL at 30 days.

### 2.1 types (`src/types/`)

Files: `board.ts`, `world.ts`, `move.ts`, `judge.ts`, `catalog.ts`. All re-exported from `src/index.ts`.

- `board.ts`: `Rect`, `ParentRef`, `GlueRef`, `DockRef`, `TabRef`, `SourceRef`, `JodyMeta`, `Item`, `Op`, `Txn`, `ZoneName`, `BoardSnapshot` (a structural mirror of the kit, in step with it since 2026-12-19, MD-23: no `rot`; `glue`, `dock`, `tab`, `sized`; a `slot` may be a number; jody-app's `scripts/check-board-types.mjs` fails when the two drift), `isJodys(item)` (made by Jody), `textOf(item)` (the words a person reads on an item). `BoardSnapshot.digests` (optional, by widget item id) is new in Phase I.
- `world.ts`: `Person`, `Role`, `CalEvent`, `Attendee`, `MailMessage`, `ChatMessage`, `BoardSignal`, `BoardSignalKind` (22 kinds; the last four are `widget_added`, `widget_removed`, `widget_pinned`, `widget_row_opened`), `Signal` (six kinds: mail, calendar, chat, board, ask, insight), `Insight`, `ThreadState`, `ThreadSummary`.
- `move.ts`: `MoveKind` (14 kinds, with `widget`), `JUDGE_MOVE_KINDS` (the 13 the judge may pick), `Anchor`, `Words`, `Payloads` (`widget`: `recipe`, `params?`, `size?`), `Move`, `MoveDraft`, `Correction`, `Presence` (now with `reveal`, an item to bring into view), `Compiled`, `JournalEntry`, `Rung`, `Reversibility`, `Autonomy`.
- `judge.ts`: `Verdict`, `Ruling`, `Situation`, `SituationInput`, `Budgets`, `WakeUpRule`, `Attention`, `StyleProfile`, `Stakes`, `NeedsThem`, `Sure`, `Action`, `CanWait`. `Verdict.intent` has an optional `recipe`; `Situation.board.widgets` and `SituationInput.catalog` are optional.
- `catalog.ts` (Phase I): `CASE_TAGS`, `RHYTHM_TAGS`, `CONTENT_TAGS`, `WIDGET_TAGS` (the fixed tag vocabulary, 20 tags), `WidgetTag`, `WidgetCard`, `WidgetDigest`, `WidgetReading`.

Writes: nothing. Tests: type use is covered by every test file; runtime helpers by `tests/compile.test.ts`. Gaps: `JodyMeta` (the kit's K1) is not in the kit yet, so `metaIn: 'data'` is the working mode.

### 2.2 ports (`src/ports.ts`)

Interfaces only: `Clock`, `CalendarPort`, `MailPort`, `BoardPort`, `AttentionPort`, `CatalogPort` (`widgets()`, `version()`; optional in `Ports`, Phase I), `PeoplePort`, `DerivedStore`, `ModelPort`, `Ports`, plus `Lane`, `ModelRequest`, `ModelReply`.

Tests: exercised through `createSimHost` in `tests/mind.test.ts` and `tests/smoke.test.ts`. Gaps: no Drive port, no chat port (chat signals are pushed in by the host), no tool port (the mind never runs tools; it emits `action` events). With no `catalog` the mind behaves as before Phase I.

### 2.3 situation (`src/situation/build.ts`)

Builds the present moment by code, before any model runs.

- `buildSituation(input)`: day kind, part of day, meeting or focus block, breakpoint, board counts, budgets, `next_reachable`, `next_brief_at`.
- `describeSituation(s)`: a few stable lines for the prompt, now with up to four widget lines.
- `widgetReadings(board, { catalog?, connected? })`: every widget on the board with its name, whether it is in view, its digest text and state, and what it needs that is not connected; in view first.
- `describeWidgets(widgets)`: the widget lines ("On the board", "Not in view", "Widget not connected"), four lines and about 120 tokens at most; only widgets with a digest are listed.
- `boardReading(board)`, `attending(e)`, `isMeeting(e)`, `isExternal(e, selfEmail)`.

Writes: nothing. Tests: `tests/situation.test.ts`, `tests/widget-mind.test.ts`. Gaps: week kind is found by title words only ("board meeting", "offsite", "launch").

### 2.4 priors (`src/priors/`)

- `priors.ts`: `PRIORS` (office sense as data, 40 entries, the last added is `actions.widget_is_rare`; each says whether code or the judge enforces it), `priorsFor(text, max)` (the judge-enforced ones whose trigger matches, five at most).
- `noise.ts`: `signalNoise`, `mailNoise`, `askedDirectly`. Ends a signal before any model: own messages, automatic replies, calendar notices, newsletters, no-reply senders, receipts, personal and all-day calendar entries, working location entries, channel chat that does not mention the person.

Writes: nothing. Tests: `tests/noise.test.ts`. Gaps: `PRIORS` names `detectors/slots.ts` for the working-hours rule. That file does not exist (see scenario CS-01 in section 5).

### 2.5 cases (`src/cases/cases.ts`)

One matter, one voice. `createCases(store)` returns `attach`, `get`, `byKey`, `save`, `recordSaid`, `close`, `open`. `keysOf(signal)` makes the stable keys (`thread:`, `event:`, `chat:`, `insight:`, `item:`, `ask:`). A signal joins a case by key, or by a similar title with a shared person within 14 days.

Writes: `case` (30 days, source `google`). Tests: `tests/cases.test.ts`. Gaps: a chat message and a mail thread never share a key (scenario JD-03).

### 2.6 knows (`src/knows/alreadyKnows.ts`)

`alreadyKnows(input)` returns whether the person already knows, why (`KnowsReason`: they_replied, they_read_it, they_made_it, they_responded, in_front_of_them, already_said, someone_answered, owner_has_it) and what to do instead (`close`, `none`, `quiet`, `refresh`). Code only. Phase I adds `sourceIds(signal)` (the event, thread or file ids a signal is about), `rowShowing(board, situation, ids)` (the row of a widget in view that already shows it, only from a fresh digest) and the type `ShownRow`. A fresh digest in view makes a calendar change or a fact `in_front_of_them`.

Writes: nothing. Tests: `tests/knows.test.ts`, `tests/widget-mind.test.ts`. Gaps: scenario AK-02 (a read thread that was asked directly).

### 2.7 judge (`src/judge/`)

- `rung.ts`: `rule(input)` (the rung from a verdict, in three steps), `canItWait`, `matchWakeUp`, `DEFAULT_TABLE`, `DEFAULT_BUDGETS`, `RungTable`.
- `heuristic.ts`: `heuristicVerdict` (the model-free judge), `deadlineIn` (deadline words code can resolve).
- `prompt.ts`: `judgeRequest`, `writerRequest`, `parseVerdict`, `parseDraft`, `JUDGE_SYSTEM`, `WRITER_SYSTEM`, `JUDGE_SCHEMA`, `WRITER_SCHEMA`, `parseAnchor`. `judgeRequest` takes an optional `could_add` (the shortlist, five at most); `parseVerdict` reads `widget_new:<key>` as kind `widget` with `intent.recipe`.
- `evidence.ts`: `evidenceOf`, `senderOf`, `senderName`, `titleOf`, `textOf` (what a signal says, for the judge, the writer and the grounding check).

Writes: nothing. Tests: `tests/rung.test.ts`, `tests/heuristic.test.ts`, `tests/prompt.test.ts`, `tests/widget-mind.test.ts`. Gaps: `session_id` defaults to the constant `jody` unless the host passes `MindConfig.session_id` (an opaque id, never an email).

### 2.8 moves (`src/moves/`)

- `caps.ts`: `CAPS` (now with `widgets_unrequested_day`, 1), `formCap`, `ownWords`, `wordsCapFor`.
- `validate.ts`: `validate(move, ctx)` (validators M1 to M16: M14 catalog, M15 widget budget, M16 refresh shape; M2 and M11 extended), `shownText`, and the type `WidgetRules` (`card`, `shortlist`, `proposed_today`) that `ValidateContext.widgets` carries. `Validated` has an optional `until`. `validate.types.ts` re-exports types.
- `grounding.ts`: `checkGrounding(text, ctx)`, `extract`.
- `autonomy.ts`: `reversibilityOf`, `resolveAutonomy`, `earned`.
- `compile.ts`: `compile` (now a `widget` case, and an optional `card` lookup in `CompileOptions`), `anchorItem`, `resolveProposal`, `metaOf`.
- `ops.ts`: `applyOps`, `invertOps`, `agentTxn`, `sameBoard`.
- `placement.ts`: `SIZE` (now with `widget`), `freeSpot`, `beside`, `zoneRect`, `userSectionAt`, `inView`, `widgetSpot(board, size, anchor)`.
- `journal.ts`: `createJournal(store)`: `record`, `undo`, `list`, `get`, `since`.

Writes: `journal` (30 days; source `google` when any source is calendar, mail, sent mail or drive, else `jody`). Tests: `tests/validate.test.ts`, `tests/grounding.test.ts`, `tests/autonomy.test.ts`, `tests/compile.test.ts`, `tests/ops.test.ts`, `tests/widget-moves.test.ts` (M14 to M16, `widgetSpot`, the `widget` compile case). Gaps: `userSectionAt` is exported but no code in `src/` calls it (unverified: reserved for placement rule "not inside a section they made").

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
- `widgets.ts` (Phase I): `proposeWidgetShifts({ events, catalog, tagCounts, now })`, the type `WidgetSuggestion` (`stop_offering`, `drop_tag`, `add_tag`, `unused_tag`), constants `WIDGET_WINDOW_MS` (30 days), `UNANSWERED_AFTER_MS` (7 days), `MIN_PROPOSALS` 4, `STOP_AT` 0.25, `MIN_TAG_PROPOSALS` 3, `MIN_WANTED` 2, `MIN_CONTEXTS` 50. Pure; nothing is applied or stored.
- `index.ts`: `earnedKinds` and re-exports.

Writes: `rung_shift` (30 days), `learn_run` (30 days). Tests: `tests/learn.test.ts`, `tests/learn-widgets.test.ts`. Gaps: `createMind` calls `applyLearning` from `tick()` at most once a day (it limits itself to one run a week); `styleFrom` and `explanationLevel` are not wired yet (about once a week). Nothing calls `styleFrom` or `explanationLevel` inside the mind.

### 2.11 ledgers (`src/ledgers/ledgers.ts`)

`createLedgers(store, tz)`: `counters`, `bump`, `nudged`, `wasAsked`, `recordAsked`, `outputs`, `recordOutput`, `reactedTo`, `recordReaction`, `outcome`, `outcomes`, `days`. Types: `Counters`, `Outcome`, `OutcomeKind`.

Writes: `counters` (30 days, one row per local day), `asked` (7 days), `output` (2 days), `reaction` (30 days), `outcome` (30 days). Tests: `tests/ledgers.test.ts`. Gaps: `ignored` is a valid `OutcomeKind` but nothing in the mind records it.

### 2.12 store (`src/store/derived.ts`)

`createDerivedStore(clock)`: the in-memory reference `DerivedStore`, plus `size()` and `dump()`. `MAX_TTL_MS` (30 days) is enforced here. `confirmed` rows never expire and survive `forget`. Phase I uses that for two kinds of the person's own widget choices (see 2.20). `sweep(now)` removes expired rows.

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
- `catalog.ts` (Phase I): `SIM_CATALOG` (ten cards that mirror the app's ten recipes), `SIM_EXTRA_CARDS` (`pipeline`, `hiring_loop`), `syntheticCatalog(n)`. Their `use_when`, `shows` and `tags` are invented starting copy.

`createSimHost` also takes `catalog` and `digests` options, and its `SimHost` has `setDigest(item, digest)` and `setCatalog(cards)`; its `board()` builds the snapshot with `widgets` and `digests` as a host would.

Writes: uses `createDerivedStore`. Tests: `tests/lumen.test.ts`, `tests/smoke.test.ts`, `tests/catalog.test.ts`. Gaps: none known.

### 2.16 scenarios (`src/scenarios/`)

`index.ts`: `SCENARIOS` (104 records), `runScenarios`, `runOne`, `summarize`. `types.ts`: `Scenario`, `checks()` and the fixture builders. `run.ts`: the runner. `records/`: `mv.ts` (20), `jd.ts` (16), `ak.ts` (9), `cs.ts` (16), `gr.ts` (6), `in.ts` (13), `fw.ts` (10), `wg.ts` (14, the widget group, Phase I). A record with a `skip` string starting `CORE:` or `NOT BUILT:` is shown but not checked.

Writes: nothing. Tests: `tests/scenarios.test.ts`. Gaps: 25 skipped, listed in section 5. IN-11 (pin a widget) runs now.

### 2.17 mind (`src/mind.ts`)

`createMind(ports, config)` returns a `Mind`: `ingest`, `tick`, `scan`, `ask`, `undo`, `resolve`, `act`, `situation`, `decisions`, `held`, `summary`, `forget`, `on`, `catalog()` (the cards that passed their check), `refreshOrder()` (widget item ids, pinned first, then in view, then the rest), and the `journal`, `cases`, `ledgers` and `widgets` (the widget ledger). `MindConfig` has a new optional `first_week_until`. `Decision` has a new optional `shortlist` (recipe keys). Phase I adds to `createMind`: the shortlist step before the Judge, the `widget` branch of the pipeline, `widgetAsked` in `answer`, the four widget signals in `gesture`, and pinned widgets skipped by `tidy`. Types: `MindConfig`, `Mind`, `Decision`, `DecisionOutcome`, `HeldMove`, `MindEvent`, `DaySummary`. Also exports `moveWords`.

Writes: `held` (7 days, source `google` when any source is mail, calendar or drive, else `jody`), `verdict` (30 days), `rung_shift` (30 days, written when two dismissals in a row or one "marked wrong"). Tests: `tests/mind.test.ts`, `tests/lumen.test.ts`, `tests/scenarios.test.ts`, `tests/widget-mind.test.ts`. Gaps: `config.detectors` defaults to none, so `scan()` does nothing unless the host passes `DEFAULT_DETECTORS`. The decision log keeps the last 1000 decisions in memory only.

### 2.18 Dashboard

Dashboard: see `docs/fmap/dashboard.md`. Phase I added the `#/catalog` view (`dashboard/src/views/catalog.ts`, `catalogView`), the `gateList` component in `dashboard/src/ui.ts` (shows the widget shortlist as chips), widget and note drawing in `dashboard/src/board.ts`, and a catalog block in `scripts/e2e.mjs` that saves `dashboard/screenshots/catalog.png`.

### 2.19 util (`src/util/`)

`text.ts`: `words`, `wordCount`, `truncateWords`, `sentences`, `skeleton`, `newId`, `resetIds`, `norm`, `overlap`. `time.ts`: `MIN`, `HOUR`, `DAY`, `local`, `hm`, `nextLocalTime`, `clock12`, `dayLabel`, `overlaps`. Tests: covered through `tests/situation.test.ts` and others (no dedicated file).

### 2.20 catalog (`src/catalog/`, Phase I)

The widget library as the mind reads it. Host-owned data, read only. Everything here is exported from `src/index.ts` through `src/catalog/index.ts`.

- `schema.ts`: `fit(value, schema)` and the type `Fit` (`ok`, `value`, `dropped`, `errors`). A checker for the small subset of JSON Schema that cards use (`type`, `properties`, `required`, `enum`, `items`, `maxItems`, `maxLength`). Unknown keys are dropped, not refused.
- `catalog.ts`: `WIDGET_LIMITS` (the spec's starting values: 5 candidates, 60 name characters, 20 `use_when` words, 12 `shows` words, 20 digest words, 8 digest rows, digest stale after 30 minutes, 4 board lines, 120 board tokens, 30 day memory), `checkCard` (one card, checked and normalized; unknown tags dropped), `createCatalog(port, trace?)` (and the type `Catalog`: `cards()`, `card(key)`, `present`; caches on `version()`, skips a bad or duplicate card with a `catalog_card_skipped` trace, reads a failing port as empty), `needMet` and `missingNeeds` (a need matches by alias: `gcal` is `calendar` or `google`, `gmail` is `mail` or `google`, `gdrive` is `drive` or `google`), `recipeKeyOf(item)`, `widgetKeysOn(board)`, `digestFresh(digest, now)` (state `ok` and fetched within 30 minutes).
- `shortlist.ts`: `shortlistWidgets(catalog, ctx)` (five cards at most, in a fixed order; filters: a singleton already on the board, a missing connection, a key the person removed, undid or added themselves, no matching tag; then most tags, case kind over rhythm over content, catalog order), `contextTags(input)` (tags from the sender's role, the week kind, a few plain words, the hour and the first week; the types `ShortlistContext` and `TagInput`), `describeShortlist(cards)` (the "Could add" lines the Judge sees), `widgetAsked(text, catalog)` (the card a typed "add the X widget" names; code, no model).
- `events.ts`: `createWidgetLedger(store, tz)` and the types `WidgetLedger`, `WidgetEvent`, `WidgetEventKind` (`proposed` now means "Jody added it without being asked", `added` means it was asked for, `accepted` and `declined` no longer come from a widget move, `removed`, `wanted`, `row_opened`). It keeps what happened to each recipe key: `record`, `events`, `keyOfMove`, `proposedToday`, `blocked`, `pin`, `unpin`, `pinned`, `sawTags`, `tagCounts`.

Writes (source `jody`): `widget_event` (30 days; a `wanted` event, which is the person adding a widget themselves, is stored `confirmed` and never expires), `widget_pin` (30 days, stored `confirmed`, so a pin never expires), `widget_tags` (30 days, tag counts per local day). Keys, tags, move ids and item ids only; never content. Digests are never stored. Tests: `tests/catalog.test.ts` (schema, cards, catalog, needs, shortlist, tags, `widgetAsked`, the widget ledger), `tests/widget-mind.test.ts`. Gaps: no test calls `forget` on these three kinds; `forget` skips `confirmed` rows by design (see `docs/DECISIONS.md` MD-28).

## 3. Conventions and invariants

**Pipeline order in `createMind`** (`pipeline` in `src/mind.ts`): situation, noise, case, already knows, widget shortlist (with a catalog), judge, rung, write (or the `widget` branch, which skips the writer), validate, hold or compile, apply, journal, ledgers. Board gestures go to `gesture`; typed asks go to `answer`. Details: `docs/ARCHITECTURE.md` section 3.

**One widget a day, added with a note.** A `widget` move is always added (autonomy `auto`). Unasked, it comes with a child note sticker (12 words at most) and one undo takes both back; asked for by typing, it has no note. Changed by the owner on 2026-12-19 (MD-33). Validators M14 to M16 own the rest.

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
| widgets Jody may offer unasked in a day (`widgets_unrequested_day`) | 1 |

**The 30 day limit.** `createDerivedStore` caps every TTL at `MAX_TTL_MS` (30 days). `forget(source)` deletes every non confirmed row from that source (`google`, `slack`). `case`, `journal` and `held` rows carry source `google` when they came from Google data. The widget ledger rows (`widget_event`, `widget_pin`, `widget_tags`) carry source `jody`; the person's own choices among them are `confirmed` and outlive both the 30 days and `forget` (MD-28).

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

### 4.5 A widget is added unasked

1. With a catalog port, a mail, calendar or chat signal gets its context tags (`contextTags`). If Jody has added no unrequested widget today and no proposal of Jody's is waiting, `shortlistWidgets` picks five cards at most. The step is traced as `shortlist` and listed on the decision.
2. The Judge sees them as "Could add" lines and may answer `widget_new:<key>`. Most of the time it does not.
3. A key that was not on the shortlist is no move (traced as `widget_unknown`). A listed key becomes a `widget` move built by code, at the ruling's rung, with a line of at most 25 words. The writer is not used.
4. `validate` runs M14 and M15 and sets autonomy `auto`. The move compiles to an `add` of the widget near the case's item (or beside To sort) and, with words, an `add` of a note on it. The toast says "Jody added a widget" with Undo.
5. The widget ledger records `proposed` (which now means added without being asked, and counts the day's budget). A removal, or an undo, keeps that key from being offered for 30 days.

### 4.6 The person asks for a widget, or acts on one

1. "Add the hiring widget", typed, reaches `answer`. `widgetAsked` matches the card by code, so this works with no model. The widget is added at once with an Undo toast. If one is already on the board, it is brought into view and nothing is added. If the card needs a connection that is missing, Jody says so.
2. The four widget signals go to `gesture`: `widget_added` by the person (the key is never offered again), `widget_removed` (a Jody widget is not offered for 30 days; the person's own is ignored), `widget_pinned` (never tidied away, listed first by `refreshOrder`, and a `refresh_widget` action is emitted for the host), `widget_row_opened` (recorded as `opened` for the matter the row belongs to, when one exists).

## 5. Later work

Taken from the skipped scenario records (`NOT BUILT:` means nothing exists; `CORE:` means the code disagrees with the spec). Reasons are shortened from `src/scenarios/records/*.ts`. Counts: 25 skipped of 104.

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

- `npm run test:all` passed end to end on 2026-12-18 (PT). On 2026-12-19 (PT), after Phase I, `npm run test:all` passed end to end again.
- `styleFrom` and `explanationLevel` are not wired into `createMind` (see 2.10). `applyLearning` runs from `tick()`.
- Lanes `triage`, `scout`, `enrich`, `batch_memory`, `weekly_review` and `deep` are defined in `DEFAULT_LANES` but no pipeline step uses them (2.13).
- Phase I host work is listed in `docs/INTEGRATION.md` section 10 (H1 to H8). The app has the host side behind `mind.widgets`; the open parts are there.
- The only `action` event of kind `refresh_widget` comes from a pin (`widget_pinned`). Nothing else asks the host to refresh a widget.
