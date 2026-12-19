# Jody mind: Features

What the mind does, feature by feature, as it is in the code on 2026-12-19 (PT) (sections 1 to 13 were written on 2026-12-18 and updated for Phase I; section 14 is new). Each feature ends with the test file that proves it. File and export names are in `FEATURE_MAP.md`.

## 1. Moves

**The mind can** turn anything that happens into one typed change on the board. A move has a kind, an anchor (where it lands), optional words, a reason (`why`, 12 words at most), sources, and fields that code sets: reversibility, autonomy, rung and delivery time.

**The 14 kinds** (`MoveKind` in `src/types/move.ts`). The judge may pick 13 of them (all but `retire`). `retire` is housekeeping and is chosen only by code.

| Kind | What it does on the board |
| :-- | :-- |
| `none` | Nothing. The common right answer. |
| `act` | Applies ops directly. Used for what the person told Jody to do, and for Jody's own housekeeping. |
| `note` | A small sticker on an existing item, 12 words at most. |
| `place` | A new sticky in a zone, 12 words at most. |
| `refresh` | Updates a card or widget in place (`data.ai`). For a widget, M16 checks the data against what its card accepts. |
| `ask` | One closed question with two or three short options. The first is the recommended one. |
| `prepare` | Work done for the person: a task with a result card (email, schedule, options, plan, delegate, summary, answer). The last step stays theirs. |
| `propose` | A ghost of a change to something of theirs, with Accept and Decline. Expires after 7 days. |
| `gather` | Links items that belong together. Only Jody's own items move. |
| `page` | A longer document, in Jody's folder. |
| `say` | One line in Jody's bubble, with chips for items. |
| `notify` | A notification that opens an item. |
| `widget` | Adds a widget from the catalog. Always added, with an Undo toast. Asked for, it has no note; not asked for, it comes with a note on it, and one undo takes both back. See section 14. |
| `retire` | Fades Jody's own item, then removes it on the next pass. |

**Behaviors**

- `compile` (`src/moves/compile.ts`) turns a move into one agent transaction plus the inverse transaction and a `Presence` (cursor, glide, toast, dock count, bubble).
- Placement is by code (`src/moves/placement.ts`): next to the anchor item, or the first free slot of a zone. Nothing is covered.
- Everything off screen adds to a count (`off_screen`) instead of moving the cursor.
- An automatic `act`, or an automatic move that is not purely Jody's own (reversibility other than `own`), gets an Undo toast (8 seconds by default, `toast_ms`).

**Acceptance:** `tests/compile.test.ts`, `tests/ops.test.ts`; the `widget` kind: `tests/widget-moves.test.ts` (round trip with undo, the note on an unasked widget).

## 2. Validators M1 to M16

**The mind can** check every move after it is written and before it is compiled. A validator corrects where it can and blocks where it must. Each correction is recorded on the decision (`Correction`).

| Id | Rule | Effect |
| :-- | :-- | :-- |
| M1 | The anchor exists and was offered to the writer | A bad anchor lands in To sort; a note becomes a place; a refresh becomes a say |
| M2 | Their things are theirs | An uninstructed act on an item the person made becomes a `propose`; a refresh of their card becomes a note beside it |
| M3 | One live item per case | A second place becomes a note on the case item; a second prepare becomes a refresh |
| M4 | A real, closed question | Fewer than two options turns an ask into a note or a say; labels and the question are trimmed |
| M5 | Words within caps | A little over is trimmed; a lot over becomes a page with a pointer line; everything before a tap stays under 40 words |
| M6 | Grounding | Blocks a move whose numbers, times, days, months or names are not in the evidence |
| M7 | A claim has a source | Blocks a move with no source (except `retire`, and an instructed `act`) |
| M8 | Private things wait | A private move is held while a meeting is in front, and never goes in a notification |
| M9 | Outward moves wait for a tap | An uninstructed outward move gets autonomy `ask` |
| M10 | A notification is one line and opens an item | Blocks otherwise |
| M11 | Board budgets | Holds an ask when 3 are open or 5 were asked today; below rung 3 a full board folds a move into the brief widget, or holds it |
| M12 | The payload has the shape its kind needs | Blocks empty prepares, proposals, pages and wordless notes |
| M13 | A list has three to five items | Fewer is a sentence; more is a page |
| M14 | A widget comes from the catalog | Blocks a key that is not in the catalog, was not on this turn's shortlist (unless asked for), needs a connection that is missing, or has params that do not fit. A singleton already on the board: blocked, or, when asked for, an `act` that brings it into view. Unknown params are dropped. |
| M15 | The widget budget | An unasked widget past one a day, or while a proposal of Jody's is unanswered, is dropped below rung 2 and held at rung 2 or more (to tomorrow's brief when the day's one is spent) |
| M16 | A refresh has the shape its card accepts | Blocks a refresh of a widget with no `accepts` in its card, or one not in the catalog, or data that does not fit. Unknown keys are dropped with a correction; text over 40 words is trimmed. Without a catalog a refresh is unchecked, as before. |

