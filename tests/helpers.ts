/**
 * Shared fixture builders for the unit and property tests. Everything here is invented. The
 * simulated person is in Los Angeles; December is standard time, so local = UTC - 8.
 */
import {
  applyOps, buildSituation, createDerivedStore,
  type Attention, type BoardSnapshot, type CalEvent, type Item, type MailMessage, type Move, type Person,
  type Signal, type Situation, type SituationInput, type Verdict,
} from '../src/index.js';

export const TZ = 'America/Los_Angeles';
export const SELF = 'alex@lumengrid.com';
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/** A December wall-clock time in Los Angeles as a timestamp. Months are 1 to 12. */
export const la = (y: number, mo: number, d: number, h = 0, mi = 0): number => Date.UTC(y, mo - 1, d, h + 8, mi);

/** Tuesday, December 15 2026, 10:00 in Los Angeles. */
export const T0 = la(2026, 12, 15, 10, 0);
/** Friday, December 18 2026, 10:00. */
export const FRIDAY = la(2026, 12, 18, 10, 0);

export const principal = { name: 'Alex Rivera', role: 'COO', email: SELF };

export const VIEW = { x: 0, y: 0, w: 1320, h: 840 };
export const ZONES = {
  to_sort: { x: 40, y: 118, w: 392, h: 690 },
  later: { x: 472, y: 164, w: 392, h: 300 },
  now: { x: 884, y: 164, w: 392, h: 300 },
  eliminate: { x: 472, y: 484, w: 392, h: 300 },
  delegate: { x: 884, y: 484, w: 392, h: 300 },
};

export const item = (id: string, over: Partial<Item> & { text?: string } = {}): Item => {
  const { text, ...rest } = over;
  return { id, type: 'sticky', x: 500, y: 200, w: 160, h: 112, by: 'you', born: T0 - DAY, data: { text: text ?? `Note ${id}` }, ...rest };
};
/** A sticky that Jody made. */
export const jodyItem = (id: string, over: Partial<Item> & { text?: string } = {}): Item =>
  item(id, { by: 'jody', ...over });

export function board(items: Item[] = [], over: Partial<BoardSnapshot> = {}): BoardSnapshot {
  const base: BoardSnapshot = { items: {}, order: [], view: VIEW, zones: ZONES, widgets: {} };
  const b = applyOps(base, items.map((i) => ({ op: 'add' as const, item: i })));
  const widgets: Record<string, string> = {};
  for (const it of items) if (it.type === 'widget' && typeof (it.data as { recipe?: string }).recipe === 'string') widgets[(it.data as { recipe: string }).recipe] = it.id;
  return { ...b, widgets, ...over };
}

export const widget = (id: string, recipe: string, over: Partial<Item> = {}): Item =>
  item(id, { type: 'widget', x: 700, y: 20, w: 300, h: 100, by: 'you', data: { recipe }, ...over });

export const person = (over: Partial<Person> & { name: string }): Person => ({
  id: over.name.split(' ')[0]!.toLowerCase(), role: 'peer', ...over,
});
export const PEOPLE: Person[] = [
  { id: 'rachel', name: 'Rachel Kim', email: 'rachel@redwood.com', role: 'customer', org: 'Redwood' },
  { id: 'dana', name: 'Dana Ortiz', email: 'dana@lumengrid.com', role: 'report' },
  { id: 'marcus', name: 'Marcus Webb', email: 'marcus@lumengrid.com', role: 'board' },
  { id: 'vera', name: 'Vera Holt', email: 'vera@acmevendor.com', role: 'vendor' },
  { id: 'alex', name: 'Alex Rivera', email: SELF, role: 'self' },
];

export const attention = (over: Partial<Attention> = {}): Attention => ({
  tab_in_front: true, last_seen_at: T0, typing_to_jody: false, meeting_tab_in_front: false, ...over,
});

export const event = (id: string, start: number, end: number, over: Partial<CalEvent> = {}): CalEvent => ({
  id, title: `Event ${id}`, start, end,
  attendees: [{ email: SELF, self: true, response: 'accepted' }, { email: 'dana@lumengrid.com', response: 'accepted' }],
  ...over,
});
/** An event with only the principal in it: a reminder, not a meeting. */
export const reminder = (id: string, start: number, end: number, over: Partial<CalEvent> = {}): CalEvent =>
  event(id, start, end, { attendees: [{ email: SELF, self: true, response: 'accepted' }], ...over });

