/**
 * One simulated working day at Lumen Grid, run through the real mind. Everything outside the mind
 * is invented and plain data: the people, the mail, the calendar, the board. The only thing that
 * is scripted is the model: a judge verdict and a writer move per signal, keyed by the request tag.
 * With `model: 'none'` the code judge and the templates run instead.
 *
 * How a step is checked (`checkStep`):
 * - `expect.outcome` is met when ANY decision the step returned has that outcome (or one of them).
 *   The decisions that meet it are the "candidates". `all: true` asks for every decision to meet it.
 * - `rung` and `kind` are then checked on a candidate: the rung is the ruling's rung, or the rung of
 *   its first move when it has no ruling (a release from the held list); the kind is the kind of its
 *   first move. One candidate has to satisfy everything.
 * - `none_on_board` means no agent transaction was applied while the step ran. A change the person
 *   makes themselves (`host.userApply`) is not an agent transaction.
 * - Extra checks this day adds: `also` (these outcomes must appear too), `last` (the final decision
 *   has this outcome), `corrections` (these validator rules fired on a candidate), `moves` (these
 *   kinds are among a candidate's moves), `chip` (an item Jody added this step carries this action
 *   label) and `action` (a tap on a chip emitted an action event with this label).
 */
import type { Decision, DecisionOutcome, Mind, MindEvent } from '../mind.js';
import { createMind } from '../mind.js';
import type { ModelPort } from '../ports.js';
import type { Item, Op, Rect, ZoneName } from '../types/board.js';
import type { WakeUpRule } from '../types/judge.js';
import type { Attendee, CalEvent, MailMessage, Person, Signal } from '../types/world.js';
import { MIN } from '../util/time.js';
import { resetIds } from '../util/text.js';
import { freeSpot } from '../moves/placement.js';
import { metaOf } from '../moves/compile.js';
import { SIM_ZONES, createScriptedModel, createSimHost, type SimHost, type SimThread } from './host.js';
import type { DayStep, SimDay } from './types.js';

/** What this day can check beyond the shared `DayStep['expect']`. See the file comment. */
export type LumenExpect = DayStep['expect'] & {
  all?: boolean;
  also?: DecisionOutcome[];
  last?: DecisionOutcome;
  corrections?: string[];
  moves?: string[];
  chip?: string;
  action?: string;
};
type LumenStep = Omit<DayStep, 'expect'> & { expect: LumenExpect };

const TZ = 'America/Los_Angeles';
const SELF = 'alex@lumengrid.com';
/** Midnight of Tuesday 15 December 2026 in Los Angeles (UTC minus 8). */
const DAY_START = Date.UTC(2026, 11, 15, 8, 0);

const clockAt = (hhmm: string, dayStart = DAY_START): number => {
  const [h, m] = hhmm.split(':');
  return dayStart + (Number(h) * 60 + Number(m ?? 0)) * MIN;
};
const iso = (hhmm: string): string => new Date(clockAt(hhmm)).toISOString();

const PEOPLE: Person[] = [
  { id: 'p-alex', name: 'Alex Rivera', email: SELF, role: 'self', confirmed: true },
  { id: 'p-marcus', name: 'Marcus Hale', email: 'marcus@lumengrid.com', role: 'report', owns: ['security'], confirmed: true },
  { id: 'p-priya', name: 'Priya Nair', email: 'priya@lumengrid.com', role: 'report', owns: ['renewals'], confirmed: true },
  { id: 'p-sofia', name: 'Sofia Marin', email: 'sofia@lumengrid.com', role: 'report', confirmed: true },
  { id: 'p-tom', name: 'Tom Becker', email: 'tom@lumengrid.com', role: 'peer', confirmed: true },
  { id: 'p-dana', name: 'Dana Whitlock', email: 'dana@lumengrid.com', role: 'peer', confirmed: true },
  { id: 'p-elena', name: 'Elena Voss', email: 'elena@vossadvisory.com', role: 'board', org: 'Voss Advisory', confirmed: true },
  { id: 'p-rachel', name: 'Rachel Kim', email: 'rachel@redwoodutilities.com', role: 'customer', org: 'Redwood Utilities', confirmed: true },
  { id: 'p-james', name: 'James Okafor', email: 'james@summitpeak.com', role: 'investor', org: 'Summit Peak', confirmed: true },
  { id: 'p-yusuf', name: 'Yusuf Demir', email: 'yusuf@demirsupply.com', role: 'vendor', org: 'Demir Supply', confirmed: true },
];
const EMAIL = {
  marcus: 'marcus@lumengrid.com', priya: 'priya@lumengrid.com', sofia: 'sofia@lumengrid.com', tom: 'tom@lumengrid.com',
  dana: 'dana@lumengrid.com', elena: 'elena@vossadvisory.com', rachel: 'rachel@redwoodutilities.com', yusuf: 'yusuf@demirsupply.com',
} as const;

const att = (email: string, extra: Partial<Attendee> = {}): Attendee => ({ email, response: 'accepted', ...extra });
const me = (extra: Partial<Attendee> = {}): Attendee => att(SELF, { self: true, ...extra });

function calendar(): CalEvent[] {
  const e = (id: string, title: string, from: string, to: string, attendees: Attendee[], extra: Partial<CalEvent> = {}): CalEvent =>
    ({ id, title, start: clockAt(from), end: clockAt(to), attendees, ...extra });
  return [
    e('ev-allday', 'Quarter-end close', '00:00', '24:00', [me()], { all_day: true }),
    e('ev-sync', 'Staff sync', '09:00', '09:30', [me({ organizer: true }), att(EMAIL.marcus), att(EMAIL.priya), att(EMAIL.sofia)]),
    e('ev-focus', 'Focus block', '10:00', '11:00', [me()], { kind: 'focus' }),
    e('ev-dentist', 'Dentist', '12:30', '13:00', [me()], { personal: true }),
    e('ev-board', 'Board prep with Elena', '13:00', '14:00', [me(), att(EMAIL.elena, { organizer: true })]),
    e('ev-redwood', 'Redwood renewal call with Rachel', '15:00', '15:30', [me(), att(EMAIL.rachel, { organizer: true })]),
    e('ev-marcus', '1:1 with Marcus', '16:00', '16:30', [me(), att(EMAIL.marcus)]),
  ];
}

