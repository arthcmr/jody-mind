# Jody mind: Integration

How jody-mind plugs into jody-app. Written 2026-12-18 (PT) as a plan, before any host existed; section 0 and the second half of section 10 were added on 2026-12-19 (PT), when jody-app wired it in behind its `mind.on` switch. The widget rows of section 0 and the Phase I table at the end of section 10 were added later the same day (PT), after Phase I was built here and jody-app added its `mind.widgets` switch.

Sources: `Intelligence3/docs/inventory/jody-app.md` and `jody-kit.md` (cited as "the inventory"), `Intelligence3/docs/EXPRESSION_LAYER_SPEC.md`, and, where marked, a read only look at `jody-app/shared/google/gcal.js`. Anything the inventory does not confirm is marked "(unverified)". All app paths are relative to `jody-app/` and all kit paths to `jody-kit/`.

## 0. Status: wired into jody-app on 2026-12-19 (PT), behind a switch

jody-app now hosts this package behind its `mind.on` switch (off by default). The record is in jody-app: `docs/DECISIONS.md` D-130 to D-139, `docs/ARCHITECTURE.md` section 4a, `docs/SECURITY.md` section 6a. Sections 1 to 9 and 11 to 13 below were written before that and describe the plan; this section says what was built. App paths are relative to `jody-app/`.

| Port or hook | Built in the app | State |
| :-- | :-- | :-- |
| Where it runs | `extension/src/offscreen/mind.js` loads `extension/src/mind/host.js` (`createMindHost`) with a dynamic import on first use | Wired |
| Clock | `Date.now` in the host | Wired |
| BoardPort | `extension/src/mind/boardPort.js`: a mirror of the stored records, read through the kit's legacy codec and `shape.js`; `apply` clamps, converts and delivers one transaction to the app's store (the tab in front) or to IndexedDB (no tab) | Wired, with the limits in section 10 |
| CalendarPort | `calendarPort.js` over `gcal.listEvents` | Partial (gap 1) |
| MailPort | `mailPort.js` over `gmail.listRecent` and `gmail.getThread` | `threadState` complete; `recent` partial (gap 9) |
| PeoplePort | `peoplePort.js`: the person only | Gap 10 |
| AttentionPort | `attentionPort.js`, fed by the new tab | Partial (gap 11) |
| DerivedStore | `derivedStore.js`: its own IndexedDB database, 30 day ceiling, `forget(source)` on Google disconnect | Wired (gap 6 closed) |
| ModelPort | `modelPort.js`: `createOpenRouter({ apiKey: fn, onUsage })`, the app's key store, usage rows and daily cap; absent with no OpenRouter key | Wired; `verifyLanes()` not run yet |
| `tick()` | the worker's one-minute alarm | Wired |
| `scan()` | every 30 minutes from the host | Wired |
| Mail and calendar signals | the host polls every 5 minutes and feeds what is new (`created`, `starting`, new mail) | Partial: no `updated`, `cancelled` or `ended` (gap 1) |
| Board signals | the new tab diffs its store: `created`, `edited`, `removed`, `answered`; with `mind.widgets` on also `widget_added`, `widget_removed`, `widget_pinned`, `widget_row_opened` | Partial (gap 2 closed for these; the rest of section 11 is not sent; pin has no control in the app yet, and only three renderers pass a row id) |
| `resolve`, `undo` | `mind.resolve` from the proposal's answer; `mind.undo` when the app's own undo takes a move back | Wired |
| Outcomes | accepted, declined, undone, removed, answered through the mind; `ignored` written by the host to `mind.ledgers` when a proposal runs out | Wired |
| `presence` | the bubble line and the notification are played | Partial: no cursor, glide, undo toast or off-screen count |
| `action` | never run; counted | Gap 3 |
| `ask()` and `handed_to_jody` | not called: typed asks still go to the app's runtime | Not wired. So the typed "add the X widget" path (`widgetAsked`) cannot be reached in the app |
| Widget catalog (Phase I) | `extension/src/mind/catalogPort.js`: a `CatalogPort` built from the active harness bundle, behind the app's switch `mind.widgets` (app decision D-140), on by default inside `mind.on`. The ten stock recipes have interim starting copy (`use_when`, `shows`) and tags in the adapter until the recipes carry `use_when`, `shows` and `tags` themselves; the app's recipe schema and the kit's recipe type now allow those optional fields | Wired behind `mind.widgets` |
| Widget digests | `extension/src/mind/digest.js`: one digest per renderer from `widget_data`, put in `snapshot().digests` | Wired behind `mind.widgets`; computed in the app, not the kit (H4 as written) |
| Widget creation | `apply` creates the widget for an `add` of type `widget`: a record like the app's own `addWidget`, then the app's refresh. Since 2026-12-19 (MD-33) an unasked widget also arrives with an `add` of a child note sticker (`parent: { id: <widget> }`) in the same transaction. Whether `apply` handles a child sticker on a widget was not checked here | Wired behind `mind.widgets` (the note is unchecked) |
| `refresh_widget` action | the host refreshes the widget named in the `action` event (the mind emits it when a widget is pinned) | Wired behind `mind.widgets` |
| `first_week_until` | not passed by the app, so the `first_week` tag never reaches the shortlist | Gap |
| `applyLearning` | runs inside `tick()` once a day, as the package already does | Wired |

