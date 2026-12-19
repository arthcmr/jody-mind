/**
 * The widget ledger: what happened to each recipe key. Proposed, added, accepted, declined,
 * removed, wanted (the person added it themselves), pinned, rows opened. Keys, tags and ids only,
 * never content. docs/PHASE_I_BOARD_FLUENCY.md sections 5.4 and 6.6.
 */
import type { DerivedStore } from '../ports.js';
import { DAY, local } from '../util/time.js';
import { newId } from '../util/text.js';
import { WIDGET_LIMITS } from './catalog.js';

export type WidgetEventKind = 'proposed' | 'added' | 'accepted' | 'declined' | 'removed' | 'wanted' | 'row_opened';

export interface WidgetEvent {
  id: string;
  at: number;
  key: string;
  event: WidgetEventKind;
  /** The move that proposed or added it. */
  move_id?: string;
  /** Context tags that matched the card when it was proposed, or that held when the person added it. */
  tags?: string[];
}

export interface WidgetLedger {
  record(e: Omit<WidgetEvent, 'id'>): WidgetEvent;
  events(): WidgetEvent[];
  /** The recipe key a move proposed or added. */
  keyOfMove(move_id: string): string | undefined;
  /** Uninstructed widgets proposed on the local day of `now`. */
  proposedToday(now: number): number;
  /** Keys not to offer: removed or declined in the last 30 days, or added by the person themselves. */
  blocked(now: number): string[];
  pin(item: string, key: string, at: number): void;
  unpin(item: string): void;
  /** Pinned widget item ids. A pin is the person's own choice, so it does not expire. */
  pinned(): string[];
  /** Counts a context tag as seen today, so learning can tell which tags never come up. */
  sawTags(tags: readonly string[], now: number): void;
  tagCounts(): Record<string, number>;
}

const EVENT = 'widget_event';
const PIN = 'widget_pin';
const TAGS = 'widget_tags';

export function createWidgetLedger(store: DerivedStore, tz: string): WidgetLedger {
  const all = () => store.list<WidgetEvent>(EVENT).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const day = (at: number) => local(at, tz).date;
  return {
    record(e) {
      const row: WidgetEvent = { id: newId('we'), ...e };
      // What the person did by hand is their own choice and is kept. Everything else follows the 30-day rule.
      store.put(EVENT, row.id, row, { ttl_ms: 30 * DAY, source: 'jody', ...(e.event === 'wanted' ? { confirmed: true } : {}) });
      return row;
    },
    events: all,
    keyOfMove: (move_id) => all().find((e) => e.move_id === move_id)?.key,
    proposedToday: (now) => all().filter((e) => e.event === 'proposed' && day(e.at) === day(now)).length,
    blocked(now) {
      const out = new Set<string>();
      for (const e of all()) {
        if (e.event === 'wanted') out.add(e.key);
        else if ((e.event === 'removed' || e.event === 'declined') && now - e.at < WIDGET_LIMITS.memory_ms) out.add(e.key);
      }
      return [...out];
    },
    pin(item, key, at) { store.put(PIN, item, { item, key, at }, { ttl_ms: 30 * DAY, source: 'jody', confirmed: true }); },
    unpin(item) { store.delete(PIN, item); },
    pinned: () => store.list<{ item: string; at: number }>(PIN).sort((a, b) => a.at - b.at).map((p) => p.item),
    sawTags(tags, now) {
      if (!tags.length) return;
      const id = day(now);
      const cur = store.get<Record<string, number>>(TAGS, id) ?? {};
      const next = { ...cur };
      for (const t of tags) next[t] = (next[t] ?? 0) + 1;
      store.put(TAGS, id, next, { ttl_ms: 30 * DAY, source: 'jody' });
    },
    tagCounts() {
      const out: Record<string, number> = {};
      for (const dayCounts of store.list<Record<string, number>>(TAGS)) for (const [t, n] of Object.entries(dayCounts)) out[t] = (out[t] ?? 0) + n;
      return out;
    },
  };
}