M2 also lets a widget of the person's be refreshed with data (the widget doing its job) while moving, resizing or removing it stays a proposal. M11 folds a full board into the brief widget only when the brief takes lines (key `brief` or `morning_brief`).

**Acceptance:** `tests/validate.test.ts`, `tests/grounding.test.ts`; M14 to M16, the M2 widget case and M1 for `{ widget }` anchors: `tests/widget-moves.test.ts`.

## 3. The rung rule

**The mind can** decide how loudly something is delivered with a lookup and a few subtractions, not a guess (`rule` in `src/judge/rung.ts`).

**Behaviors**

1. The model returns `stakes`, `needs_them`, `sure`, a deadline, an action and an intent. Code looks up the cell in `DEFAULT_TABLE` (stakes by needs).
2. A learned shift (`rung_shift`) moves a kind one rung quieter, or sooner but never above rung 3.
3. When: rung 4 or more drops to 3 unless the deadline cannot wait. Rung 3 drops to 2 when nothing is due before the next brief. Outside working hours a rung 3 waits for the next brief; in a meeting or focus block it waits for the end. A meeting that is never interrupted (for example a board meeting) holds rung 4 to 3.
4. A confirmed wake-up rule can lift a signal to rung 5, only if it cannot wait.
5. A guess drops one rung. A used up nudge budget (5 on a workday, 2 otherwise) or a nudge within 20 minutes drops rung 4 to 3. Three things already waiting push rung 3 to the brief.
6. Every step that changed the rung is added to `trail`, which is the "why am I seeing this" text.

**Acceptance:** `tests/rung.test.ts`, `tests/heuristic.test.ts`.

## 4. Already knows

**The mind can** stay silent about what the person already knows (`alreadyKnows` in `src/knows/alreadyKnows.ts`). It is code, not a model.

**Behaviors**

- They replied in the thread after this message: the case closes and Jody's item for it fades.
- Someone else on the thread already answered, and the person was not asked directly: nothing.
- They created the calendar event, or already answered the invite: nothing.
- Jody already said the same fact (same words and same numbers): nothing. If something changed, the item is refreshed in place.
- The fact is already on an item in view: nothing.
- A widget in view already shows it (a fresh digest, state ok, 30 minutes old at most): nothing. For a calendar change the digest must be at least as new as the change, or the row must already say accepted, declined, tentative, cancelled or moved.
- The owner of the matter is on the thread and the person is only copied: nothing.
- They read the thread within a day and were not asked directly: at most a quiet note.

**Acceptance:** `tests/knows.test.ts`, `tests/mind.test.ts`; the widget cases: `tests/widget-mind.test.ts`, scenario WG-7.

## 5. Cases

**The mind can** keep one voice per matter (`createCases`). A case gathers signals by stable key (thread, event, detector key, item) or by a similar title with a shared person within 14 days. It remembers what Jody said, the live item, and a `quiet_until` time.

**Behaviors**

- The same fact is said once and updated in place.
- A dismissal (remove, decline, mark wrong) quiets the case for seven days unless the new thing is rung 4 or higher.
- A cancelled meeting retires Jody's prep and drops anything held about it.

**Acceptance:** `tests/cases.test.ts`, `tests/mind.test.ts`.

## 6. The board watcher

**The mind can** read what the person puts on the board and leave one quiet note when it saves a step (`watchItem` in `src/detectors/board.ts`). No model.

**Behaviors**

- It reads only the person's own stickies of two or more words.
- A note is read after it has been still for `settle_ms` (2 seconds by default).
- It finds, in order: a stated day and time that clashes with the calendar, or is free (with a "Hold it" chip); a "when is" question the calendar answers; one named person plus a writing verb ("I can draft this", chip "Draft it"); one named person plus a meeting with no time (chip "Find times"); a close match to an open matter (chip "Open it").
- One reaction per item and three a day (`board_reactions_per_day`).
- A tap on the chip is `mind.act(item_id)`, which emits an `action` event for the host to run.

**Acceptance:** `tests/board-detector.test.ts`, `tests/mind.test.ts`.

## 7. Detectors

**The mind can** find things worth knowing without a model (`DEFAULT_DETECTORS`, nine):

| Id | Finds |
| :-- | :-- |
| `collisions` | Two events you are attending that overlap in the next 7 days |
| `needs_response` | Invites you have not answered that start within 48 hours |
| `unprepared_meeting` | Meetings with outside guests in the next 24 hours with no agenda or attachments |
| `heavy_day` | A day with six or more hours of meetings, or four or more back to back |
| `waiting_on_you` | Threads where someone wrote to you and has waited two or more working days |
| `waiting_on_them` | Threads where you wrote last and heard nothing for three or more working days |
| `org_sketch` | The people you meet most over four weeks |
| `map_gaps` | People in three or more meetings who are not placed on the map |
| `unlock_queue` | What each unconnected source would add. It never pushes anything |

