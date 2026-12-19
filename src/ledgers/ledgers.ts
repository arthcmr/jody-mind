/**
 * Ledgers: what Jody keeps count of. Daily counters (budgets and the "N came in, M reached you"
 * line), questions already asked, recent outputs (so it does not repeat a shape), reactions to
 * board items, and outcomes (what the person did with each move). Counts and ids, never content,
 * except the asked ledger, which keeps the question text for seven days.
 */
import type { DerivedStore } from '../ports.js';
import type { NeedsThem, Stakes, Sure } from '../types/judge.js';
import type { MoveKind, Rung } from '../types/move.js';
import { DAY, local } from '../util/time.js';
import { newId, overlap, skeleton } from '../util/text.js';

export interface Counters {
  day: string;
  came_in: number; noise: number; known: number; quiet: number; blocked: number;
  held: number; reached: number; ambient: number; dropped_while_held: number;
  nudges: number; last_nudge_at: number | null; questions: number; reactions: number;
  model_calls: number; cost_usd: number;
}
export type CounterKey = Exclude<keyof Counters, 'day' | 'last_nudge_at'>;

export type OutcomeKind =
  | 'approved_unchanged' | 'approved_edited' | 'undone' | 'declined' | 'removed'
  | 'opened' | 'marked_wrong' | 'kept' | 'ignored' | 'answered';

export interface Outcome {
  id: string; at: number; move_id: string;
  /** The case kind, for learning: "mail.customer", "insight.collisions". */
  case_kind: string;
  move_kind: MoveKind; rung: Rung;
  stakes?: Stakes; needs_them?: NeedsThem; sure?: Sure;
  outcome: OutcomeKind;
}

const ZERO = (day: string): Counters => ({
  day, came_in: 0, noise: 0, known: 0, quiet: 0, blocked: 0, held: 0, reached: 0, ambient: 0, dropped_while_held: 0,
  nudges: 0, last_nudge_at: null, questions: 0, reactions: 0, model_calls: 0, cost_usd: 0,
});

export interface Ledgers {
  counters(now: number): Counters;
  bump(now: number, key: CounterKey, by?: number): void;
  nudged(now: number): void;
  /** Was this question, or one much like it, asked in the last seven days? */
  wasAsked(question: string, now: number): boolean;
  recordAsked(question: string, now: number): void;
  outputs(): { kind: string; at: number; skeleton: string }[];
  recordOutput(kind: string, text: string | undefined, now: number): void;
  reactedTo(item: string): boolean;
  recordReaction(item: string, now: number): void;
  outcome(o: Omit<Outcome, 'id'>): Outcome;
  outcomes(): Outcome[];
  /** Every day's counters still kept, oldest first. */
  days(): Counters[];
}

export function createLedgers(store: DerivedStore, tz: string): Ledgers {
  const dayOf = (now: number) => local(now, tz).date;
  const read = (now: number): Counters => store.get<Counters>('counters', dayOf(now)) ?? ZERO(dayOf(now));
  const write = (c: Counters) => store.put('counters', c.day, c, { ttl_ms: 30 * DAY, source: 'jody' });
  return {
    counters: read,
    bump(now, key, by = 1) { const c = read(now); write({ ...c, [key]: c[key] + by }); },
    nudged(now) { const c = read(now); write({ ...c, nudges: c.nudges + 1, last_nudge_at: now }); },
    wasAsked(q, now) {
      return store.list<{ q: string; at: number }>('asked').some((a) => now - a.at < 7 * DAY && overlap(a.q, q) >= 0.75);
    },
    recordAsked(q, now) { store.put('asked', newId('q'), { q, at: now }, { ttl_ms: 7 * DAY, source: 'jody' }); },
    outputs: () => store.list<{ kind: string; at: number; skeleton: string }>('output').sort((a, b) => a.at - b.at).slice(-10),
    recordOutput(kind, text, now) { store.put('output', newId('o'), { kind, at: now, skeleton: skeleton(kind, text) }, { ttl_ms: 2 * DAY, source: 'jody' }); },
    reactedTo: (item) => !!store.get('reaction', item),
    recordReaction(item, now) { store.put('reaction', item, { at: now }, { ttl_ms: 30 * DAY, source: 'jody' }); },
    outcome(o) { const row: Outcome = { id: newId('oc'), ...o }; store.put('outcome', row.id, row, { ttl_ms: 30 * DAY, source: 'jody' }); return row; },
    outcomes: () => store.list<Outcome>('outcome').sort((a, b) => a.at - b.at),
    days: () => store.list<Counters>('counters').sort((a, b) => a.day.localeCompare(b.day)),
  };
}