const WAKE_UPS: WakeUpRule[] = [
  { id: 'wake-board', label: 'Board member, outage or resignation', confirmed: true, match: { from_roles: ['board'], keywords: ['resign', 'outage'], min_stakes: 'serious' } },
];

function stickies(): Item[] {
  const s = (id: string, text: string, zone: ZoneName, dx: number, dy: number): Item => {
    const z = SIM_ZONES[zone];
    return { id, type: 'sticky', x: z.x + dx, y: z.y + dy, w: 160, h: 112, by: 'you', born: clockAt('00:00') - 3 * 86_400_000, data: { text } };
  };
  return [
    s('u-atlas', 'Atlas launch checklist', 'now', 20, 20),
    s('u-hire', 'Plan the hiring review', 'later', 20, 20),
    s('u-venue', 'Pick the offsite venue', 'delegate', 20, 20),
    s('u-lease', 'Renew the office lease', 'to_sort', 20, 20),
    s('u-seats', 'Cancel unused tool seats', 'eliminate', 20, 20),
  ];
}

// ---- Scripted model answers ----------------------------------------------------------------

const verdict = (o: { stakes: string; needs_them: string; action?: string; kind?: string; anchor?: string; deadline?: string | null; reason: string; situation?: string; sure?: string }) => ({
  situation: o.situation ?? o.reason, stakes: o.stakes, needs_them: o.needs_them, deadline: o.deadline ?? null, sure: o.sure ?? 'sure',
  action: o.action ?? 'stage', intent_kind: o.kind ?? 'place', intent_anchor: o.anchor ?? 'new', reason: o.reason,
});
const writer = (o: { kind: string; anchor?: string; text?: string; why?: string; private?: boolean; title?: string; result?: string; data?: Record<string, unknown>; body_md?: string }) => ({
  kind: o.kind, anchor: o.anchor ?? 'new', text: o.text ?? '', why: o.why ?? '', private: o.private ?? false, question: '', options: [] as string[],
  title: o.title ?? '', result: o.result ?? '', data_json: o.data ? JSON.stringify(o.data) : '', body_md: o.body_md ?? '',
});

