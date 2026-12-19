# Jody mind: Integration

How to plug jody-mind into jody-app later, without having changed it. Written 2026-12-18 (PT).

Sources: `Intelligence3/docs/inventory/jody-app.md` and `jody-kit.md` (cited as "the inventory"), `Intelligence3/docs/EXPRESSION_LAYER_SPEC.md`, and, where marked, a read only look at `jody-app/shared/google/gcal.js`. Anything the inventory does not confirm is marked "(unverified)". All app paths are relative to `jody-app/` and all kit paths to `jody-kit/`.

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
5. **Policy not enforced** (inventory gap 10): `max_unrequested_widgets_per_day` has no code behind it. The mind has its own budgets, so this is only a risk of two budgets disagreeing.
6. **No store with time to live** (section 8).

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

The host emits `{ kind: 'board', id, at, signal: { kind, at, item, jodys, detail? } }` to `mind.ingest`. `jodys` is true when Jody made the item. This is what the mind does with each kind (read from `gesture` in `src/mind.ts`):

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