The host does not trust the package's autonomy: every transaction passes the app's own "writes ask first" check (`extension/src/mind/clamp.js`) before it touches the board, and what must ask is shown as a proposal built by the host.

## 1. Where it plugs in

The inventory says all agent runs happen in the extension's offscreen document (`extension/src/offscreen/runs.js`), and that provider keys are decrypted only there. That is where `createMind` should live. The newtab page owns the board and sends gestures. The worker owns the alarm tick (`extension/src/worker/scheduler.js`, one `jody-tick` alarm a minute). The mind's `tick()` can be driven from that alarm. (How the newtab, worker and offscreen talk is the app's bus; the exact message names for a mind are not defined yet.)

## 2. Clock

The host supplies `{ now(): number }`. Map: `Date.now()` in the offscreen document. No app module is needed. Tests use `createSimHost().clock`.

## 3. BoardPort

The host supplies `snapshot(): BoardSnapshot` and `apply(txn: Txn): void`.

- Today the board lives in `board_items` and `widgets` (stores in the inventory's section 4), written through `extension/src/newtab/store/board.js`. The inventory notes no single TypeScript type exists. Items are plain records with string `type` values.
- The target is the kit's board store. The kit's `MemoryBoardStore.applyExternal(ops)` (`src/board/core/model/store.ts:189`) applies changes with no undo record. `Txn.source: 'agent'` and `Item.by: 'jody'` already exist in the kit.
- The mind's `BoardSnapshot` needs `items`, `order`, and ideally `view` (what is on screen), `zones` (rectangles for To sort, Now, Later, Delegate, Eliminate) and `widgets` (item id by recipe key, for example `calendar` and `brief`). The inventory says the kit has a codec for app records (`src/board/compat`). Whether it produces zones and widget ids is unverified.
- The app's tool schema and the UI disagree on lane names (inventory gap 2: `now, next, later` versus `now, later, delegate, eliminate`). The mind uses `to_sort, now, later, delegate, eliminate`, which is what the plan's step 0.5 wants.
- `apply` must route to the store with source `agent`, and record the inverse in an agent journal separate from the person's undo (kit K4).

## 4. CalendarPort

The host supplies `events(from, to): Promise<CalEvent[]>`, including declined and tentative events.

- App module: `shared/google/gcal.js` (`normalizeEvent`, and the client's event listing). The inventory confirms the client is read only with incremental scopes (D-76) and that real Google round trips are unverified.
- The mapping needs fields the app drops today. See section 10 for the full list.

## 5. MailPort

The host supplies `threadState(thread_id)` and, optionally, `recent(since)`.

- App module: `shared/google/gmail.js` (`createGmail`: `searchThreads`, `listRecent`, `getThread`, `listLabels`). The inventory lists the Gmail tools as `search`, `list_recent`, `get_thread`, `list_labels`, and says there is no send or draft tool in v1.
- `threadState` needs: whether any message is UNREAD (from `labels`), whether the last message is from the person (`SENT` label), the time of their latest sent message, whether someone else replied after a time, and the participants. `normalizeThread` carries labels and people (read from a quick look at the file; the exact fields for `others_replied_after` are unverified).
- `recent` should return `ThreadSummary` rows (subject, people, last sender, times, unread, whether the person is in To, bulk). `isBulk` exists in `gmail.js`. The mind's mail detectors never need message text.
- Scope: whether `gmail.readonly` or a narrower scope is requested per widget is unverified. The inventory notes Google's verification of the restricted Gmail scope is a separate task (plan step 0.11).

## 6. PeoplePort

The host supplies `all(): Person[]` and `byEmail(email)`. A `Person` has `role` (self, report, board, customer, investor, peer, vendor, unknown), optional `owns` areas, `org` and `confirmed`.

- App module: the org map. The inventory names the `org_records` store, `extension/src/newtab/org/OrgPanel.jsx` and `extension/src/worker/org.js`. Whether org records carry a role from the mind's list and an `owns` list is unverified. The `role` field seen in `worker/org.js` is org membership (owner), not a relationship to the person.
- Until roles exist, people can be returned with role `unknown`. The mind then treats every sender as low stakes.
- The first week detector `map_gaps` is built to fill this map by asking.

## 7. AttentionPort

The host supplies `read(): Attention`: `tab_in_front`, `last_seen_at`, `typing_to_jody`, `meeting_tab_in_front`, and optionally `front_since`.

- App module: none confirmed by the inventory. The new tab page owns visibility and the Jody bar (`extension/src/newtab/dock/Dock.jsx`) owns typing (unverified). The `tabs` permission is in the manifest, used only for open tabs and recording. `meeting_tab_in_front` would need that (unverified, and a privacy decision for the owner).
- A safe start: report `tab_in_front` from the page visibility, `typing_to_jody` from the bar, and `meeting_tab_in_front: false`.

## 8. DerivedStore

The host supplies a key value store with `get`, `list`, `put` (with `ttl_ms`, `source`, `confirmed`), `delete`, `sweep` and `forget`.

- App module: the inventory lists IndexedDB stores in `shared/data` (`stores.js`, `index.js`). None is described as having a time to live or a source tag. A grep of `shared/data/stores.js` for `ttl` and `expires` found nothing, so a new store is needed (unverified that none exists).
- Contract to keep: every row expires within 30 days; `forget('google')` runs when the person disconnects Google; rows marked `confirmed` stay. `createDerivedStore` in `src/store/derived.ts` is the reference.
- Do not sync this store to other devices or the server. It holds derived content (case titles, held moves).

## 9. ModelPort

The host passes `createOpenRouter({ apiKey })` from `jody-mind/openrouter`.

- App module it replaces for the mind: `shared/models/providers.js` and `router.js`. The inventory says OpenRouter is already first in the app's router order and keys are the person's own, sealed with WebCrypto in the `keys` store and decrypted only in the offscreen document.
- Pass `apiKey` as a function that reads and decrypts the key on each call, so the package never holds it longer than a call.
- Budget: the app tracks spend in its `usage` store with a daily cap of 2 dollars. Wire `createOpenRouter({ onUsage })` into that store so the mind's spend counts toward it.
- Run `verifyLanes()` once at setup.

## 10. Gaps in the host today

**From the app (`jody-app`):**

1. **The calendar normalizer drops fields the mind needs.** In `shared/google/gcal.js`: `normalizeEvent` strips the `self` flag from attendees before returning them (the attendee map removes `self`). The event request asks for a fixed field list (`fields: ...items(id,summary,description,location,start,end,status,attendees,organizer,creator,hangoutLink,conferenceData,attachments,htmlLink)`), which has no event type, no recurring event id and no updated time. `creator` is requested but only `organizer_self` is passed on. The listing also filters out cancelled events (`e.status !== 'cancelled'`) and declined events (`!e.declined`). The mind needs the self flag (to know the person's own response), event type (focus, out of office, working location), recurring id (to key a case on the series), creator and updated time (to know the person made or changed it), and cancelled and declined events (to retire prep, and to avoid false collisions). This was confirmed by reading `gcal.js` on 2026-12-18; it is not in the inventory.
2. **No operation log on the board.** The inventory says the data layer has an op log for sync (`op_log` store) but gives no hook for local board changes by gesture. Board signals must be derived from a store subscription and a diff of snapshots, debounced.
3. **Gmail has no send or draft tool** (inventory). The mind's `act()` emits an action event, so a "Draft it" chip needs a host tool that does not exist yet.
4. **The two board write paths** (inventory gap 4) must be one before the mind applies transactions.
5. **Policy not enforced** (inventory gap 10): `max_unrequested_widgets_per_day` has no code behind it in the app. The mind now enforces the same number itself (`CAPS.widgets_unrequested_day`, validator M15), so the app should not add a second counter (H7 below).
6. **No store with time to live** (section 8). Closed on 2026-12-19: the app has `extension/src/mind/derivedStore.js`.

**Found while wiring the app (2026-12-19). Each is what the app passes today and what it would need:**

1a. **Gap 1 still stands, and it shapes the signals.** The calendar adapter passes title, times, attendees (name, response, `self` from the signed-in address), description, attachment names, `focus` and `personal`. It omits `by_self`, `recurring_id`, `updated_at`, the attendee `organizer` flag, `out_of_office` and `working_location`, and it never sees a cancelled or declined event. The host therefore cannot send `updated`, `cancelled` or `ended`, and it treats its first look at the calendar as a baseline (an old event cannot be told from a new one without a changed-at time). Needed in the app: `recurringEventId`, `eventType`, `updated` and `creator` in the request's field list, cancelled and declined events kept behind a flag, and the fields passed through `normalizeEvent`.
2a. **Gap 2 is closed for four kinds only.** The new tab sends `created`, `edited` (text changed), `removed` and `answered`. Not sent: `moved_to_zone`, `opened`, `kept`, `marked_wrong`, `handed_to_jody`, `sent_*`, `autonomy_changed`, `linked`, `ticked`, `grouped`. Needed: the app's gesture code naming these (the kit's K9).
4a. **Gap 4, the two write paths, is bridged, not removed.** A move is applied by the new tab in front through the app's store, or written by the offscreen document when no tab is in front. Both use one adapter and one codec. A move that lands with no tab in front is not on the app's undo stack.
7a. **The board cannot draw four things the package emits.** A `proposal` is shown as a Jody sticky with a "Yes, do it" / "Not now" sticker, beside the card it is about (no ghost, arrow or strike: K2). A `prepare` lands as a note with the task's title (no result card, no send row). A `refresh` is dropped (widget data is not on the card). `faded` is stored but not drawn. Needed: K1, K2 and K10, and the kit's card types for results.
9. **`MailPort.recent` misses two kinds of thread.** The app's `gmail.listRecent` leaves out bulk mail and threads where the person spoke last, so detectors for "waiting on someone else" see nothing, and `bulk` and `last_from_self` are always false. Message text and `list_unsubscribe` and `auto_reply` are not passed (the list has headers only), so the noise gate works from labels and addresses. Needed: a second listing without those filters, with the flags kept.
10. **No org map.** `PeoplePort` returns the person, with role `self`, and nobody else: the app has no relationship roles or owned areas. Every sender is `unknown`, so the code judge treats all mail as low stakes and `ownerOf` never matches. Needed: an org map in the app with `role`, `owns` and `confirmed` (the `map_gaps` detector can fill it by asking once it can be stored).
11. **Attention is the new tab only.** `tab_in_front`, `last_seen_at`, `front_since` and the view are real. `typing_to_jody` and `meeting_tab_in_front` are always false. Needed: the Jody bar reporting focus, and an owner's decision on using the `tabs` permission for a meeting tab.
12. **Ids are per process.** `newId` counts from 1 in every process (`it_1`, `mv_1`, `case_1`). The app's offscreen document restarts, so a fresh process would reuse ids that are on the board and in the journal. The host works around it by calling `newId` until the counter is past the highest id it has stored. Needed here: let `createMind` take an id source, or a prefix per session.
13. **No way to say an outcome was "ignored".** `OutcomeKind` has `ignored` and learning counts it, but no signal or method records it. The host writes it straight to `mind.ledgers.outcome` when a proposal passes its `expires_at` unanswered. Needed here: an `ignored` board signal, or the tidy step recording it.
14. **A host cannot see a move before it is compiled.** `ports.board.apply` receives ops, and the move arrives a moment later in the `presence` event. The app's clamp therefore works on ops, and the host attaches the move's id to a proposal it made after the fact. Needed here: pass the move (or its id) with the transaction.
15. **One model provider.** The package has an OpenRouter client only. A person whose only key is for another provider gets the model-free mind. Needed: a second `ModelPort`, or the app's router behind the port.
16. **Typed asks are not routed here.** The Jody bar still goes to the app's runtime, so `ask()`, the `answer` path and `handed_to_jody` are unused, and `instructed` moves never happen. That includes a typed "add the X widget", which the mind matches by code but the app never sends. Needed: an owner's decision on which Jody answers a typed ask.
17. **The board watcher trusts an empty calendar.** `watchItem` says "Thursday 3:00 pm is free." whenever no event overlaps, including when no calendar is connected or the read failed and the host answered with no events. `config.access` is not consulted. The app works around it: with no calendar connected it does not send `created` or `edited` signals at all, and its calendar adapter fails by name instead of returning an empty list, so the step is skipped. Needed here: `watchItem` (and the calendar detectors) should stay quiet when `access.connected` lacks `calendar`, and `CalendarPort` should have a way to say "unknown".

**Widgets, Phase I (host work H1 to H8 from `docs/PHASE_I_BOARD_FLUENCY.md` section 9). Status as of 2026-12-19 (PT), after jody-app's `mind.widgets` switch (D-140):**

| Id | Host work | Status |
| :-- | :-- | :-- |
| H1 | A catalog adapter from the harness bundle's recipes to `WidgetCard` | Done in the app (`catalogPort.js`), behind `mind.widgets` |
| H2 | Recipe fields the mind needs (`use_when`, `shows`, `tags`; the spec also names `singleton`, `accepts`, `params`) | Partly: the app's recipe schema and the kit's recipe type allow optional `use_when`, `shows`, `tags`, `singleton`, `accepts` and `params`, and the adapter supplies interim copy and tags for the ten stock recipes. The recipes themselves do not carry them yet, so no stock widget has `accepts` and the mind cannot refresh one |
| H3 | A digest beside each renderer | Done in the app, not beside the renderers: `digest.js` makes one per renderer from `widget_data`. Only three renderers pass a row id |
| H4 | `snapshot()` fills `widgets` and `digests` | Partly: the app fills `snapshot().digests`. Open: digests computed in the kit rather than the app, as H4 is written |
| H5 | `apply` creates a real widget for an `add` of type `widget` | Done behind `mind.widgets`: a record like the app's own `addWidget`, then the app's refresh |
| H6 | The four widget signals from gestures | Partly: `widget_added`, `widget_removed`, `widget_pinned`, `widget_row_opened` are sent. Pin has no control in the app yet, and only three renderers pass a row id |
| H7 | One budget, not two | Done by leaving it to the mind: the app adds no count of its own on the mind's path, so M15's one a day is the only budget |
| H8 | Lane names (`now, next, later` against `to_sort, now, later, delegate, eliminate`) | Not changed by Phase I; still open (section 3) |

Also open, and not among H1 to H8 as the spec wrote them: `first_week_until` is not passed by the app; the typed "add the X widget" path is not reachable because the app does not call `mind.ask` (gap 16); Harness Studio has no way yet to author the new recipe fields; and the fleet counts. (The lead's note filed Harness Studio authoring under H7 and the fleet counts under H8; in the spec H7 is the budget and H8 the lane names, so they are listed here by name.)

**From the kit (`jody-kit`), from the inventory and `EXPRESSION_LAYER_SPEC.md` (the K list at about line 242):**

7. **`Item` has no Jody field yet.** Use `metaIn: 'data'` so the meta lives in `data.jody`.
8. **The primitives the expression layer needs:**

| Id | Primitive | What the mind needs from it |
| :-- | :-- | :-- |
| K1 | `Item.jody` | Meta on every item: move id, case, state (`writing` or `proposed`), why, sources |
| K2 | Proposal rendering | A ghost for an add, an arrow for a change, a strike for a removal, with Accept and Not now. Accept applies the stored ops. |
| K3 | Why and sources | A hover handle with the reason, source chips, "That is wrong" and Undo |
| K4 | Agent transaction hook and journal | `onAgentTxn(txn, inverse)` and an `AgentJournal` separate from the person's undo. The inventory confirms `applyExternal` applies without recording and fires nothing. |
| K5 | Undo toast wiring | Connect K4 to the toast `action` |
| K6 | Question default and time | `default_index` and `default_at` on a question sticker |
| K7 | Item chips in words | `say` text can reference items, shown as chips that focus them |
| K8 | Changes since count | A count on the dock of Jody's changes off screen or since the last visit |
| K9 | Board signals | Semantic events from gestures (section 11 below) |
| K10 | Writing state on cards | A card accepts `state: 'writing'` and shows a skeleton |

**From Phase I (not built):** the widget catalog, widget digests, widget creation on `apply` and four widget signals. The host work is listed as H1 to H8 in `docs/PHASE_I_BOARD_FLUENCY.md`, section 9.

## 11. Board gestures to `BoardSignal` kinds

The host emits `{ kind: 'board', id, at, signal: { kind, at, item, jodys, detail? } }` to `mind.ingest`. `jodys` is true when Jody made the item. This is what the mind does with each kind (read from `gesture` in `src/mind.ts`; the four widget kinds are Phase I):

| Gesture | `BoardSignalKind` | What the mind does |
| :-- | :-- | :-- |
| Hand an item to Jody, by any means | `handed_to_jody` (`detail.text` optional) | Treated as an instruction: answers like a typed ask |
| Drag a Jody item to a zone | `moved_to_zone` (`detail.zone`) | Zone `eliminate` records "declined"; other zones record nothing |
| Delete an item | `removed` | Jody item: outcome removed, case quiet for 7 days. Their item: its case closes |
| Open an item | `opened` | Jody item: outcome opened (welcome) |
| Type or change a note | `created`, `edited` | Their item: wait for stillness, then the board watcher reads it |
| Answer a question sticker | `answered` | Jody item: outcome answered |
| Accept or decline a ghost | `accepted`, `declined` | Records the outcome only. To apply the change, call `mind.resolve(ghost_id, accept)`, which also records. Use one, not both. |
| Undo a Jody move | `undone` | Records the outcome only. To revert the board, call `mind.undo(move_id)`. |
| "That is wrong" | `marked_wrong` | Removes the item, says "Removed. I will flag fewer like this.", makes the kind one rung quieter |
| Send a drafted reply | `sent_unchanged`, `sent_edited` | Records approved, with or without edits |
| Keep a Jody item | `kept` | Records kept (welcome) |
| Change the autonomy chip | `autonomy_changed` | Ignored today (scenario IN-10) |
| Link two items | `linked` | Ignored today (scenario IN-12) |
| Tick or group items | `ticked`, `grouped` | Ignored today |
| Add a widget by hand | `widget_added` (`detail.recipe`) | Their widget: the key is recorded as wanted and never offered. A Jody widget: nothing |
| Remove a widget | `widget_removed` (`detail.recipe`, `detail.move` for a Jody widget) | A Jody widget (added asked or not): outcome removed, the key is not offered for 30 days. The note on it is a separate item the host removes with it; `mind.undo(move)` takes both. Their own: nothing. Either way a pin on it ends |
| Pin a widget | `widget_pinned` (`detail.pinned: false` to unpin) | Never tidied away, listed first by `mind.refreshOrder()`, and a `refresh_widget` action event is emitted for the host to run |
| Open a widget row | `widget_row_opened` (`detail.row`, `detail.recipe`) | Recorded; when a matter is about that row, its Jody move gets outcome opened |

For a Jody item the mind finds the move from `detail.move` or from the item's meta. Without either it records nothing.

Tap on a chip ("Draft it", "Hold it"): call `mind.act(item_id)`. Subscribe with `mind.on(fn)` for `decision`, `presence` and `action` events. A `presence` event tells the host how to play the cursor, toast, bubble and notification.

## 12. Integration order

1. Add the ports one at a time behind a flag, starting with Clock, Store (with TTL) and Board (read only: `snapshot`).
2. Fix the calendar normalizer (gap 1) so `CalendarPort` is complete.
3. Run the mind with no model (`ports.model` absent) and `metaIn: 'data'`. Feed it calendar and mail signals and watch decisions in the dashboard. Nothing is applied yet: log the transactions.
4. Turn on `board.apply` for `place` and `note` only. Check undo.
5. Derive board signals by diff (gap 2) and turn on the board watcher.
6. Add the kit primitives K1 to K10 as they land, then switch `metaIn` to `'item'`.
7. Add the model: run `verifyLanes()`, wire `createOpenRouter` with the key function and `onUsage`, then enable the judge and the writer.
8. Call `applyLearning(store, mind.ledgers, now)` about once a week.
9. Wire `act()` to host tools once Gmail draft exists (gap 3).
10. Mint starter keys from a server route with `mintStarterKey` only after the owner decides who holds the management key.

## 13. Adapter sketch

```ts
import { createMind, createDerivedStore, DEFAULT_DETECTORS, type Ports } from 'jody-mind';
import { createOpenRouter } from 'jody-mind/openrouter';

const clock = { now: () => Date.now() };

const ports: Ports = {
  clock,
  store: myTtlStore,                         // same contract as createDerivedStore
  board: {
    snapshot: () => toSnapshot(kitStore),    // items, order, view, zones, widgets
    apply: (txn) => kitStore.applyExternal(txn.ops), // plus journal the inverse (K4)
  },
  calendar: { events: (from, to) => gcal.list({ from, to }).then(toCalEvents) },
  mail: {
    threadState: async (id) => toThreadState(await gmail.getThread(id)),
    recent: async (since) => toSummaries(await gmail.listRecent({ after: since })),
  },
  people: { all: () => orgMap.people(), byEmail: (e) => orgMap.find(e) },
  attention: { read: () => readAttention() },
  model: createOpenRouter({ apiKey: () => keys.readOpenRouterKey(), onUsage: (u) => usage.add(u) }),
};

const mind = createMind(ports, {
  principal: { name, role, email }, tz, metaIn: 'data', detectors: DEFAULT_DETECTORS,
});
mind.on((e) => { if (e.type === 'presence') cursor.play(e.presence); });
```

The helper names (`toSnapshot`, `toCalEvents`, `orgMap`, `keys`) are placeholders for host code, not exports of this package.