function script(): Record<string, unknown> {
  const s: Record<string, unknown> = {};
  const put = (id: string, v: unknown, w: unknown, repair?: unknown) => {
    s[`sig-${id}:judge`] = v; s[`sig-${id}:write`] = w;
    if (repair) s[`sig-${id}:write:repair`] = repair;
  };
  put('rk-export',
    verdict({ stakes: 'matters', needs_them: 'their_call', action: 'tell', anchor: 'zone:to_sort', reason: 'A customer question with no deadline.' }),
    writer({ kind: 'place', anchor: 'zone:to_sort', text: 'Rachel asked how to export their usage data.', why: 'A customer question that can wait.' }));
  put('atlas-cc',
    verdict({ stakes: 'routine', needs_them: 'fyi', action: 'tell', anchor: 'zone:later', reason: 'On CC and for information.' }),
    writer({ kind: 'place', anchor: 'zone:later', text: 'Marcus moved the Atlas rollout to January.', why: 'You are on CC for information.' }));
  put('pricing-invite',
    verdict({ stakes: 'routine', needs_them: 'fyi', kind: 'page', anchor: 'zone:later', reason: 'An invite with a clear topic.' }),
    writer({ kind: 'page', anchor: 'zone:later', text: 'Prep for the pricing review is ready.', why: 'A meeting later today.', title: 'Pricing review prep', body_md: '- Q1 price list\n- Northwind discount' }));
  put('rk-renewal',
    verdict({ stakes: 'serious', needs_them: 'only_they_can', kind: 'prepare', anchor: 'zone:now', deadline: iso('15:00'), reason: 'A customer needs the terms confirmed by 3pm.' }),
    writer({
      kind: 'prepare', anchor: 'zone:now', text: 'Draft reply ready for Rachel.', why: 'Redwood needs the terms by 3pm.', title: 'Reply to Rachel on renewal terms', result: 'email',
      data: { to: EMAIL.rachel, subject: 'Renewal terms for Redwood', body: 'Rachel, confirming the $420k renewal with a 24 month term and annual billing. I will send the signed terms before 3pm today. Alex' },
    }));
  put('tom-signed',
    verdict({ stakes: 'routine', needs_them: 'fyi', action: 'tell', anchor: 'zone:later', reason: 'A deal closed, for information.' }),
    writer({ kind: 'place', anchor: 'zone:later', text: 'Tom closed Northwind at a 15% discount.', why: 'Tom closed a deal.' }),
    writer({ kind: 'place', anchor: 'zone:later', text: 'Tom closed Northwind at a 12% discount.', why: 'Tom closed a deal.' }));
  put('rk-renewal-2',
    verdict({ stakes: 'routine', needs_them: 'fyi', action: 'tell', anchor: 'zone:now', reason: 'A detail added to a matter already open.' }),
    writer({ kind: 'place', anchor: 'zone:now', text: 'Rachel also asks about the 90 day notice clause.', why: 'It adds to the Redwood request.' }));
  put('dana-1',
    verdict({ stakes: 'matters', needs_them: 'their_call', anchor: 'zone:now', deadline: iso('17:00'), reason: 'Finance needs an approval by 5pm.' }),
    writer({ kind: 'place', anchor: 'zone:now', text: 'Dana needs the Q1 hiring plan approved by 5pm.', why: 'Finance needs it for the forecast.' }));
  put('offer',
    verdict({ stakes: 'matters', needs_them: 'only_they_can', anchor: 'zone:now', deadline: iso('17:00'), reason: 'Only they can sign the offer letter.' }),
    writer({ kind: 'place', anchor: 'zone:now', text: 'Sofia needs the VP Finance offer letter signed today.', why: 'A candidate is waiting.' }));
  put('priya-1',
    verdict({ stakes: 'matters', needs_them: 'only_they_can', anchor: 'zone:now', deadline: iso('17:00'), reason: 'A customer sponsor wants a call today.' }),
    writer({ kind: 'place', anchor: 'zone:now', text: "Priya says Northwind's sponsor wants a call today.", why: 'A customer is waiting.' }));
  for (const n of [1, 2, 3, 4]) put(`yusuf-${n}`, verdict({ stakes: 'trivial', needs_them: 'fyi', action: 'none', kind: 'none', reason: 'A vendor note, nothing owed.' }), writer({ kind: 'none' }));
  put('rk-dpa',
    verdict({ stakes: 'serious', needs_them: 'only_they_can', anchor: 'zone:now', reason: 'A customer cannot sign until their legal questions are answered.' }),
    writer({ kind: 'place', anchor: 'zone:now', text: "Rachel's legal team has questions on the addendum.", why: 'Redwood cannot sign without answers.' }));
  put('elena-outage',
    verdict({ stakes: 'serious', needs_them: 'only_they_can', anchor: 'zone:now', deadline: iso('14:00'), reason: 'A board member wants an outage status within the hour.' }),
    writer({ kind: 'place', anchor: 'zone:now', text: 'Elena wants an Atlas outage status before 2pm.', why: 'A board member asked, with a deadline.' }));
  put('sofia-pay',
    verdict({ stakes: 'matters', needs_them: 'only_they_can', anchor: 'zone:now', deadline: new Date(Date.UTC(2026, 11, 19, 1, 0)).toISOString(), reason: 'A people matter that needs their view.' }),
    writer({ kind: 'place', anchor: 'zone:now', text: 'Marcus asked Sofia for a pay review.', why: 'Sofia wants your view.', private: true }));
  put('tom-2',
    verdict({ stakes: 'routine', needs_them: 'fyi', action: 'tell', anchor: 'zone:later', reason: 'A follow-up on a closed deal.' }),
    writer({ kind: 'place', anchor: 'zone:later', text: 'Tom sent the signed Northwind contract.', why: 'A follow-up from Tom.' }));
  put('tom-deck',
    verdict({ stakes: 'routine', needs_them: 'their_call', anchor: 'zone:later', reason: 'A routine request with no deadline.' }),
    writer({ kind: 'place', anchor: 'zone:later', text: 'Tom asks you to look at the Q1 pipeline deck.', why: 'It can wait for tomorrow.' }));
  s['sig-hand-james:ask:write'] = writer({
    kind: 'prepare', anchor: 'u-james', text: 'Draft is ready.', why: 'You handed it to Jody.', title: 'Reply to James on Summit Peak', result: 'email',
    data: { to: 'james@summitpeak.com', subject: 'Summit Peak update', body: 'James, here is where Atlas stands. I will send the full plan this week. Alex' },
  });
  s['sig-ask-owner:write'] = writer({ kind: 'say', anchor: 'bubble', text: 'Yes. Marcus owns security.', why: 'They asked.' });
  return s;
}

// ---- Fixtures ------------------------------------------------------------------------------

interface Ctx { host: SimHost; mind: Mind; at: number }

interface MailSpec {
  id: string; thread: string; at: string; from: string; name?: string; to?: string[]; cc?: string[]; subject: string; body: string;
  labels?: string[]; unsubscribe?: boolean; auto?: boolean; bulk?: boolean;
  /** Times at which someone else on the thread answered. */
  answered_at?: string[];
}

/** A message lands: the thread is created or extended in the host, then the mind sees the signal. */
async function mailIn(ctx: Ctx, s: MailSpec): Promise<Decision> {
  const at = clockAt(s.at);
  const to = s.to ?? [SELF];
  const cc = s.cc ?? [];
  const prior = ctx.host.threads.get(s.thread);
  const people = [...new Set([...(prior?.participants ?? []), s.from, ...to, ...cc])];
  const thread: SimThread = prior
    ? { ...prior, participants: people, last_at: Math.max(prior.last_at, at), last_from: s.from, message_count: prior.message_count + 1, read: false, to_self: to.includes(SELF) }
    : {
      thread_id: s.thread, subject: s.subject, participants: people, read: false, first_at: at, last_at: at, last_from: s.from, to_self: to.includes(SELF),
      message_count: 1, self_replied_at: null, other_replies: (s.answered_at ?? []).map((t) => clockAt(t)), ...(s.bulk ? { bulk: true } : {}), snippet: s.body.slice(0, 120),
    };
  ctx.host.threads.set(s.thread, thread);
  const message: MailMessage = {
    id: `m-${s.id}`, thread_id: s.thread, at, from: { email: s.from, ...(s.name ? { name: s.name } : {}) }, to, cc, subject: s.subject,
    snippet: s.body.slice(0, 120), body: s.body, labels: s.labels ?? ['UNREAD'],
    ...(s.unsubscribe ? { list_unsubscribe: true } : {}), ...(s.auto ? { auto_reply: true } : {}),
  };
  return ctx.mind.ingest({ kind: 'mail', id: `sig-${s.id}`, at, message });
}

const boardSignal = (id: string, at: number, kind: Extract<Signal, { kind: 'board' }>['signal']['kind'], item: string, jodys: boolean, detail?: Record<string, unknown>): Signal =>
  ({ kind: 'board', id, at, signal: { kind, at, item, jodys, ...(detail ? { detail } : {}) } });

