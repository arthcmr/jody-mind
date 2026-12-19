/**
 * The journal: everything Jody did, with its inverse. It is the "what Jody did" list, the undo,
 * the source of "held today" and the outcome ledger's input. Kept separate from the person's own
 * undo history so their undo key never reverts something of Jody's by surprise.
 */
import type { DerivedStore } from '../ports.js';
import type { Txn } from '../types/board.js';
import type { Compiled, JournalEntry } from '../types/move.js';
import { DAY } from '../util/time.js';
import { newId } from '../util/text.js';

const KIND = 'journal';
const GOOGLE = new Set(['calendar', 'mail', 'sent_mail', 'drive']);

export interface Journal {
  record(c: Compiled, at: number): JournalEntry;
  /** The transaction that takes a move back, or null if it was already undone or is unknown. */
  undo(move_id: string, at: number): Txn | null;
  list(): JournalEntry[];
  get(move_id: string): JournalEntry | undefined;
  /** Entries made since `since`, newest last. For the changes-since count on the dock. */
  since(since: number): JournalEntry[];
}

export function createJournal(store: DerivedStore): Journal {
  const all = () => store.list<JournalEntry>(KIND).sort((a, b) => a.at - b.at);
  return {
    record(c, at) {
      const m = c.move;
      const google = m.sources.some((s) => GOOGLE.has(s.kind));
      const entry: JournalEntry = {
        id: newId('jr'), move_id: m.id, case_id: m.case_id, kind: m.kind, at,
        label: c.txn.label, why: m.why, rung: m.rung,
        // Ids and labels only. Quotes are not kept.
        sources: m.sources.map((s) => ({ kind: s.kind, id: s.id, label: s.label })),
        inverse: c.inverse, created: c.created, undone_at: null,
        expires_at: google ? at + 30 * DAY : null,
      };
      store.put(KIND, m.id, entry, { ttl_ms: 30 * DAY, source: google ? 'google' : 'jody' });
      return entry;
    },
    undo(move_id, at) {
      const e = store.get<JournalEntry>(KIND, move_id);
      if (!e || e.undone_at != null) return null;
      store.put(KIND, move_id, { ...e, undone_at: at }, { ttl_ms: 30 * DAY, source: e.expires_at ? 'google' : 'jody' });
      return e.inverse;
    },
    list: all,
    get: (id) => store.get<JournalEntry>(KIND, id),
    since: (t) => all().filter((e) => e.at >= t),
  };
}
