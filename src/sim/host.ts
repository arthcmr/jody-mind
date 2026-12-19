/**
 * An in-memory host: a board, a clock, a calendar, an inbox, an org map and an attention reading,
 * all plain data. Tests, scenarios and the dashboard run the real mind against it. Nothing here
 * is a mock of the mind: only the outside world is simulated.
 */
import type { ModelPort, ModelReply, ModelRequest, Ports } from '../ports.js';
import type { BoardSnapshot, Item, Txn, ZoneName, Rect } from '../types/board.js';
import type { Attention } from '../types/judge.js';
import type { CalEvent, Person, ThreadState, ThreadSummary } from '../types/world.js';
import { createDerivedStore } from '../store/derived.js';
import { applyOps } from '../moves/ops.js';
import type { WidgetCard, WidgetDigest } from '../types/catalog.js';
import { recipeKeyOf } from '../catalog/catalog.js';

/** The planning zones of the simulated board, in the same arrangement as the app: To sort on the left, the matrix beside it. */
export const SIM_ZONES: Record<ZoneName, Rect> = {
  to_sort: { x: 40, y: 118, w: 392, h: 690 },
  later: { x: 472, y: 164, w: 392, h: 300 },
  now: { x: 884, y: 164, w: 392, h: 300 },
  eliminate: { x: 472, y: 484, w: 392, h: 300 },
  delegate: { x: 884, y: 484, w: 392, h: 300 },
};
export const SIM_VIEW: Rect = { x: 0, y: 0, w: 1320, h: 840 };

export interface SimThread {
  thread_id: string; subject: string; participants: string[];
  read: boolean; first_at: number; last_at: number; last_from: string; to_self: boolean; message_count: number;
  /** When the principal last replied, or null. */
  self_replied_at: number | null;
  /** Times at which someone other than the principal and the first sender replied. */
  other_replies: number[];
  bulk?: boolean; snippet?: string;
}

export interface SimHostOptions {
  now: number;
  self: string;
  people?: Person[];
  events?: CalEvent[];
  threads?: SimThread[];
  items?: Item[];
  attention?: Partial<Attention>;
  model?: ModelPort;
  view?: Rect;
  /** The widget library. Absent means the host has no catalog port, as before Phase I. */
  catalog?: WidgetCard[];
  /** What each widget shows, by widget item id. */
  digests?: Record<string, WidgetDigest>;
}

export interface SimHost {
  ports: Ports;
  clock: { now(): number; set(t: number): void; advance(ms: number): void };
  board(): BoardSnapshot;
  /** Change the board as the person would: no agent transaction is recorded. */
  userApply(ops: Txn['ops']): void;
  /** Every agent transaction applied, in order. */
  txns: Txn[];
  events: CalEvent[];
  threads: Map<string, SimThread>;
  people: Person[];
  attention: Attention;
  /** Every trace event. Step names and ids only. */
  traces: { at: number; step: string; detail: Record<string, unknown> }[];
  setModel(model: ModelPort | undefined): void;
  /** Set or clear what a widget shows. */
  setDigest(item: string, digest: WidgetDigest | null): void;
  /** Replace the widget library. The catalog version changes with it. */
  setCatalog(cards: WidgetCard[]): void;
}

