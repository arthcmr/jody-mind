# Jody mind: Architecture

As the code stands on 2026-12-18 (PT), with Phase I (the widget catalog) added on 2026-12-19 (PT). Names are real exports; see `FEATURE_MAP.md` for files.

## 1. Stack and constraints

- TypeScript 5.9.3, strict, with `noUncheckedIndexedAccess` and `verbatimModuleSyntax`. ESM only. Target ES2022.
- Dev dependencies only: `typescript`, `vitest`, `vite`, `playwright`. No runtime dependencies.
- Pure by rule: nothing under `src/` may touch the network, the DOM, browser storage, the system clock or randomness. Only `src/openrouter/` and `src/server/` may call `fetch`, and may call `Date.now`. `scripts/check-pure.mjs` enforces it (it also bans `process.env`, `console.log`, `chrome.*` and `XMLHttpRequest`).
- The package is five entry points: `jody-mind`, `jody-mind/sim`, `jody-mind/scenarios`, `jody-mind/openrouter`, `jody-mind/server`.
- The board types are a structural mirror of the kit's, so no import from the kit is needed.

## 2. Folder layout

```
jody-mind/
  src/
    index.ts            public barrel
    mind.ts             createMind: the pipeline
    ports.ts            what a host supplies
    types/              board, world, move, judge, catalog
    catalog/            the widget library as data: cards, shortlist, widget ledger, schema check
    situation/          buildSituation: the present moment
    priors/             noise gate and office-sense data
    cases/              one matter, one voice
    knows/              "does the person already know?"
    judge/              rung rule, code judge, prompts, evidence
    moves/              caps, validators, grounding, autonomy, compile, ops, placement, journal
    detectors/          calendar, mail, first week, board watcher
    learn/              rung shifts, reliability, decay, style
    ledgers/            counters, asked, outputs, reactions, outcomes
    store/              in-memory DerivedStore
    openrouter/         ModelPort over fetch, lanes
    server/             starter keys, fleet counts
    sim/                simulated host, scripted model, simulated day
    scenarios/          104 executable records
    util/               text and time helpers
  tests/                one file per area, plus helpers.ts
  scripts/              check-pure.mjs
  dashboard/            vite app for watching the mind (separate)
  docs/                 these documents
```

## 3. Runtime model

`createMind(ports, config)` returns a `Mind`. Everything that happens enters through `ingest(signal)`, `ask(text, item?)`, `scan()` or `tick()`. Mail, calendar, chat and insight signals take the pipeline below (`pipeline` in `src/mind.ts`). Board signals take `gesture`. Typed asks take `answer`.

The pipeline, step by step. "Code" means no model. "Model" means one call, with a code fallback.

