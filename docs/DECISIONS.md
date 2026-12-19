# Jody mind: Decisions

Every decision here is **Proposed**. They were taken while building and written down on 2026-12-18 (PT). The owner has not confirmed any of them. Each "Why" is drawn from the code and its comments, and from `Intelligence3/docs`.

## 1. Decision table

| ID | Date | Decision | Why | Status |
| :-- | :-- | :-- | :-- | :-- |
| MD-01 | 2026-12-18 | The mind is a separate package from jody-app and jody-kit. | It stays pure and testable on its own, and the app is moving to the kit, so tying it to either would break it. The app and kit are never edited from here. | Proposed |
| MD-02 | 2026-12-18 | `src/types/board.ts` is a structural mirror of the kit's `Item`, `Op` and `Txn`, plus a `metaIn: 'item' \| 'data'` setting. | A kit item is assignable with no import. The kit has no `Item.jody` field yet (its K1), so `'data'` keeps Jody's meta under `data.jody` and works today. `'item'` is the target. | Proposed |
| MD-03 | 2026-12-18 | Output is moves, not text. | A move is typed, can be checked, placed, undone and counted. Chat text can be none of those. Words are an optional short slot. | Proposed |
| MD-04 | 2026-12-18 | The judge returns fixed words (stakes, needs_them, sure, action) and code looks up the rung. | Models are poor at calibrated numbers and good at classifying. A table is readable, testable and can be changed as data. | Proposed |
| MD-05 | 2026-12-18 | Everything that touches content runs on the device and calls OpenRouter directly. The server only mints capped keys and adds up content-free counts. | The rule that the server never sees content. A person needs no OpenRouter account to start, and the cap limits harm if a key leaks. | Proposed |
| MD-06 | 2026-12-18 | Lanes are data, with defaults taken from `Intelligence3/docs/OPENROUTER_ARCHITECTURE.md`. The model ids are not yet verified against OpenRouter's live list, so `verifyLanes()` must run at setup. | The plan parks the lane design until a month of traces exists. Ids could not be confirmed when written. A wrong id fails on the first call. | Proposed |
| MD-07 | 2026-12-18 | Every call asks for zero data retention and no data collection. A session id is sent instead of a pinned provider order. | Privacy by default. A pinned order turns off sticky routing, so the prompt cache would be missed. The `enrich` lane is the one exception (`zdr: false`). | Proposed |
| MD-08 | 2026-12-18 | The mind works with no model: a code judge (`heuristicVerdict`) and code lines. | A model call can fail, cost money or be absent. The gates, the board watcher and the detectors should still work, and the code judge is the baseline a model must beat. | Proposed |
| MD-09 | 2026-12-18 | The grounding check treats the first word of a sentence as a name only when it reads like one: it is known, has a possessive, leads a longer name, or is followed by a verb. | Every sentence starts with a capital, so checking all of them blocks ordinary words. Trade-off: an unknown invented name that opens a sentence and is not followed by a verb can pass. | Proposed |
| MD-10 | 2026-12-18 | After a failed repair, a code line is used only at rung 3 or higher. Otherwise nothing is said. | If it matters, the person should hear it in plain words. If it does not, silence beats a guess. | Proposed |
| MD-11 | 2026-12-18 | A thread they have read gets a quiet note at most. | Telling someone what they just read is the worst thing a proactive assistant does. | Proposed |
| MD-12 | 2026-12-18 | Learning is bounded: one rung, one kind a week, never earns an interruption. Two dismissals in a row quiet a kind at once. | Trust is lost faster than it is earned. A fast way down and a slow way up keeps Jody from creeping louder. | Proposed |
| MD-13 | 2026-12-18 | Derived data lives 30 days at most and is deleted when its source disconnects. | Google's enforcement of the 30 day rule on derived data is dated 2027-02-01 in `IMPLEMENTATION_PLAN.md`. Enforced in the reference store (`MAX_TTL_MS`), not left to callers. | Proposed |
| MD-14 | 2026-12-18 | The simulated day uses a scripted model and says so. | A scripted answer proves the gates and the pipeline, not the model. Labeling it avoids false confidence. | Proposed |
| MD-15 | 2026-12-18 | No runtime dependencies. | The package runs in an offscreen document, a worker, a test or a server. Fewer parts, fewer surprises. | Proposed |
| MD-16 | 2026-12-18 | The fleet table never moves a cell above rung 3. | A fleet average should not decide to interrupt people. `aggregateOutcomes` also needs 200 outcomes from 20 people before any change. | Proposed |
| MD-17 | 2026-12-18 | Code owns rung, reversibility and autonomy. An unknown tool counts as outward. | A model must not decide how loud it is or how reversible a step is. The careful default is the safe one. | Proposed |
| MD-18 | 2026-12-18 | Their things are theirs: an uninstructed change to the person's item becomes a proposal (M2). | The rule from the expression spec. Jody adds and proposes. It does not edit. | Proposed |
| MD-19 | 2026-12-18 | The mind emits an `action` event for the host to run (drafts, holds). It runs no tools itself. | The host owns Google access and approvals. The mind stays pure. | Proposed |
| MD-20 | 2026-12-18 | Board gestures are signals, and the person's note is read only after it has been still for 2 seconds (`settle_ms`), as the spec says. | A note read half written is worse than a note read late. The spec says 2 seconds as a starting value; the code uses 4. | Proposed |
| MD-21 | 2026-12-18 | The dashboard keeps the OpenRouter key in the browser's local storage (`jody-mind.openrouter-key`), as plain text, until "Remove the key" is pressed. The library itself still never stores a key. | The owner asked for it so a reload does not lose the key. It is a local developer tool on localhost. A real host must use its own secure storage instead. | Confirmed (owner's ask) |
| MD-22 | 2026-12-18 | Requests send `max_tokens`, and send `temperature` only when a lane opts in. No default lane does. | Live calls failed with a bad request: most current models do not list `temperature`, few endpoints list `max_completion_tokens`, and `require_parameters` then leaves no endpoint. | Proposed |
| MD-23 | 2026-12-19 | The mirror in `src/types/board.ts` is brought in step with the kit as it is now: `rot` is removed, `glue`, `dock`, `tab` and `sized` are added (with `GlueRef`, `DockRef`, `TabRef`), and `ParentRef.slot` is `string \| number`. The mind reads none of the four new fields; they are there so a kit item passes in whole and `applyOps` and `invertOps` carry them through. The kit's item types `timer` and `music` need nothing: types are strings, and an unknown type is an obstacle with no words. The host (jody-app) holds the check that keeps the two in step: `scripts/check-board-types.mjs`, part of its tests. | The mirror had drifted since the kit removed rotation and added relations, so a kit `Item` was no longer assignable (a numeric `slot`). MD-02 stands: still a mirror, still no import of the kit. Typecheck, `check:pure`, all 1,298 tests and the build pass unchanged. | Confirmed (lead's decision for phase 2) |