**Behaviors**

- `mind.scan()` runs the detectors in `config.detectors` (none by default) and sends each finding through the same pipeline as everything else.
- A finding carries its own line, built from evidence, so it counts as computed text for the grounding check.
- A calendar finding is anchored to the calendar widget when the board has one.
- Mail detectors see only subject, people and times.

**Acceptance:** `tests/detectors.test.ts`.

## 8. Learning

**The mind can** get quieter and sharper with use, with no model.

**Behaviors**

- Every outcome (approved, edited, undone, declined, removed, marked wrong, kept, opened, answered) is written to the outcome ledger with the verdict it came from.
- Two dismissals in a row of the same kind of thing make that kind one rung quieter at once (`rung_shift` -1). One "marked wrong" does the same.
- `applyLearning` (weekly, host called) looks at the last 30 days. With at least 8 outcomes for a kind: 60 percent or more unwelcome moves it one rung quieter; 85 percent or more welcome moves it one rung sooner (never above rung 3). One kind changes per run and a kind is locked for 7 days after a change.
- Five unchanged approvals with no undo since earn automatic handling for reversible kinds (`earned`). Never for outward actions.
- `sureReliability` and `calibrationWarning` say when "sure" is no better than "likely".
- `explanationLevel` fades explanations: full for the first two showings, short up to the ninth, then a word.
- `styleFrom` nudges the style profile in steps of 0.05, at most 0.15 per run.
- `proposeWidgetShifts` reads the widget ledger and suggests, for the owner to review and never applied: stop offering a key, drop a tag from a card, add a tag to a card, report a tag nothing matched. See section 14.

**Acceptance:** `tests/learn.test.ts`, `tests/ledgers.test.ts`, `tests/autonomy.test.ts`, `tests/mind.test.ts`, `tests/learn-widgets.test.ts`.

## 9. The journal and undo

**The mind can** take back anything it did. Every delivered move is written to the journal with its inverse transaction, its reason and its sources (ids and labels only, no quotes).

**Behaviors**

- `mind.undo(move_id)` applies only the parts of the inverse that still apply (items the person removed since are skipped), records the outcome as undone, and quiets the case for seven days.
- Jody's undo history is separate from the person's own, so their undo key never reverts Jody by surprise.
- A "That is wrong" gesture on a Jody item removes it and says "Removed. I will flag fewer like this."
- `mind.resolve(ghost_id, accept)` applies or drops a proposal.
- Journal entries last 30 days and follow the 30 day rule when a source is Google data.

**Acceptance:** `tests/mind.test.ts`, `tests/compile.test.ts`.

## 10. The hold queue and the brief

**The mind can** wait for the right moment. A move with a delivery time is stored as `held` (7 days) and released by `tick()`.

**Behaviors**

- Rung 2 rides with the next brief. Rung 3 waits for the next moment the person can be reached (`next_reachable`).
- A validator can also hold a move (M8 private, M11 budgets).
- On release, a move whose case closed meanwhile is dropped and counted as "handled while waiting".
- After rung 2 items land, one line says how many came in. Rung 4 adds a bubble line and rung 5 a notification, both pointing at the item.
- `mind.summary()` gives the day's counts: came in, filtered, already knew, quiet, waiting, reached, on the board quietly, handled while waiting, nudges, model calls, cost.

**Acceptance:** `tests/mind.test.ts`, `tests/lumen.test.ts`.

## 11. Model lanes

**The mind can** use different models for different jobs, and none at all.

**Behaviors**

- Nine lanes are defined as data (`DEFAULT_LANES`): `triage`, `judge`, `judge_escalated`, `scout`, `enrich`, `writer`, `batch_memory`, `weekly_review`, `deep`. The pipeline uses three: `judge`, `judge_escalated` (when the sender is a board member or investor, or the case has more than three signals) and `writer`.
- Every call asks for zero data retention and no data collection (`DEFAULT_PROVIDER`), except the `enrich` lane, which sets `zdr: false`.
- Calls with a schema ask for strict JSON and response healing. `session_id` keeps routing sticky so the prefix cache is reused.
- A failed call falls back to the code judge or a code line. Only the error name is kept.
- Batch lanes throw `batch_lane` on a live call.
- Model ids are not verified against OpenRouter's list. `verifyLanes()` checks them without a key.

**Acceptance:** `tests/openrouter.test.ts`, `tests/prompt.test.ts`, `tests/server.test.ts`.

## 12. Typed asks and hand overs