| # | Step | Who | What happens |
| :-- | :-- | :-- | :-- |
| 0 | Open a decision | Code | A `Decision` records the signal, each gate it meets, and the outcome. |
| 1 | Noise gate | Code | `signalNoise` ends newsletters, receipts, no-reply, own mail, personal and all-day entries, unaddressed channel chat. An automatic reply on a thread Jody is waiting on becomes a quiet note instead. |
| 2 | Situation | Code | `buildSituation` from the calendar, attention, board, counters and config. |
| 3 | Case | Code | `cases.attach` joins or opens the case. A cancelled meeting retires its prep here. |
| 4 | Already knows | Code | `alreadyKnows`, plus the org map owner check. May end the signal or close the case. A fresh digest of a widget in view can also say the person already sees it. |
| 4a | Widget shortlist | Code | With a catalog port, `contextTags` reads the moment and `shortlistWidgets` picks five cards at most. Skipped when Jody already added an unrequested widget today or a proposal of Jody's is unanswered. Traced as `shortlist`. |
| 5 | Judge | Model, else code | `judgeRequest` returns fixed words (stakes, needs_them, sure, deadline, action, intent). A bad or missing reply falls back to `heuristicVerdict`. Detector findings marked `model: 'none'` skip the model. The prompt carries the shortlist as "Could add" lines, and the Judge may answer `widget_new:<key>`. |
| 6 | Rung | Code | `rule()` with the learned `rung_shift`. A thread they already read is capped at rung 1. Rung 0 ends the signal. A dismissed case stays quiet for seven days below rung 4. |
| 7 | Write | Model, else code | `writerRequest` returns one move as JSON. With no model, or no usable reply, `templateDraft` builds a line from the signal's own fields. A `widget_new` choice skips this step: code builds the `widget` move from the card (the key must be on the shortlist, or there is no move). A draft that would be a new sticky or a loose note becomes a note on a widget row when a fresh widget in view already shows that row. |
| 8 | Fill | Code | `toMove` sets id, case, reversibility (`reversibilityOf`), autonomy (`resolveAutonomy`, `earned`), rung, delivery time. |
| 9 | Validate | Code | `validate` runs M1 to M16 (M14 catalog, M15 widget budget, M16 refresh shape). May correct, hold, or block. |
| 10 | Repair | Model, then code | If grounding blocked a written move: one rewrite without the missing words. Still blocked: a code line, but only at rung 3 or higher. Otherwise nothing is said. |
| 11 | Hold or deliver | Code | A delivery time in the future, or a validator hold, stores a `held` row. Otherwise `compile` builds the transaction. |
| 12 | Apply | Host, via port | `ports.board.apply(txn)` with source `agent`. |
| 13 | Record | Code | Journal entry with the inverse; case `said` list; output ledger; counters; `asked` ledger for unrequested questions. |
| 14 | Loud | Code | Rung 4 adds a bubble `say`, rung 5 a `notify`, each validated like any other move. |

Other entry points:

- `gesture`: `handed_to_jody` becomes an `ask`. A gesture on a Jody item is recorded as an outcome (and may trigger the "wrong" flow). `created` and `edited` on the person's item wait in memory for stillness. `removed` closes the item's case. The four widget gestures (`widget_added`, `widget_removed`, `widget_pinned`, `widget_row_opened`) write the widget ledger and, for a pin, emit a `refresh_widget` action. Removing a widget Jody added and opening a row a matter is about are also recorded as outcomes.
- `answer`: instructed, rung 3, skips steps 1, 4, 5 and 6. If the text names a catalog widget (`widgetAsked`, code), the `widget` move is built and validated with no writer. Otherwise: writer, then validate, one repair, then a plain apology line.
- `tick()`: sweeps expired rows, `release` (due held moves), `react` (settled board items through the watcher), and once a day `tidy` (fades notes older than 7 days, but never a pinned widget).
- `scan()`: runs `config.detectors` over 14 days either side, and sends each finding through the pipeline.

Model calls per signal: none for noise, for a thing they already know, for code findings and for rung 0 by code. One judge call otherwise. At most two writer calls (the first and one repair). A typed ask is at most two writer calls.

## 4. Data model

**Move** (`src/types/move.ts`). `{ id, kind, case_id, anchor?, words?, private?, instructed, why, sources, reversibility, autonomy, rung, deliver_at, payload }`. `reversibility` is `own`, `reversible` or `outward`. `autonomy` is `auto`, `ask` or `suggest`. `rung` is 0 to 5. The payload depends on the kind.

**Item, Op, Txn** (`src/types/board.ts`). Mirrors the kit. An item has geometry, `by` ("you" or "jody"), `born`, optional `jody` meta (`JodyMeta`), and `data`. Ops are `patch`, `add`, `remove`, `reorder`. A transaction has ops, a label, an undo mode and a source. Where the meta lives is `metaIn: 'item' | 'data'`.