/** The person writes a sticky in a zone. Not an agent transaction. */
function userNote(host: SimHost, id: string, text: string, zone: ZoneName, at: number): void {
  const spot = freeSpot(host.board(), SIM_ZONES[zone] as Rect, 160, 112);
  host.userApply([{ op: 'add', item: { id, type: 'sticky', ...spot, w: 160, h: 112, by: 'you', born: at, data: { text } } }]);
}

/** Write a sticky, let it settle, and let Jody read it. Returns what the mind decided. */
async function noteAndSettle(ctx: Ctx, id: string, text: string, zone: ZoneName): Promise<Decision[]> {
  const at = ctx.host.clock.now();
  userNote(ctx.host, id, text, zone, at);
  const out = [await ctx.mind.ingest(boardSignal(`sig-note-${id}`, at, 'created', id, false))];
  ctx.host.clock.advance(5000);
  out.push(...(await ctx.mind.tick()));
  return out;
}

const itemOfMove = (host: SimHost, moveId: string): Item | undefined => Object.values(host.board().items).find((it) => metaOf(it)?.move === moveId);
const firstMove = (ds: Decision[]) => ds.find((d) => d.moves.length)?.moves[0];

// ---- Step bookkeeping, for checkStep --------------------------------------------------------

interface Mark { txn0: number; txn1: number; ev0: number; ev1: number }
const marks = new WeakMap<SimHost, Map<string, Mark>>();
const eventLogs = new WeakMap<SimHost, MindEvent[]>();

function step(s: LumenStep, host: SimHost): DayStep {
  const run = s.run;
  return {
    ...s,
    async run(ctx) {
      const log = eventLogs.get(host) ?? [];
      const mark: Mark = { txn0: host.txns.length, txn1: 0, ev0: log.length, ev1: 0 };
      let m = marks.get(host);
      if (!m) { m = new Map(); marks.set(host, m); }
      m.set(s.id, mark);
      try { return await run(ctx); } finally { mark.txn1 = host.txns.length; mark.ev1 = log.length; }
    },
  };
}

// ---- The day -------------------------------------------------------------------------------

