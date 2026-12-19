/**
 * Cases: one matter, one voice. A case gathers the signals about one thing and remembers what
 * Jody already said about it, so the same fact is said once and updated in place.
 */
import type { DerivedStore } from '../ports.js';
import type { Signal } from '../types/world.js';
import { DAY } from '../util/time.js';
import { newId, overlap } from '../util/text.js';

export interface Case {
  id: string;
  title: string;
  /** Stable keys that route a signal here: thread ids, event ids, detector keys. */
  keys: string[];
  people: string[];
  opened_at: number;
  last_at: number;
  signals: number;
  /** What Jody said, and where. */
  said: { fact: string; at: number; move_id: string; rung: number }[];
  /** The live item on the board, if any. */
  item_id: string | null;
  status: 'open' | 'closed';
  quiet_until: number | null;
  /** A coarse kind, for learning: "mail.customer", "insight.collisions". */
  kind: string;
}

const KIND = 'case';
const TTL = 30 * DAY;

export function keysOf(signal: Signal): { keys: string[]; title: string; people: string[] } {
  switch (signal.kind) {
    case 'mail': return { keys: [`thread:${signal.message.thread_id}`], title: signal.message.subject.replace(/^((re|fwd?|fw):\s*)+/i, ''), people: [signal.message.from.email, ...signal.message.to] };
    case 'calendar': return { keys: [`event:${signal.event.recurring_id ?? signal.event.id}`], title: signal.event.title, people: signal.event.attendees.map((a) => a.email) };
    case 'chat': return { keys: [`chat:${signal.message.channel}`], title: signal.message.text.slice(0, 60), people: [signal.message.from.id] };
    case 'insight': return { keys: [`insight:${signal.insight.key}`, ...signal.insight.sources.map((s) => (s.kind === 'mail' ? `thread:${s.id}` : s.kind === 'calendar' ? `event:${s.id}` : `${s.kind}:${s.id}`))], title: signal.insight.line, people: [] };
    case 'board': return { keys: [`item:${signal.signal.item}`], title: '', people: [] };
    case 'ask': return { keys: signal.item ? [`item:${signal.item}`] : [`ask:${signal.id}`], title: signal.text.slice(0, 60), people: [] };
  }
}

export interface Cases {
  /** The case this signal belongs to, created if there is none. */
  /** `people` adds addresses the signal itself does not carry, e.g. the email of a chat sender. */
  attach(signal: Signal, kind: string, people?: string[]): Case;
  get(id: string): Case | undefined;
  byKey(key: string): Case | undefined;
  save(c: Case): void;
  recordSaid(id: string, entry: Case['said'][number], item_id?: string | null): void;
  close(id: string): void;
  open(): Case[];
}

export function createCases(store: DerivedStore): Cases {
  const all = () => store.list<Case>(KIND);
  const save = (c: Case) => store.put(KIND, c.id, c, { ttl_ms: TTL, source: 'google' });
  const api: Cases = {
    attach(signal, kind, extra = []) {
      const k0 = keysOf(signal);
      const k = { ...k0, people: [...k0.people, ...extra] };
      const cases = all();
      // Same thread or event first. Then the same subject between the same people within two weeks.
      let c = cases.find((x) => x.keys.some((key) => k.keys.includes(key)));
      if (!c && k.title) {
        c = cases.find((x) => x.status === 'open' && signal.at - x.last_at < 14 * DAY && overlap(x.title, k.title) >= 0.6
          && (k.people.length === 0 || x.people.some((p) => k.people.includes(p))));
      }
      if (!c) c = { id: newId('case'), title: k.title, keys: [], people: [], opened_at: signal.at, last_at: signal.at, signals: 0, said: [], item_id: null, status: 'open', quiet_until: null, kind };
      c = { ...c, keys: [...new Set([...c.keys, ...k.keys])], people: [...new Set([...c.people, ...k.people])], last_at: Math.max(c.last_at, signal.at), signals: c.signals + 1, status: 'open' };
      save(c);
      return c;
    },
    get: (id) => store.get<Case>(KIND, id),
    byKey: (key) => all().find((c) => c.keys.includes(key)),
    save,
    recordSaid(id, entry, item_id) {
      const c = store.get<Case>(KIND, id);
      if (c) save({ ...c, said: [...c.said, entry], ...(item_id !== undefined ? { item_id } : {}) });
    },
    close(id) { const c = store.get<Case>(KIND, id); if (c) save({ ...c, status: 'closed' }); },
    open: () => all().filter((c) => c.status === 'open'),
  };
  return api;
}