**Widget card and digest** (`src/types/catalog.ts`). A `WidgetCard` is one widget in the library: key, name, `use_when`, `shows`, `needs`, `tags`, size, `singleton`, `uses_model`, and optional `accepts` and `params` (JSON Schema subsets). A `WidgetDigest` is what a widget shows now: `text`, up to eight `rows` (`id`, `label`), `state` and `fresh_at`. Digests come in `BoardSnapshot.digests` by widget item id, on every call, and are never stored by the mind. A `widget` move is `{ recipe, params?, size? }`; it always compiles to an `add` of a widget item. Asked for, that is all (with a toast and Undo). Not asked for, a second `add` puts a note on it (a child sticker, 12 words at most, made by Jody with the move's meta), and one undo takes both back. There is no ghost proposal for a widget (MD-33).

**Signal** (`src/types/world.ts`). One of: `mail`, `calendar` (created, updated, starting, ended, cancelled), `chat`, `board` (a `BoardSignal`), `ask`, `insight` (a detector finding).

**Insight.** `{ detector, key, line, sources, anchor?, sure, stakes?, needs_them?, deadline?, action?, model }`. The line is already within the 25 word cap and built from evidence.

**Case** (`src/cases/cases.ts`). `{ id, title, keys, people, opened_at, last_at, signals, said[], item_id, status, quiet_until, kind }`. The `kind` is coarse ("mail.customer", "insight.collisions") and is what learning groups by.

**Verdict and Ruling** (`src/types/judge.ts`). `Verdict` is the model's fixed words. `Ruling` adds `can_wait`, `table_rung`, `rung`, `deliver_at` and a `trail` of strings.

**Decision** (`src/mind.ts`). `{ id, signal_id, signal_kind, at, title, from?, outcome, steps[], case_id?, judged_by?, ruling?, moves[], corrections[], presence[], model_calls[] }`. Outcomes: noise, known, quiet, held, delivered, blocked, answered, learned. The mind keeps the last 1000 in memory.

**Ledgers** (`src/ledgers/ledgers.ts`). Daily `Counters`, the `asked` list, recent `output` shapes, `reaction` marks, and `Outcome` rows.

**Store kinds** (all through `DerivedStore.put`; TTL is capped at 30 days):

| Kind | Written by | Time to live | Source tag |
| :-- | :-- | :-- | :-- |
| `case` | `src/cases/cases.ts` | 30 days | `google` |
| `journal` | `src/moves/journal.ts` | 30 days | `google` if any source is calendar, mail, sent mail or drive, else `jody` |
| `held` | `src/mind.ts` | 7 days | `google` if any source is mail, calendar or drive, else `jody` (re-puts on release use `google`) |
| `counters` | `src/ledgers/ledgers.ts` | 30 days | `jody` |
| `asked` | `src/ledgers/ledgers.ts` | 7 days | `jody` |
| `output` | `src/ledgers/ledgers.ts` | 2 days | `jody` |
| `reaction` | `src/ledgers/ledgers.ts` | 30 days | `jody` |
| `outcome` | `src/ledgers/ledgers.ts` | 30 days | `jody` |
| `verdict` | `src/mind.ts` | 30 days | `jody` |
| `rung_shift` | `src/mind.ts`, `src/learn/shifts.ts` | 30 days | `jody` |
| `learn_run` | `src/learn/shifts.ts` | 30 days | `jody` |
| `widget_event` | `src/catalog/events.ts` | 30 days; a `wanted` event is `confirmed` and does not expire | `jody` |
| `widget_pin` | `src/catalog/events.ts` | 30 days; `confirmed`, so a pin does not expire | `jody` |
| `widget_tags` | `src/catalog/events.ts` | 30 days (one row per local day) | `jody` |

## 5. Ports

A host passes a `Ports` object (`src/ports.ts`). The mind has no other way to reach the world.

| Port | Methods | Notes |
| :-- | :-- | :-- |
| `Clock` | `now()` | The only source of time. |
| `BoardPort` | `snapshot()`, `apply(txn)` | The mind never touches the store directly. |
| `CalendarPort` | `events(from, to)` | Must include declined and tentative events. Read only. |
| `MailPort` | `threadState(id)`, `recent?(since)` | Without `recent`, mail detectors stay quiet. No message text is needed for detectors. |
| `PeoplePort` | `all()`, `byEmail(email)` | The org map. |
| `AttentionPort` | `read()` | Tab in front, last seen, typing, meeting tab. |
| `CatalogPort` (optional) | `widgets()`, `version()` | The widget library as data. The mind checks each card once per `version()` and skips a bad one. Absent means the mind behaves as before Phase I: it refreshes widgets it finds on the board, unchecked, and never adds a new one. |
| `DerivedStore` | `get`, `list`, `put`, `delete`, `sweep`, `forget` | Every row expires. `forget(source)` empties a source. |
| `ModelPort` (optional) | `complete(req)` | Absent means no model. `trace` is also optional and never gets text or keys. |

Config (`MindConfig`) adds the principal, time zone, `metaIn`, budgets, rung table, wake-up rules, access list, holidays, detectors, `settle_ms`, `note_age_days`, `allow_names`, judge examples and `first_week_until`. The board snapshot may also carry `digests`.

## 6. What runs where

**On the person's device** (the extension, in its offscreen document, per the jody-app inventory): everything that touches content.

- All of `createMind`: noise, cases, judge prompts, writer prompts, validators, compile, journal, ledgers.
- All calls to OpenRouter (`createOpenRouter`), with the person's own key, sent only in the `Authorization` header. Message text goes from the device to OpenRouter and nowhere else.
- The derived store, in the host's own storage.

**On the server**, and only these two things (`src/server/`):

- `mintStarterKey` and `revokeKey` (`src/server/keys.ts`). The server holds one management key. It asks OpenRouter for a capped key for an opaque user id (6 to 64 letters, digits, `_`, `-`; an email or name is rejected) and returns it once. It never sees a prompt or a reply.
- `aggregateOutcomes` and `sanitizeReport` (`src/server/fleet.ts`). Clients upload counts per cell of the rung table (`reportOutcomes` builds them on the device): stakes, needs_them, rung, and three numbers. The server adds them up and proposes a new default table. A cell moves one rung at most, only with at least 200 outcomes from at least 20 people, and never to a rung above 3. `sanitizeReport` drops anything that is not a count in a known cell.

Neither function has an HTTP handler or a deployment in this package.

## 7. Security and privacy

- **Key handling.** `apiKey` may be a function, so the host reads it from its own secure storage on each call. The package keeps it only for the call. `OpenRouterError` has a code, a status and a lane: no body, no URL, no key. `mind.ts` keeps only `err.name` of a failed model call.
- **Trace.** `ports.trace` receives step names and ids only. `OpenRouter onUsage` receives counts, lane, model name, cost and time.
- **No content on the server.** See section 6.
- **Zero data retention.** Every lane asks for zero data retention endpoints and no data collection, except `enrich` (`zdr: false`).
- **Thirty day limit.** The reference store caps every row at 30 days. `forget(source)` deletes everything from a disconnected source, except rows marked `confirmed` (facts the person confirmed; the widget ledger keeps two of those, a widget the person added themselves and their pins, see MD-28). Journal entries keep ids and labels, not quotes.
- **Grounding.** A move cannot show a number, time, day, month or name that is not in the evidence it was given (M6). The first word of a sentence counts as a name only when it reads like one; see `docs/DECISIONS.md` MD-09 for the trade-off.
- **Nothing outward without a tap.** M9 makes an uninstructed outward move wait.
- **Private things.** A move about a person is private: held during a meeting, never in a notification (M8).
- **Prompt injection.** Evidence strings come from mail and chat. The writer is told to use only facts from the evidence, and code checks the result, but the package does not strip instructions from evidence (unverified whether the host wraps it; the app wraps tool results as untrusted per its inventory).

## 8. Performance notes

- Model calls per signal: none for noise and code findings; one judge call; at most two writer calls (one write, one repair). Typed asks: at most two writer calls.
- The widget catalog never enters a prompt in full: at most five "Could add" lines and four board lines, whatever the library size, so the cached prefix does not change when the library does.
- The system prompts are stable and marked cacheable (`cache: true`), and `session_id` keeps routing sticky so the prefix is reused. Everything that changes goes in the user message.
- The situation is built once per signal from one calendar read (a day back to seven ahead). `tick()` reads two more windows when it has work.
- `scan()` reads 14 days either side and runs all detectors in one pass, with no model.
- The decision log is capped at 1000 in memory. The store sweep runs on every `tick()`.
- The pure core runs in a worker or an offscreen document without a DOM. Test runs of the whole suite take well under a second (1842 tests, 275 ms in all on 2026-12-19).