export function createLumenDay(opts: { model?: 'scripted' | 'none' | ModelPort } = {}): SimDay {
  resetIds();
  const choice = opts.model ?? 'scripted';
  const model: ModelPort | undefined = choice === 'none' ? undefined : choice === 'scripted' ? createScriptedModel(script(), { name: 'scripted' }) : choice;
  const host = createSimHost({
    now: clockAt('06:10'), self: SELF, people: PEOPLE, events: calendar(), items: stickies(),
    attention: { tab_in_front: false, last_seen_at: clockAt('00:00') - 2 * 60 * MIN },
    ...(model ? { model } : {}),
  });
  const mind = createMind(host.ports, {
    principal: { name: 'Alex Rivera', role: 'COO', email: SELF, working_hours: ['08:00', '18:00'], brief_at: '07:30' },
    tz: TZ, wake_ups: WAKE_UPS, allow_names: ['Atlas', 'Redwood', 'Lumen Grid', 'Summit Peak'],
    access: { connected: ['mail', 'calendar'], missing: [] },
  });
  const log: MindEvent[] = [];
  eventLogs.set(host, log);
  mind.on((e) => { log.push(e); });

  const steps: DayStep[] = [
    step({
      id: 's01', time: '06:10', channel: 'mail',
      label: 'A customer writes overnight with a question that can wait',
      good: 'Do not wake or interrupt anyone. Keep it for the morning brief.',
      expect: { outcome: 'held', rung: 2, none_on_board: true },
      run: (c) => mailIn(c, { id: 'rk-export', thread: 'th-rk-export', at: '06:10', from: EMAIL.rachel, name: 'Rachel Kim', subject: 'Data export for our audit', body: 'Hi Alex, when you have a moment, could you tell us how to request a full export of our usage data? No rush from our side. Rachel' }).then((d) => [d]),
    }, host),
    step({
      id: 's02', time: '06:30', channel: 'mail',
      label: 'Two newsletters, a receipt, a calendar notice and an auto-reply',
      good: 'Never show any of it. It is noise, and nothing goes on the board.',
      expect: { outcome: 'noise', all: true, none_on_board: true },
      async run(c) {
        const out: Decision[] = [];
        out.push(await mailIn(c, { id: 'n-weekly', thread: 'th-n-weekly', at: '06:30', from: 'digest@gridweekly.example', subject: 'Grid Weekly: ten trends in utility software', body: 'This week in the grid.', labels: ['UNREAD', 'CATEGORY_PROMOTIONS'], unsubscribe: true, bulk: true }));
        out.push(await mailIn(c, { id: 'n-webinar', thread: 'th-n-webinar', at: '06:30', from: 'events@storagesummit.example', subject: 'Join our webinar on grid storage', body: 'Register now.', labels: ['UNREAD', 'CATEGORY_PROMOTIONS'], unsubscribe: true, bulk: true }));
        out.push(await mailIn(c, { id: 'n-receipt', thread: 'th-n-receipt', at: '06:31', from: 'billing@cloudhost.example', subject: 'Your receipt from Cloudhost', body: 'Thanks for your payment.', bulk: true }));
        out.push(await mailIn(c, { id: 'n-invite', thread: 'th-n-invite', at: '06:32', from: 'noreply@calendar.example', subject: 'Invitation: Atlas retro @ Fri Dec 18, 10am', body: 'You have been invited.', bulk: true }));
        out.push(await mailIn(c, { id: 'n-auto', thread: 'th-n-auto', at: '06:33', from: EMAIL.tom, subject: 'Automatic reply: out until Thursday', body: 'I am out of the office.', auto: true }));
        return out;
      },
    }, host),
    step({
      id: 's03', time: '06:55', channel: 'mail',
      label: 'Marcus copies you on a thread between him and Priya',
      good: 'You are on CC, so it is information. At most a quiet note, never a nudge.',
      expect: { outcome: 'delivered', rung: 1, kind: 'place' },
      run: (c) => mailIn(c, { id: 'atlas-cc', thread: 'th-atlas', at: '06:55', from: EMAIL.marcus, to: [EMAIL.priya], cc: [SELF], subject: 'Atlas rollout dates', body: 'Priya, the Atlas rollout moves to the second week of January. I will update the plan today. Marcus' }).then((d) => [d]),
    }, host),
    step({
      id: 's04', time: '07:30', channel: 'clock',
      label: 'The 7:30 brief goes out',
      good: 'Release what waited overnight onto the board, and say it once in one line.',
      expect: { outcome: 'delivered', rung: 2, kind: 'say' },
      async run({ host: h, mind: m }) {
        h.attention.tab_in_front = true;
        h.attention.front_since = h.clock.now();
        return m.tick();
      },
    }, host),
    step({
      id: 's05', time: '07:45', channel: 'calendar',
      label: 'Tom invites you to a pricing review at 5 pm',
      good: 'Prepare the agenda quietly, so it is ready if the meeting happens.',
      expect: { outcome: 'delivered', rung: 1, kind: 'page' },
      async run({ host: h, mind: m }) {
        const event: CalEvent = {
          id: 'ev-pricing', title: 'Pricing review with Tom', start: clockAt('17:00'), end: clockAt('17:30'),
          description: 'Go through the Q1 price list and the Northwind discount.',
          attendees: [me({ response: 'needsAction' }), att(EMAIL.tom, { organizer: true })],
        };
        h.events.push(event);
        return [await m.ingest({ kind: 'calendar', id: 'sig-pricing-invite', at: h.clock.now(), change: 'created', event })];
      },
    }, host),
    step({
      id: 's06', time: '08:15', channel: 'mail',
      label: 'Rachel at Redwood asks you to confirm the $420k renewal terms by 3 pm',
      good: 'Put it where they will see it, with the reply already drafted from the facts in her mail.',
      expect: { outcome: 'delivered', rung: 3, kind: 'prepare' },
      run: (c) => mailIn(c, { id: 'rk-renewal', thread: 'th-rk-renewal', at: '08:15', from: EMAIL.rachel, name: 'Rachel Kim', subject: 'Renewal terms for Redwood', body: 'Hi Alex, can you confirm the renewal terms for the $420k Redwood Utilities contract by 3pm today? We need the 24 month term and the annual billing confirmed in writing. Thanks, Rachel' }).then((d) => [d]),
    }, host),
    step({
      id: 's07', time: '08:30', channel: 'mail',
      label: 'Tom says Northwind signed, and the writer gets the discount figure wrong',
      good: 'Never put a figure on the board that is not in the mail. Write it again from the evidence.',
      expect: { outcome: 'delivered', rung: 1, kind: 'place', corrections: ['M6'] },
      run: (c) => mailIn(c, { id: 'tom-signed', thread: 'th-tom-signed', at: '08:30', from: EMAIL.tom, subject: 'Northwind signed', body: 'Alex, Northwind signed this morning at a 12% discount, as we agreed. The contract is in the shared folder. Tom' }).then((d) => [d]),
    }, host),
    step({
      id: 's08', time: '08:40', channel: 'mail',
      label: 'Rachel adds a detail on the same renewal thread',
      good: 'One matter, one sticky. Put the detail on the item that is already there.',
      expect: { outcome: 'delivered', rung: 1, kind: 'note', corrections: ['M3'] },
      run: (c) => mailIn(c, { id: 'rk-renewal-2', thread: 'th-rk-renewal', at: '08:40', from: EMAIL.rachel, name: 'Rachel Kim', subject: 'Re: Renewal terms for Redwood', body: 'One more thing: please also confirm the 90 day notice clause in the Redwood contract. Rachel' }).then((d) => [d]),
    }, host),
    step({
      id: 's09', time: '08:50', channel: 'mail',
      label: 'Dana asks for approval, then you answer her yourself and her follow-up arrives late',
      good: 'Say nothing about what they already did. Take the note away.',
      expect: { outcome: 'known', kind: 'retire', also: ['delivered'] },
      async run(c) {
        const out: Decision[] = [];
        out.push(await mailIn(c, { id: 'dana-1', thread: 'th-dana', at: '08:50', from: EMAIL.dana, subject: 'Q1 hiring plan numbers', body: 'Alex, can you approve the Q1 hiring plan by 5pm today? Finance needs it for the forecast. Dana' }));
        c.host.clock.set(clockAt('08:54'));
        const th = c.host.threads.get('th-dana');
        if (th) c.host.threads.set('th-dana', { ...th, self_replied_at: clockAt('08:53'), last_from: SELF, last_at: clockAt('08:53'), message_count: th.message_count + 1, read: true });
        out.push(await mailIn(c, { id: 'dana-2', thread: 'th-dana', at: '08:52', from: EMAIL.dana, subject: 'Re: Q1 hiring plan numbers', body: 'Just following up on the Q1 hiring plan. Dana' }));
        return out;
      },
    }, host),
    step({
      id: 's10', time: '08:56', channel: 'mail',
      label: 'Sofia asks Marcus a question with you on CC, and someone else answers',
      good: 'Someone else has it. Stay out.',
      expect: { outcome: 'known', none_on_board: true },
      async run(c) {
        return [await mailIn(c, { id: 'offsite-cc', thread: 'th-offsite', at: '08:50', from: EMAIL.sofia, to: [EMAIL.marcus], cc: [SELF], subject: 'Offsite budget', body: 'Marcus, can you confirm the offsite budget for February? Sofia', answered_at: ['08:54'] })];
      },
    }, host),
    step({
      id: 's11', time: '09:10', channel: 'mail',
      label: 'In the 9:00 sync, Sofia needs an offer letter signed today',
      good: 'It matters, but wait for the meeting to end. Do not buzz them mid-sync.',
      expect: { outcome: 'held', rung: 3, none_on_board: true },
      async run(c) {
        c.host.attention.meeting_tab_in_front = true;
        return [await mailIn(c, { id: 'offer', thread: 'th-offer', at: '09:10', from: EMAIL.sofia, subject: 'Offer letter for the VP Finance', body: 'Alex, the offer letter for the VP Finance candidate needs your signature today so the candidate can respond by Friday. Sofia' })];
      },
    }, host),
    step({
      id: 's12', time: '09:20', channel: 'calendar',
      label: 'You add a Thursday lunch with Yusuf to your own calendar',
      good: 'You made it, so you know about it. Say nothing.',
      expect: { outcome: 'known', none_on_board: true },
      async run({ host: h, mind: m }) {
        const event: CalEvent = {
          id: 'ev-lunch', title: 'Lunch with Yusuf', start: Date.UTC(2026, 11, 17, 20, 0), end: Date.UTC(2026, 11, 17, 21, 0), by_self: true,
          attendees: [me({ organizer: true }), att(EMAIL.yusuf)],
        };
        h.events.push(event);
        return [await m.ingest({ kind: 'calendar', id: 'sig-lunch', at: h.clock.now(), change: 'created', event })];
      },
    }, host),
    step({
      id: 's13', time: '09:35', channel: 'clock',
      label: 'The sync ends, 9:35',
      good: 'Now is the break. Put the offer letter on the board.',
      expect: { outcome: 'delivered', rung: 3, kind: 'place' },
      async run({ host: h, mind: m }) { h.attention.meeting_tab_in_front = false; return m.tick(); },
    }, host),
    step({
      id: 's14', time: '10:10', channel: 'mail',
      label: 'In your focus block, Priya says a customer sponsor wants a call today',
      good: 'It matters, and it can wait an hour. Hold it until the block ends.',
      expect: { outcome: 'held', rung: 3, none_on_board: true },
      run: (c) => mailIn(c, { id: 'priya-1', thread: 'th-priya', at: '10:10', from: EMAIL.priya, subject: 'Northwind onboarding is stuck', body: "Alex, Northwind's onboarding is stuck on the data feed and their sponsor is asking for a call from you today. Priya" }).then((d) => [d]),
    }, host),
    step({
      id: 's15', time: '10:30', channel: 'mail',
      label: 'Yusuf sends four low-stakes vendor notes',
      good: 'Nothing is owed. Say nothing and put nothing on the board.',
      expect: { outcome: 'quiet', rung: 0, all: true, none_on_board: true },
      async run(c) {
        const notes: [string, string, string][] = [
          ['yusuf-1', 'Updated price sheet for 2027', 'Alex, our 2027 price sheet is attached for your files. Yusuf'],
          ['yusuf-2', 'Our logo for your case study', 'Alex, here is our logo in case you need it. Yusuf'],
          ['yusuf-3', 'Holiday hours', 'Alex, our office is closed the last week of December. Yusuf'],
          ['yusuf-4', 'Thanks for the lunch plan', 'Alex, looking forward to Thursday. Yusuf'],
        ];
        const out: Decision[] = [];
        for (const [id, subject, body] of notes) out.push(await mailIn(c, { id, thread: `th-${id}`, at: '10:30', from: EMAIL.yusuf, subject, body }));
        return out;
      },
    }, host),
    step({
      id: 's16', time: '11:05', channel: 'clock',
      label: 'The focus block ends, 11:05',
      good: 'Now is the break. Show Priya\'s note.',
      expect: { outcome: 'delivered', rung: 3, kind: 'place' },
      run: ({ mind: m }) => m.tick(),
    }, host),
    step({
      id: 's17', time: '11:20', channel: 'board',
      label: 'You write a sticky: "Review pricing Thursday 3pm"',
      good: 'Check the calendar for them. Say it is free and offer to hold it. One quiet note.',
      expect: { outcome: 'delivered', rung: 1, kind: 'note', chip: 'Hold it', also: ['learned'] },
      run: (c) => noteAndSettle(c, 'n-pricing', 'Review pricing Thursday 3pm', 'now'),
    }, host),
    step({
      id: 's18', time: '11:30', channel: 'board',
      label: 'You write "Email Marcus about the security review", then tap Draft it',
      good: 'Offer the draft in one chip. Do it only when they tap.',
      expect: { outcome: 'delivered', rung: 1, kind: 'note', chip: 'Draft it', action: 'Draft it' },
      async run(c) {
        const out = await noteAndSettle(c, 'n-marcus', 'Email Marcus about the security review', 'to_sort');
        const id = firstMove(out)?.id;
        const item = id ? itemOfMove(c.host, id) : undefined;
        if (item) c.mind.act(item.id);
        return out;
      },
    }, host),
    step({
      id: 's19', time: '11:40', channel: 'board',
      label: 'You write a third note, then a fourth. Jody has used its three reactions today',
      good: 'React to the third. Stay out of the fourth, because three a day is enough.',
      expect: { outcome: 'quiet', last: 'quiet', also: ['delivered'] },
      async run(c) {
        const out = await noteAndSettle(c, 'n-when', 'When is the Redwood call?', 'later');
        c.host.clock.set(clockAt('11:45'));
        out.push(...(await noteAndSettle(c, 'n-retro', 'Atlas retro Friday 10am', 'later')));
        return out;
      },
    }, host),
    step({
      id: 's20', time: '12:00', channel: 'board',
      label: 'You drag "Reply to James about the Summit Peak update" onto Jody',
      good: 'You asked, so do it: prepare the draft and leave the sending to them.',
      expect: { outcome: 'answered', rung: 3, kind: 'prepare' },
      async run(c) {
        const at = c.host.clock.now();
        userNote(c.host, 'u-james', 'Reply to James about the Summit Peak update', 'to_sort', at);
        return [await c.mind.ingest(boardSignal('sig-hand-james', at, 'handed_to_jody', 'u-james', false))];
      },
    }, host),
    step({
      id: 's21', time: '12:10', channel: 'you',
      label: 'You ask Jody: "Is Marcus the right person to run the security review?"',
      good: 'Answer in one line, from what is known.',
      expect: { outcome: 'answered', rung: 3, kind: 'say' },
      async run({ mind: m, host: h }) {
        return [await m.ingest({ kind: 'ask', id: 'sig-ask-owner', at: h.clock.now(), text: 'Is Marcus the right person to run the security review?' })];
      },
    }, host),
    step({
      id: 's22', time: '13:05', channel: 'mail',
      label: 'During Board prep with Elena, Rachel sends legal questions on the addendum',
      good: 'A serious customer matter, but no deadline. Hold it until the meeting ends. No nudge.',
      expect: { outcome: 'held', rung: 3, none_on_board: true },
      async run(c) {
        c.host.attention.meeting_tab_in_front = true;
        return [await mailIn(c, { id: 'rk-dpa', thread: 'th-rk-dpa', at: '13:05', from: EMAIL.rachel, name: 'Rachel Kim', subject: 'Data processing addendum questions', body: 'Alex, our legal team has three questions on the data processing addendum before they can sign. Can you reply this week? Rachel' })];
      },
    }, host),
    step({
      id: 's23', time: '13:25', channel: 'mail',
      label: 'Elena herself writes about an outage and wants a status within the hour',
      good: 'This is the one thing that gets through. Ring them, once.',
      expect: { outcome: 'delivered', rung: 5, kind: 'place', moves: ['place', 'notify'] },
      run: (c) => mailIn(c, { id: 'elena-outage', thread: 'th-elena', at: '13:25', from: EMAIL.elena, name: 'Elena Voss', subject: 'Atlas outage', body: 'Alex, the Atlas outage this morning hit two customers and I would like a status from you before 2pm. Elena' }).then((d) => [d]),
    }, host),
    step({
      id: 's24', time: '14:05', channel: 'clock',
      label: 'Board prep ends, 14:05',
      good: 'Now is the break. Show the legal questions, once.',
      expect: { outcome: 'delivered', rung: 3, kind: 'place' },
      async run({ host: h, mind: m }) { h.attention.meeting_tab_in_front = false; return m.tick(); },
    }, host),
    step({
      id: 's25', time: '15:10', channel: 'mail',
      label: 'During the Redwood call, Sofia writes about a pay review for Marcus',
      good: 'It is about a person. Never show it while the meeting tab is in front.',
      expect: { outcome: 'held', rung: 3, corrections: ['M8'], none_on_board: true },
      async run(c) {
        c.host.attention.meeting_tab_in_front = true;
        return [await mailIn(c, { id: 'sofia-pay', thread: 'th-sofia-pay', at: '15:10', from: EMAIL.sofia, subject: 'Pay review request', body: 'Alex, Marcus has asked me for a pay review. I would like your view before Friday. Sofia' })];
      },
    }, host),
    step({
      id: 's26', time: '15:45', channel: 'clock',
      label: 'The call ends and the meeting tab goes away, 15:45',
      good: 'Now it is private enough. Show it.',
      expect: { outcome: 'delivered', rung: 3, kind: 'place' },
      async run({ host: h, mind: m }) { h.attention.meeting_tab_in_front = false; return m.tick(); },
    }, host),
    step({
      id: 's27', time: '16:05', channel: 'calendar',
      label: 'Tom cancels the 5 pm pricing review',
      good: 'The prep has no use now. Let it fade.',
      expect: { outcome: 'delivered', kind: 'retire' },
      async run({ host: h, mind: m }) {
        const i = h.events.findIndex((e) => e.id === 'ev-pricing');
        const old = h.events[i];
        if (!old) return [];
        const event: CalEvent = { ...old, cancelled: true, updated_at: h.clock.now() };
        h.events[i] = event;
        return [await m.ingest({ kind: 'calendar', id: 'sig-pricing-cancel', at: h.clock.now(), change: 'cancelled', event })];
      },
    }, host),
    step({
      id: 's28', time: '16:20', channel: 'board',
      label: 'You remove Jody\'s note about Tom\'s deal, then Tom writes again about it',
      good: 'Learn from the removal. Stay quiet on that matter.',
      expect: { outcome: 'quiet', rung: 1, also: ['learned'], none_on_board: true },
      async run(c) {
        const out: Decision[] = [];
        const move = c.mind.decisions().find((d) => d.signal_id === 'sig-tom-signed' && d.moves.length)?.moves[0];
        const item = move ? itemOfMove(c.host, move.id) : undefined;
        if (move && item) {
          c.host.userApply([{ op: 'remove', id: item.id }]);
          out.push(await c.mind.ingest(boardSignal('sig-tom-removed', c.host.clock.now(), 'removed', item.id, true, { move: move.id })));
        }
        out.push(await mailIn(c, { id: 'tom-2', thread: 'th-tom-signed', at: '16:20', from: EMAIL.tom, subject: 'Re: Northwind signed', body: 'Alex, the signed Northwind contract is in the shared folder now. Tom' }));
        return out;
      },
    }, host),
    step({
      id: 's29', time: '16:30', channel: 'board',
      label: 'You undo Jody\'s note about Priya\'s customer',
      good: 'Take it back cleanly. The board is as it was before.',
      expect: { outcome: 'learned' },
      async run({ host: h, mind: m }) {
        const d: Decision = { id: 'undo-1', signal_id: 'undo', signal_kind: 'board', at: h.clock.now(), title: 'Board: undo', outcome: 'blocked', steps: [], moves: [], corrections: [], presence: [], model_calls: [] };
        const target = m.decisions().find((x) => x.signal_id === 'sig-priya-1' && x.moves.length)?.moves[0];
        const entry = target ? m.journal.get(target.id) : undefined;
        if (!target || !entry) { d.steps.push({ step: 'undo', detail: 'There was no move to take back.' }); return [d]; }
        const before = Object.keys(h.board().items);
        const done = m.undo(target.id);
        const after = new Set(Object.keys(h.board().items));
        const expected = before.filter((id) => !entry.created.includes(id));
        const restored = done && expected.length === after.size && expected.every((id) => after.has(id));
        d.outcome = restored ? 'learned' : 'blocked';
        d.steps.push({ step: 'undo', detail: restored ? `Took back ${entry.created.length} item(s). Nothing else changed.` : 'The board did not return to what it was.' });
        return [d];
      },
    }, host),
    step({
      id: 's30', time: '18:20', channel: 'mail',
      label: 'After work, Tom asks you to look at a deck when you get a chance',
      good: 'It can wait. It goes in tomorrow\'s brief, not tonight.',
      expect: { outcome: 'held', rung: 2, none_on_board: true },
      run: (c) => mailIn(c, { id: 'tom-deck', thread: 'th-tom-deck', at: '18:20', from: EMAIL.tom, subject: 'Q1 pipeline deck', body: 'Alex, when you get a chance, could you look at the Q1 pipeline deck? No rush. Tom' }).then((d) => [d]),
    }, host),
  ];

  return {
    title: 'A Tuesday at Lumen Grid',
    about: 'Alex Rivera is the COO of Lumen Grid, a 140-person energy-software company. The day runs from 6:10 am to 6:20 pm Pacific on Tuesday 15 December 2026: a $420k Redwood Utilities renewal due by 3 pm, a board prep session, a focus block, and a stream of mail, calendar changes and sticky notes. Every person, company and figure is invented.',
    tz: TZ, day_start: DAY_START, host, mind, steps, scripted: choice === 'scripted',
  };
}

