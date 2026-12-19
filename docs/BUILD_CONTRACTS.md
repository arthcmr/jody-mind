# Jody mind: Build contracts

The shared modules every worker must reuse and not reimplement. They are frozen: change one only with the lead's approval, and update `FEATURE_MAP.md` and the tests in the same change. Signatures were read from the code on 2026-12-18 (PT); sections 14 and the Phase I changes in 3, 5, 6, 9, 10 and 12 on 2026-12-19 (PT).

## 1. Ids

`newId(prefix): string` in `src/util/text.ts`. Sequential per process (`it_1`, `mv_a`), so runs repeat exactly. `resetIds()` sets the counter to zero for tests and `createLumenDay`. Never use `Math.random`, `crypto.randomUUID` or a timestamp as an id inside `src/`. A host may pass its own ids only where an API accepts them (for example a signal's `id`).

## 2. Time

In `src/util/time.ts`:

- `MIN`, `HOUR`, `DAY` (milliseconds).
- `local(at, tz)` returns `{ y, m, d, hh, mm, weekday, date, minutes }` through `Intl` in the given zone. Never read wall clock time from the host's locale.
- `nextLocalTime(at, tz, 'HH:MM', skip?)`: the next time the wall clock reads that, strictly after `at`, with a daylight saving correction.
- `clock12(at, tz)` gives "3:00 pm"; `dayLabel(at, now, tz)` gives "today", "tomorrow", "yesterday" or a three letter day.
- `hm('08:30')` gives minutes; `overlaps(a, b)` for `{ start, end }`.

Time comes from the `Clock` port or a `now` argument. `Date.now()` is allowed only in `src/openrouter/` and `src/server/`.

## 3. Caps

`CAPS` in `src/moves/caps.ts`: `word` 1, `note` 12, `line` 25, `question` 15, `option` 3, `prose` 40, `list_min` 3, `list_max` 5, `list_item` 12, `why` 12, `quote` 20, `surface` 40, `widgets_unrequested_day` 1. Helpers: `formCap(form)`, `ownWords(move)`, `wordsCapFor(move)`. Use `wordCount` and `truncateWords(text, max)` from `src/util/text.ts` to count and trim. Do not write a second word counter.

## 4. Applying and inverting ops

In `src/moves/ops.ts`:

- `applyOps(board, ops): BoardSnapshot`. Pure: returns a new snapshot. `patch.set` merges fields; `patch.data` merges into `data`; a key set to `undefined` is removed. An `add` of an existing id and a `remove` or `patch` of a missing id are skipped.
- `invertOps(before, ops): Op[]`. The ops that undo `ops` when applied to the board that results.
- `agentTxn(ops, label): Txn` (source `agent`, undo `step`) and `sameBoard(a, b)`.

These are the reference semantics the kit's store should follow. Any code that needs the board after a change uses `applyOps`, not a hand written copy.

## 5. Compile

`compile(move, board, { now, metaIn?, toast_ms?, card? }): Compiled` in `src/moves/compile.ts`. Returns `{ move, txn, inverse, presence, created }`. Placement helpers `freeSpot`, `beside`, `zoneRect`, `inView`, `widgetSpot` and `SIZE` are in `src/moves/placement.ts`. A new widget's spot is `widgetSpot`; do not place one with `freeSpot` alone. `anchorItem(anchor, board)` finds an anchor's item. `metaOf(item)` reads Jody's meta from the item or from `data.jody`. `resolveProposal(board, ghostId, accept, metaIn)` gives the ops for Accept or Decline of a `propose` ghost (a widget move makes none). A `widget` move compiles to the widget plus, when not asked for, a child note. Do not build board items by hand anywhere else.

## 6. Validate

`validate(move, ctx): { move | null, corrections, held, missing? }` in `src/moves/validate.ts`, with `ctx = { board, situation, budgets, offered, case_item?, evidence, widgets? }` (`widgets` is `WidgetRules`: `card(key)`, `shortlist`, `proposed_today`; absent with no catalog). The result may carry `until`, a time a validator holds the move to. It owns M1 to M16. `shownText(move)` lists every string a person will read on a move. A new rule goes into `validate`, with a test in `tests/validate.test.ts` and a row in `docs/FEATURES.md` section 2. Nothing else may block or rewrite a move.

## 7. Grounding

`checkGrounding(text, { evidence, computed?, allow?, names? }): { ok, missing, checked }` in `src/moves/grounding.ts`. `extract(text, known)` returns the checkable tokens. Strings that code computed (a day label, a time, a detector line) go in `computed`. Names that are always fine (the principal, products) go in `allow`. Names Jody knows from the org map go in `names`. Do not write another check for numbers, dates or names.

## 8. Autonomy

`reversibilityOf({ tool, args? })`, `resolveAutonomy(input)` and `earned(history, needed = 5)` in `src/moves/autonomy.ts`. Unknown tools are `outward`. A model never sets these fields.

## 9. Types and ports

`src/types/*.ts` and `src/ports.ts` are the contract with every host. Add a field only as optional, and add it to `docs/INTEGRATION.md` in the same change. Ports are `Clock`, `BoardPort`, `CalendarPort`, `MailPort`, `PeoplePort`, `AttentionPort`, `CatalogPort`, `DerivedStore`, `ModelPort`, and `Ports` (with optional `catalog`, `model` and `trace`). `WidgetCard`, `WidgetDigest` and the tag lists are in `src/types/catalog.ts`.

## 10. The simulated host

`createSimHost(options)` in `src/sim/host.ts` returns `{ ports, clock, board(), userApply(ops), txns, events, threads, people, attention, traces, setModel, setDigest, setCatalog }`. Options `catalog` and `digests` give it a widget library and what widgets show. For widget tests use `SIM_CATALOG`, `SIM_EXTRA_CARDS` and `syntheticCatalog(n)` from `src/sim/catalog.ts`. Use it for every test that needs a host. `userApply` changes the board as the person would (no agent transaction). `createScriptedModel(script, { name?, calls? })` answers by request tag (`<signal id>:judge`, `<signal id>:write`); a tag with no script throws `NoScript` and the mind falls back to code. `SIM_ZONES` and `SIM_VIEW` give the geometry. Tests build their data with helpers in `tests/helpers.ts`; scenario records use the kit in `src/scenarios/types.ts` (`checks()`, `pt()`, `PEOPLE`).

## 11. The detector contract

A detector is `{ id, about, run(ctx): Insight[] }` (`src/detectors/types.ts`). Rules:

1. Pure and synchronous. No model, no network, no clock but `ctx.now`.
2. `ctx` has `now`, `tz`, `self`, `working_hours`, `events`, `threads`, `people`, `board`. Nothing else.
3. Read subject, people and times only. Never message text. Skip personal calendar entries.
4. Each `Insight` has a stable `key` (the same finding is the same case), a `line` of at most 25 words built only from evidence, `sources` with plain labels, a `sure` level, and `model: 'none'` when no model is needed.
5. A finding does not decide how loud it is. It may suggest `stakes`, `needs_them`, `deadline` and an `action` chip. The rung rule decides.
6. Add it to `DEFAULT_DETECTORS` in `src/detectors/index.ts`, and add its row to `FEATURE_MAP.md` and `docs/FEATURES.md` section 7.

The board watcher (`watchItem`) follows the same rules but takes one item.

## 12. Store kinds

The kinds and their time to live are listed in `docs/ARCHITECTURE.md` section 4 and `FEATURE_MAP.md` section 2: `case`, `journal`, `held`, `counters`, `asked`, `output`, `reaction`, `outcome`, `verdict`, `rung_shift`, `learn_run`, `widget_event`, `widget_pin`, `widget_tags`. Rules:

- Every `put` has a `ttl_ms` of at most 30 days and a `source`.
- Use `source: 'google'` for anything derived from Google data, so `forget('google')` deletes it. Use `'jody'` otherwise.
- Store ids and counts, not message text, where you can. The `asked` ledger keeps question text for 7 days. The `held` kind keeps the move and its evidence for up to 7 days.
- A new kind needs a row in those two tables and a test that `forget` removes it. (The three widget kinds have no such test, and `widget_pin` and the `wanted` rows of `widget_event` are `confirmed`, so `forget` skips them on purpose: MD-28.)
- Read and write through the owning module (`createCases`, `createLedgers`, `createJournal`, `createWidgetLedger`), not by raw `store.put` from elsewhere. (`src/mind.ts` writes `held`, `verdict` and `rung_shift` directly today.)

## 13. The model request

`ModelRequest` has `lane`, `system`, `messages`, `schema?`, `max_tokens?`, `temperature?`, `session_id?`, `cache?`, `signal?` and `tag?`. The `tag` is a signal or case id, never content. Keep the system text stable so it caches, and put everything that changes in the user message. Parse replies defensively: a bad reply is no reply (`parseVerdict`, `parseDraft`).

## 14. Widgets and the catalog

Frozen helpers from Phase I. Reuse them.

- **Checking data against a schema.** `fit(value, schema)` in `src/catalog/schema.ts` returns `{ ok, value, dropped, errors }` for the subset of JSON Schema that cards use, and drops unknown keys. Do not add a schema library (rule 10) and do not write a second checker.
- **Reading cards.** `checkCard(raw)` and `createCatalog(port, trace?)` in `src/catalog/catalog.ts`. The mind never reads `CatalogPort` directly; it reads the `Catalog` wrapper, which caches on `version()` and skips bad cards. `WIDGET_LIMITS` holds the starting values (five candidates, 30 minute digest staleness, 30 day memory).
- **Connections.** `needMet(need, connected)` and `missingNeeds(card, connected)` own the alias table (`gcal`, `gmail`, `gdrive`). Never compare a card's `needs` to `access.connected` by hand.
- **Which widgets are on the board.** `recipeKeyOf(item)` and `widgetKeysOn(board)`. A widget's recipe may be a key or an object with a key.
- **Trusting a digest.** `digestFresh(digest, now)`: state `ok` and fetched within 30 minutes. `rowShowing(board, situation, ids)` and `sourceIds(signal)` in `src/knows/alreadyKnows.ts` find the row of a widget in view that already shows a signal.
- **Reading the board for the prompt.** `widgetReadings(board, { catalog?, connected? })` and `describeWidgets(widgets)` in `src/situation/build.ts`.
- **Choosing cards.** `shortlistWidgets`, `contextTags`, `describeShortlist` and `widgetAsked` in `src/catalog/shortlist.ts`. The tag vocabulary is `WIDGET_TAGS` in `src/types/catalog.ts`.
- **What happened to a widget.** `createWidgetLedger(store, tz)` in `src/catalog/events.ts`: events, pins, blocked keys, unrequested adds today (`proposedToday`, from the event `proposed`), tag counts. Do not write widget rows with a raw `store.put`.
- **Learning from it.** `proposeWidgetShifts({ events, catalog, tagCounts, now })` in `src/learn/widgets.ts`. Pure; it returns suggestions and applies nothing.
- **Where a widget goes.** `widgetSpot(board, size, anchor)` in `src/moves/placement.ts`.
