# Jody mind: Features

What the mind does, feature by feature, as it is in the code on 2026-12-18 (PT). Each feature ends with the test file that proves it. File and export names are in `FEATURE_MAP.md`.

## 1. Moves

**The mind can** turn anything that happens into one typed change on the board. A move has a kind, an anchor (where it lands), optional words, a reason (`why`, 12 words at most), sources, and fields that code sets: reversibility, autonomy, rung and delivery time.

**The 13 kinds** (`MoveKind` in `src/types/move.ts`). The judge may pick the first 12. `retire` is housekeeping and is chosen only by code.

| Kind | What it does on the board |
| :-- | :-- |
| `none` | Nothing. The common right answer. |
| `act` | Applies ops directly. Used for what the person told Jody to do, and for Jody's own housekeeping. |
| `note` | A small sticker on an existing item, 12 words at most. |
| `place` | A new sticky in a zone, 12 words at most. |
| `refresh` | Updates a card or widget in place (`data.ai`). |
| `ask` | One closed question with two or three short options. The first is the recommended one. |
| `prepare` | Work done for the person: a task with a result card (email, schedule, options, plan, delegate, summary, answer). The last step stays theirs. |
| `propose` | A ghost of a change to something of theirs, with Accept and Decline. Expires after 7 days. |
| `gather` | Links items that belong together. Only Jody's own items move. |
| `page` | A longer document, in Jody's folder. |
| `say` | One line in Jody's bubble, with chips for items. |
| `notify` | A notification that opens an item. |
| `retire` | Fades Jody's own item, then removes it on the next pass. |

**Behaviors**

- `compile` (`src/moves/compile.ts`) turns a move into one agent transaction plus the inverse transaction and a `Presence` (cursor, glide, toast, dock count, bubble).
- Placement is by code (`src/moves/placement.ts`): next to the anchor item, or the first free slot of a zone. Nothing is covered.
- Everything off screen adds to a count (`off_screen`) instead of moving the cursor.
- An automatic `act`, or an automatic move that is not purely Jody's own (reversibility other than `own`), gets an Undo toast (8 seconds by default, `toast_ms`).

**Acceptance:** `tests/compile.test.ts`, `tests/ops.test.ts`.

## 2. Validators M1 to M13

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

**Acceptance:** `tests/validate.test.ts`, `tests/grounding.test.ts`.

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
- The owner of the matter is on the thread and the person is only copied: nothing.
- They read the thread within a day and were not asked directly: at most a quiet note.

**Acceptance:** `tests/knows.test.ts`, `tests/mind.test.ts`.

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

**Acceptance:** `tests/learn.test.ts`, `tests/ledgers.test.ts`, `tests/autonomy.test.ts`, `tests/mind.test.ts`.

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
- Instructed reversible actions run without a tap. Instructed outward actions run only when unambiguous and not to a board member, with a countdown in the host.

**Acceptance:** `tests/mind.test.ts`, `tests/autonomy.test.ts`.

## 13. The simulated day and the scenarios

**The mind can** be run and judged without a real host.

**Behaviors**

- `createSimHost` is an in-memory host. `createLumenDay` runs one invented workday (at least 24 steps) through the real mind with a scripted model, and says so.
- 90 scenario records from `Intelligence3/docs/SCENARIOS.md` are executable: 64 pass, 26 are skipped with a typed reason, 0 fail. Holdout records are kept out of prompts and tuning.

**Acceptance:** `tests/lumen.test.ts`, `tests/scenarios.test.ts`, `tests/smoke.test.ts`.