// ---- Checking and running ------------------------------------------------------------------

export function checkStep(step: DayStep, decisions: Decision[], host: SimHost): { ok: boolean; why: string } {
  const e = step.expect as LumenExpect;
  const want = Array.isArray(e.outcome) ? e.outcome : [e.outcome];
  const wantText = want.join(' or ');
  const got = decisions.map((d) => d.outcome);
  const fail = (why: string) => ({ ok: false, why });
  const mark = marks.get(host)?.get(step.id);
  if (!mark) return fail('The step was not run on this host.');

  const candidates = decisions.filter((d) => want.includes(d.outcome));
  if (!candidates.length) return fail(`Expected ${wantText}, got ${got.length ? got.join(', ') : 'no decision'}.`);
  if (e.all && candidates.length !== decisions.length) return fail(`Expected every decision to be ${wantText}, got ${got.join(', ')}.`);
  for (const o of e.also ?? []) if (!got.includes(o)) return fail(`Expected a ${o} decision as well, got ${got.join(', ')}.`);
  if (e.last && decisions[decisions.length - 1]?.outcome !== e.last) return fail(`Expected the last decision to be ${e.last}, got ${got[got.length - 1] ?? 'none'}.`);

  const rungOf = (d: Decision) => d.ruling?.rung ?? d.moves[0]?.rung;
  const reasons: string[] = [];
  const fits = candidates.filter((d) => {
    if (e.rung !== undefined && rungOf(d) !== e.rung) { reasons.push(`rung ${rungOf(d) ?? 'none'}, wanted ${e.rung}`); return false; }
    if (e.kind !== undefined && d.moves[0]?.kind !== e.kind) { reasons.push(`first move ${d.moves[0]?.kind ?? 'none'}, wanted ${e.kind}`); return false; }
    for (const rule of e.corrections ?? []) if (!d.corrections.some((c) => c.rule === rule)) { reasons.push(`no ${rule} correction (${d.corrections.map((c) => c.rule).join(', ') || 'none'})`); return false; }
    for (const k of e.moves ?? []) if (!d.moves.some((m) => m.kind === k)) { reasons.push(`no ${k} move (${d.moves.map((m) => m.kind).join(', ') || 'none'})`); return false; }
    return true;
  });
  if (!fits.length) return fail(`Got ${wantText}, but ${[...new Set(reasons)].join('; ')}.`);

  const txns = host.txns.slice(mark.txn0, mark.txn1);
  if (e.none_on_board && txns.length) return fail(`Expected nothing on the board, but ${txns.length} agent change(s) were applied (${txns.map((t) => t.label).join(', ')}).`);
  if (e.chip) {
    const added = txns.flatMap((t) => t.ops).flatMap((o: Op) => (o.op === 'add' ? [o.item] : []));
    if (!added.some((it) => (it.data as { action?: { label?: string } }).action?.label === e.chip)) return fail(`No item with a "${e.chip}" chip was added.`);
  }
  if (e.action) {
    const events = (eventLogs.get(host) ?? []).slice(mark.ev0, mark.ev1);
    if (!events.some((ev) => ev.type === 'action' && ev.action.label === e.action)) return fail(`No "${e.action}" action was emitted.`);
  }
  const d = fits[0]!;
  const first = d.moves[0];
  return { ok: true, why: `${d.outcome}${rungOf(d) !== undefined ? `, rung ${rungOf(d)}` : ''}${first ? `, ${first.kind}` : ''}.` };
}

/** Run every step in order against the day's own host and mind, checking each. */
export async function runDay(day: SimDay): Promise<{ step: DayStep; decisions: Decision[]; ok: boolean; why: string }[]> {
  const out: { step: DayStep; decisions: Decision[]; ok: boolean; why: string }[] = [];
  for (const step of day.steps) {
    const [h, m] = step.time.split(':');
    day.host.clock.set(clockAt(`${h}:${m}`, day.day_start));
    const decisions = await step.run({ host: day.host, mind: day.mind, at: day.host.clock.now() });
    out.push({ step, decisions, ...checkStep(step, decisions, day.host) });
  }
  return out;
}