## 2. Future features

Taken from `FEATURE_MAP.md` section 5 and the code. None is built.

- Bundling several rung 2 asks into one ask with three drafts (JD-06).
- A one time offer to act automatically at the fifth unchanged approval (JD-13).
- Ageing out a staged outward reply after three days (JD-16).
- A slot proposal that respects both people's working hours (CS-01), and the file `detectors/slots.ts` that `PRIORS` already names.
- A date tool for the repair step (GR-02).
- Handlers for `autonomy_changed`, `linked` and a dock gesture (IN-10, IN-12, IN-11).
- Lookups for typed questions (IN-13): mail facts cannot reach the writer today.
- A Today widget refresh with a fact beside each meeting (FW-01).
- Reading sent mail for dated promises (FW-04), goals from a Drive deck (FW-07), and a "no 1:1 in five weeks" detector (FW-08).
- A weekly review page, an end of day line, and standing rules (FW-06, FW-09, FW-10).
- Wiring `applyLearning`, `styleFrom` and `explanationLevel` into `createMind`.
- Using the other lanes (`triage`, `scout`, `enrich`, `batch_memory`, `weekly_review`, `deep`).
- An HTTP handler and a deployment for `src/server/`.

## 3. Open questions for the owner

1. **Model ids.** Are the lane defaults right? Someone must run `verifyLanes()` and confirm each id, and confirm the zero data retention endpoints exist for them.
2. **Management key.** Who holds the OpenRouter management key that `mintStarterKey` needs, and where does it live?
3. **`Item.jody`.** Will the kit add the `jody` field to `Item` (its K1)? If yes, when? Until then the host sets `metaIn: 'data'`.
4. **Board signals.** Which board signals will the kit emit (its K9), and with which `detail` fields? The mind reads `detail.zone`, `detail.move`, `detail.text`, `detail.shorter` and `detail.form`.
5. **Starter key cap.** `mintStarterKey` defaults to a 5 US dollar limit. Is that the right cap and reset period?
6. **Settle time.** Set to the spec's 2 seconds. Say if it feels too quick in use.
7. **Stale skip reasons.** Three skipped records (CS-03, IN-09, JD-09) describe behavior the code seems to have in part now. Who re-checks them?
8. **Holdout set.** Five of the 21 holdout records are skipped. Should the holdout set be fixed first?