export function createSimHost(o: SimHostOptions): SimHost {
  let t = o.now;
  const clock = { now: () => t, set: (x: number) => { t = x; }, advance: (ms: number) => { t += ms; } };
  let board: BoardSnapshot = { items: {}, order: [], view: o.view ?? SIM_VIEW, zones: SIM_ZONES, widgets: {} };
  if (o.items?.length) board = applyOps(board, o.items.map((item) => ({ op: 'add' as const, item })));
  const digests: Record<string, WidgetDigest> = { ...o.digests };
  let cards = o.catalog ? [...o.catalog] : undefined;
  let version = 1;
  /** The snapshot as a host builds it: widgets by recipe key (the first of each), and their digests. */
  const snapshot = (): BoardSnapshot => {
    const widgets: Record<string, string> = {};
    for (const id of board.order) { const it = board.items[id]; const key = it?.type === 'widget' ? recipeKeyOf(it) : undefined; if (key && !(key in widgets)) widgets[key] = id; }
    const shown = Object.fromEntries(Object.entries(digests).filter(([id]) => board.items[id]));
    return { ...board, widgets, ...(Object.keys(shown).length ? { digests: shown } : {}) };
  };
  const events = [...(o.events ?? [])];
  const threads = new Map((o.threads ?? []).map((th) => [th.thread_id, th]));
  const people = [...(o.people ?? [])];
  const attention: Attention = { tab_in_front: true, last_seen_at: o.now, typing_to_jody: false, meeting_tab_in_front: false, ...o.attention };
  const txns: Txn[] = [];
  const traces: SimHost['traces'] = [];

  const state = (th: SimThread): ThreadState => ({
    thread_id: th.thread_id, read: th.read, last_from_self: th.last_from.toLowerCase() === o.self.toLowerCase(), last_at: th.last_at,
    self_replied_at: th.self_replied_at, others_replied_after: (since) => th.other_replies.some((r) => r > since), participants: th.participants,
  });
  const summary = (th: SimThread): ThreadSummary => ({
    thread_id: th.thread_id, subject: th.subject, participants: th.participants, last_from: th.last_from,
    last_from_self: th.last_from.toLowerCase() === o.self.toLowerCase(), last_at: th.last_at, first_at: th.first_at, unread: !th.read,
    message_count: th.message_count, to_self: th.to_self, ...(th.bulk ? { bulk: true } : {}), ...(th.snippet ? { snippet: th.snippet } : {}),
  });

  const ports: Ports = {
    clock,
    store: createDerivedStore(clock),
    board: { snapshot, apply: (txn) => { txns.push(txn); board = applyOps(board, txn.ops); } },
    calendar: { events: async (from, to) => events.filter((e) => e.start < to && e.end > from) },
    mail: {
      threadState: async (id) => { const th = threads.get(id); return th ? state(th) : null; },
      recent: async (since) => [...threads.values()].filter((th) => th.last_at >= since).map(summary),
    },
    people: { all: () => people, byEmail: (email) => people.find((p) => p.email?.toLowerCase() === email.toLowerCase()) },
    // The person is at the board whenever the tab is in front, so "last seen" follows the clock.
    attention: { read: () => (attention.tab_in_front ? { ...attention, last_seen_at: t } : { ...attention }) },
    trace: (e) => { traces.push(e); },
    ...(o.model ? { model: o.model } : {}),
    ...(cards ? { catalog: { widgets: () => cards ?? [], version: () => `sim-${version}` } } : {}),
  };

  return {
    ports, clock, txns, events, threads, people, attention, traces,
    board: snapshot,
    setDigest(item, digest) { if (digest) digests[item] = digest; else delete digests[item]; },
    setCatalog(next) { cards = [...next]; version++; if (!ports.catalog) ports.catalog = { widgets: () => cards ?? [], version: () => `sim-${version}` }; },
    userApply(ops) { board = applyOps(board, ops); },
    setModel(model) { if (model) ports.model = model; else delete ports.model; },
  };
}

/**
 * A scripted model: fixed answers keyed by the request tag (`<signal id>:judge`, `<signal id>:write`).
 * It is not a model and the dashboard says so. A tag with no script throws, and the mind falls
 * back to its code judge and code lines, exactly as it does when a real call fails.
 */
export function createScriptedModel(script: Record<string, unknown>, opts: { name?: string; calls?: ModelRequest[] } = {}): ModelPort {
  return {
    async complete(req: ModelRequest): Promise<ModelReply> {
      opts.calls?.push(req);
      const json = req.tag ? script[req.tag] : undefined;
      if (json === undefined) { const e = new Error('no script'); e.name = 'NoScript'; throw e; }
      const text = JSON.stringify(json);
      const words = (s: string) => Math.ceil(s.length / 4);
      return { text, json, model: opts.name ?? 'scripted', usage: { in: words(req.system) + words(req.messages.map((m) => m.content).join(' ')), out: words(text), cached: req.cache ? words(req.system) : 0, cost_usd: 0 }, ms: 0 };
    },
  };
}