**The mind can** answer the person directly. `mind.ask(text, item?)` and the `handed_to_jody` gesture both start an instructed move at rung 3. They skip the noise gates and the already knows check.

**Behaviors**

- The writer sees the typed text, the item's words, and the people the org map knows who are named.
- If the answer cannot be grounded, one repair is tried, then "I could not do that from what I can see."
- "Add the hiring widget" is matched by code against the catalog, so it works with no model (section 14).
- Instructed reversible actions run without a tap. Instructed outward actions run only when unambiguous and not to a board member, with a countdown in the host.

**Acceptance:** `tests/mind.test.ts`, `tests/autonomy.test.ts`.

## 13. The simulated day and the scenarios

**The mind can** be run and judged without a real host.

**Behaviors**

- `createSimHost` is an in-memory host. `createLumenDay` runs one invented workday (at least 24 steps) through the real mind with a scripted model, and says so.
- 104 scenario records are executable (90 from `Intelligence3/docs/SCENARIOS.md`, 14 from the Phase I spec): 79 pass, 25 are skipped with a typed reason, 0 fail. Holdout records are kept out of prompts and tuning.

**Acceptance:** `tests/lumen.test.ts`, `tests/scenarios.test.ts`, `tests/smoke.test.ts`.

## 14. The widget catalog (Phase I)

**The mind can** know the widget library, read what each widget on the board shows, and add a widget when it earns its place, without the library ever sitting in a prompt. Spec: `docs/PHASE_I_BOARD_FLUENCY.md`. Everything needs a catalog port; with none the mind behaves as before.

| Feature | What it does | Proved by |
| :-- | :-- | :-- |
| Catalog cards | Each card is checked once per catalog version; a bad or duplicate card is skipped with a trace; a failing port reads as empty; unknown tags are dropped | `tests/catalog.test.ts` (`checkCard`, `createCatalog`) |
| Needs by alias | `gcal` is met by `gcal`, `calendar` or `google`, and likewise for `gmail` and `gdrive` | `tests/catalog.test.ts` (`needMet and missingNeeds`) |
| Reading the board | Each widget on the board is listed with its name, whether it is in view, its digest text and state; up to four lines and about 120 tokens go to the Judge, in view first | `tests/widget-mind.test.ts` (`widgetReadings`, `describeWidgets`) |
| The shortlist | Five cards at most, in a fixed order, from the tags of the moment; left out: a singleton already on the board, a missing connection, a key the person removed, undid or added themselves; 60 cards give the same five twice | `tests/catalog.test.ts` (`shortlistWidgets`, at size), WG-12 |
| Judge choice | The Judge sees "Could add" lines and may answer `widget_new:<key>`; an unknown key is no move and no error | `tests/widget-mind.test.ts` (`judgeRequest`, `parseVerdict`), WG-10 |
| Adding a widget unasked | A renewal case with the pipeline card in the catalog gives one widget near the case, added at once with a note on it (12 words at most, a child of the widget). One undo takes both back and rests the key 30 days | `tests/widget-mind.test.ts`, `tests/widget-moves.test.ts`, WG-1 |
| Asking for a widget | "Add the hiring widget" adds it at once with undo and no note; if it is there it is brought into view; with a missing connection Jody says so | `tests/widget-mind.test.ts`, WG-3, WG-4 |
| Not offered again | A key the person removed, or undid, rests 30 days; a key the person added is never offered; a card that needs a missing connection is not offered | `tests/widget-mind.test.ts`, WG-2, WG-5 |
| The budget | One unasked widget a day (an add counts), and none while a proposal of Jody's is waiting (a widget is no longer one) | `tests/widget-moves.test.ts` (M15), WG-6, WG-14 |
| Refresh shape | A refresh sets only what the card accepts | `tests/widget-moves.test.ts` (M16), WG-8, WG-9 |
| Their widgets stay theirs | Moving or removing the person's own widget is a proposal | `tests/widget-moves.test.ts` (M2), WG-13 |
| Already shown | A fact a fresh widget in view already shows is not restated; a mail row gets a note on the widget | `tests/widget-mind.test.ts`, WG-7 |
| Widget signals | Added by hand, removed, pinned and row opened change later behavior; a pin is never tidied away and is refreshed first | `tests/widget-mind.test.ts`, WG-11, IN-11 |
| Learning | Suggestions to stop offering a key or change a tag, for the owner to review | `tests/learn-widgets.test.ts` |
| Placement | A widget lands beside its anchor item, inside its section, or with a zone anchor at the zone's edge (never inside a planning zone); with a zone anchor and no room near, it lands further out, off screen if it must | `tests/widget-moves.test.ts` (`widgetSpot`) |

**Dashboard:** the `#/catalog` view shows the library, the shortlist for a chosen moment, a typed ask, a button that has Jody add one unasked (the widget and its note appear, with an Undo), and the ledger (`scripts/e2e.mjs`).