export function situationInput(over: Partial<SituationInput> = {}): SituationInput {
  return {
    now: T0, tz: TZ, events: [], attention: attention(), board: board(), principal,
    counters: { nudges_today: 0, last_nudge_at: null, questions_today: 0, reactions_today: 0 },
    last_outputs: [], access: { connected: ['google'], missing: [] }, ...over,
  };
}
export const sit = (over: Partial<SituationInput> = {}): Situation => buildSituation(situationInput(over));

/** A situation with fields overridden directly, for tests that need exact control of a gate. */
export function withSit(base: Situation, patch: { now?: Partial<Situation['now']>; calendar?: Partial<Situation['calendar']>; board?: Partial<Situation['board']>; budgets?: Partial<Situation['budgets']>; attention?: Partial<Situation['attention']>; next_reachable?: Situation['next_reachable']; next_brief_at?: number }): Situation {
  return {
    ...base,
    now: { ...base.now, ...patch.now }, calendar: { ...base.calendar, ...patch.calendar }, board: { ...base.board, ...patch.board },
    budgets: { ...base.budgets, ...patch.budgets }, attention: { ...base.attention, ...patch.attention },
    ...(patch.next_reachable ? { next_reachable: patch.next_reachable } : {}),
    ...(patch.next_brief_at != null ? { next_brief_at: patch.next_brief_at } : {}),
  };
}

export const verdict = (over: Partial<Verdict> = {}): Verdict => ({
  situation: 'Something happened.', stakes: 'matters', needs_them: 'their_call', deadline: null, sure: 'likely', action: 'stage',
  intent: { kind: 'place', anchor: 'new' }, reason: 'Because.', ...over,
});

export function mail(over: Partial<MailMessage> = {}): MailMessage {
  return {
    id: 'm1', thread_id: 't1', at: T0, from: { name: 'Rachel Kim', email: 'rachel@redwood.com' }, to: [SELF], cc: [],
    subject: 'Renewal terms', snippet: 'Can you confirm the renewal terms by 3pm?', labels: ['UNREAD'], ...over,
  };
}
/** A mail signal. Pass message fields in `over`; the signal id and time follow the message. */
export function mailSignal(over: Partial<MailMessage> = {}, id = 's1'): Extract<Signal, { kind: 'mail' }> {
  const message = mail(over);
  return { kind: 'mail', id, at: message.at, message };
}
export const calSignal = (ev: CalEvent, change: 'created' | 'updated' | 'starting' | 'ended' | 'cancelled' = 'created', at = T0, id = 'c1'): Signal =>
  ({ kind: 'calendar', id, at, change, event: ev });

export const flush = async (): Promise<void> => { await Promise.resolve(); };

/** A move with every field filled, for validators and compile. Override what a test cares about. */
let n = 0;
export function mv<K extends Move['kind']>(kind: K, over: Record<string, unknown> = {}): Extract<Move, { kind: K }> {
  const payloads: Record<string, unknown> = {
    none: undefined, act: { ops: [], label: 'Moved a note' }, note: {}, place: {}, refresh: { data: { lines: ['x'] } },
    ask: { question: 'Hold it?', options: [{ label: 'Yes' }, { label: 'No' }], default_index: 0, default_at: null },
    prepare: { title: 'Draft reply', result: 'email', stage: 'review', data: { subject: 'about the terms' } },
    propose: { change: [{ op: 'patch', id: 'u1', set: { x: 5 } }], preview: 'arrow', expires_at: T0 + 7 * DAY },
    gather: { items: [], layout: 'row' }, page: { title: 'Notes', body_md: 'a few lines of text.', folder: 'jody' },
    say: { refs: [] }, notify: { title: 'Rachel replied', open: 'u1' }, retire: { items: [] },
  };
  return {
    id: `mv_t${++n}`, case_id: null, kind, payload: payloads[kind], instructed: false, why: 'Because it came in.',
    sources: [{ kind: 'board', id: 'u1', label: 'Your note' }], reversibility: 'own', autonomy: 'auto', rung: 2, deliver_at: null,
    ...over,
  } as unknown as Extract<Move, { kind: K }>;
}
export const words = (text: string, form: 'word' | 'line' | 'prose' | 'list' = 'line') => ({ form, text });

export const freshStore = (start = T0) => {
  let t = start;
  const clock = { now: () => t, set: (x: number) => { t = x; }, advance: (ms: number) => { t += ms; } };
  return { clock, store: createDerivedStore(clock) };
};
