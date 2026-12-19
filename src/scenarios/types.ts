/**
 * The scenario type and the small kit every record is built from. A record states what the
 * written bank (Intelligence3/docs/SCENARIOS.md) says, then builds a fixture and asks the real
 * code. Nothing here decides what is right: that comes from the record.
 */
import { createMind, type Mind, type MindConfig } from '../mind.js';
import { createSimHost, type SimHost, type SimHostOptions } from '../sim/host.js';
import { validate, shownText, type ValidateContext, type Validated } from '../moves/validate.js';
import { compile } from '../moves/compile.js';
import { applyOps, sameBoard } from '../moves/ops.js';
import { CAPS, ownWords } from '../moves/caps.js';
import { checkGrounding, type GroundingContext } from '../moves/grounding.js';
import { resolveAutonomy, reversibilityOf } from '../moves/autonomy.js';
import { DEFAULT_BUDGETS } from '../judge/rung.js';
import type { BoardSnapshot, Item, SourceRef } from '../types/board.js';
import type { Anchor, Compiled, Move, MoveKind, Rung, Words } from '../types/move.js';
import type { NeedsThem, Situation, Stakes, Sure, Verdict } from '../types/judge.js';
import type { Attendee, CalEvent, MailMessage, Person, Response, Role } from '../types/world.js';
import { newId, wordCount } from '../util/text.js';

export type ScenarioGroup = 'MV' | 'JD' | 'AK' | 'CS' | 'GR' | 'IN' | 'FW' | 'WG';
export interface Outcome { pass: boolean; got: string }

export interface Scenario {
  id: string;
  group: ScenarioGroup;
  title: string;
  holdout: boolean;
  /** The record's own words, shortened to one line. */
  given: string;
  /** What the record says must happen, shortened to one line. */
  expect: string;
  /** Set when the record is written but cannot be checked yet: `CORE: ...` or `NOT BUILT: ...`. */
  skip?: string;
  run(): Promise<Outcome> | Outcome;
}

/* ------------------------------------------------------------------ time */

export const TZ = 'America/Los_Angeles';
export const SELF = 'alex@lumengrid.example';
/** Pacific wall clock in December 2026 (UTC minus eight). Month 12 unless given. */
export const pt = (day: number, h: number, mi = 0, month = 12): number => Date.UTC(2026, month - 1, day, h + 8, mi);
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
/** Tuesday Dec 15, 4:00 pm: working hours, a meeting just ended, so the person can be reached. */
export const TUE = pt(15, 16, 0);

/* ----------------------------------------------------------------- people */

const person = (id: string, name: string, role: Role, email: string, extra: Partial<Person> = {}): Person => ({ id, name, role, email, confirmed: true, ...extra });
export const PEOPLE: Person[] = [
  person('p_self', 'Alex Rivera', 'self', SELF),
  person('p_dana', 'Dana', 'board', 'dana@northpoint.example'),
  person('p_rachel', 'Rachel', 'customer', 'rachel@redwoodco.example', { org: 'Redwood' }),
  person('p_priya', 'Priya', 'report', 'priya@lumengrid.example', { owns: ['redwood', 'renewals'] }),
  person('p_marcus', 'Marcus', 'report', 'marcus@lumengrid.example', { owns: ['security'] }),
  person('p_sofia', 'Sofia', 'report', 'sofia@lumengrid.example'),
  person('p_elena', 'Elena', 'report', 'elena@lumengrid.example'),
  person('p_tom', 'Tom', 'report', 'tom@lumengrid.example'),
  person('p_james', 'James', 'investor', 'james@summitpeak.example', { org: 'Summit Peak' }),
  person('p_legal', 'Legal', 'peer', 'legal@lumengrid.example'),
];
export const emailOf = (name: string): string => PEOPLE.find((p) => p.name === name)?.email ?? `${name.toLowerCase()}@example.test`;

/* ------------------------------------------------------------ fixture bits */

export const ev = (id: string, title: string, start: number, end: number, o: {
  others?: string[]; resp?: Response; by_self?: boolean; description?: string; attachments?: string[]; kind?: CalEvent['kind']; recurring_id?: string; updated_at?: number;
} = {}): CalEvent => {
  const attendees: Attendee[] = [
    { email: SELF, response: o.resp ?? 'accepted', self: true },
    ...(o.others ?? []).map((e): Attendee => ({ email: e, response: 'accepted' })),
  ];
  return {
    id, title, start, end, attendees,
    ...(o.by_self ? { by_self: true } : {}), ...(o.description ? { description: o.description } : {}),
    ...(o.attachments ? { attachments: o.attachments } : {}), ...(o.kind ? { kind: o.kind } : {}),
    ...(o.recurring_id ? { recurring_id: o.recurring_id } : {}), ...(o.updated_at ? { updated_at: o.updated_at } : {}),
  };
};

export const sticky = (id: string, text: string, o: { by?: string; x?: number; y?: number } = {}): Item =>
  ({ id, type: 'sticky', x: o.x ?? 500, y: o.y ?? 200, w: 160, h: 112, by: o.by ?? 'you', data: { text } });
export const widget = (id: string, recipe: string, o: { x?: number; y?: number; by?: string } = {}): Item =>
  ({ id, type: 'widget', x: o.x ?? 60, y: o.y ?? 20, w: 360, h: 80, by: o.by ?? 'you', data: { recipe } });
export const row = (id: string, text: string, o: { x?: number; y?: number; by?: string } = {}): Item =>
  ({ id, type: 'row', x: o.x ?? 80, y: o.y ?? 40, w: 300, h: 28, by: o.by ?? 'you', data: { text } });

export const mail = (id: string, thread: string, at: number, from: string, o: {
  to?: string[]; cc?: string[]; subject?: string; body?: string; labels?: string[]; auto_reply?: boolean; list_unsubscribe?: boolean; name?: string;
} = {}): MailMessage => ({
  id, thread_id: thread, at, from: { email: from, ...(o.name ? { name: o.name } : {}) }, to: o.to ?? [SELF], cc: o.cc ?? [],
  subject: o.subject ?? 'Hello', ...(o.body ? { body: o.body } : {}), labels: o.labels ?? ['UNREAD'],
  ...(o.auto_reply ? { auto_reply: true } : {}), ...(o.list_unsubscribe ? { list_unsubscribe: true } : {}),
});

export const cfg: MindConfig = { principal: { name: 'Alex Rivera', role: 'COO', email: SELF }, tz: TZ };

export interface World { host: SimHost; mind: Mind; now: number; sit(): Promise<Situation>; board(): BoardSnapshot }
export function world(o: Partial<SimHostOptions> & { config?: Partial<MindConfig> } = {}): World {
  const now = o.now ?? TUE;
  const { config, ...rest } = o;
  const host = createSimHost({ people: PEOPLE, ...rest, now, self: SELF });
  const mind = createMind(host.ports, { ...cfg, ...config });
  return { host, mind, now, sit: () => mind.situation(), board: () => host.board() };
}

/* ------------------------------------------------------------------ words */

export const line = (text: string): Words => ({ form: 'line', text });
export const prose = (text: string): Words => ({ form: 'prose', text });
export const word = (text: string): Words => ({ form: 'word', text });
export const list = (items: string[], text = ''): Words => ({ form: 'list', text, items });
export const src = (kind: SourceRef['kind'], id: string, label: string, quote?: string): SourceRef => ({ kind, id, label, ...(quote ? { quote } : {}) });

/* ------------------------------------------------------------------ moves */

export interface MvOpts {
  anchor?: Anchor; words?: Words; payload?: unknown; sources?: SourceRef[]; rung?: Rung; instructed?: boolean;
  /** The tool the move would run: decides reversibility, the same way the mind does. */
  tool?: string; args?: Record<string, unknown>; ambiguous?: boolean; private?: boolean;
  case_id?: string | null; deliver_at?: number | null; why?: string; recipient_role?: Role; id?: string;
}
/** Builds a move the way `createMind` does: reversibility from the tool, autonomy from the rules. */
export function mv(kind: MoveKind, o: MvOpts = {}): Move {
  const reversibility = reversibilityOf(o.tool ? { tool: o.tool, ...(o.args ? { args: o.args } : {}) } : undefined);
  const autonomy = resolveAutonomy({ reversibility, instructed: !!o.instructed, ...(o.ambiguous ? { ambiguous: true } : {}), ...(o.recipient_role ? { recipient_role: o.recipient_role } : {}) });
  return {
    id: o.id ?? newId('mv'), case_id: o.case_id ?? null, kind, ...(o.anchor ? { anchor: o.anchor } : {}), ...(o.words ? { words: o.words } : {}),
    ...(o.private ? { private: true } : {}), instructed: !!o.instructed, why: o.why ?? 'It fits what they asked.',
    sources: o.sources ?? [], reversibility, autonomy, rung: o.rung ?? 1, deliver_at: o.deliver_at ?? null,
    payload: o.payload === undefined && kind !== 'none' ? {} : o.payload,
  } as Move;
}

export const ask = (question: string, options: string[], extra: Partial<MvOpts> = {}): Move =>
  mv('ask', { ...extra, payload: { question, options: options.map((label) => ({ label })), default_index: 0, default_at: null } });

export const verdict = (stakes: Stakes, needs_them: NeedsThem, sure: Sure, deadline: number | null, o: Partial<Verdict> = {}): Verdict => ({
  situation: '', stakes, needs_them, deadline, sure, action: 'stage', intent: { kind: 'prepare', anchor: 'new' }, reason: 'As the record gives it.', ...o,
});

/* -------------------------------------------------------------- validation */

export interface Pack { evidence: string[]; computed?: string[]; allow?: string[] }
export async function vctx(w: World, pack: Pack, o: { offered?: string[]; case_item?: string; situation?: Situation } = {}): Promise<ValidateContext> {
  const situation = o.situation ?? await w.sit();
  const evidence: GroundingContext = { evidence: pack.evidence, computed: pack.computed ?? [], allow: [cfg.principal.name, 'Jody', ...(pack.allow ?? [])] };
  return { board: w.board(), situation, budgets: DEFAULT_BUDGETS, offered: o.offered ?? [], ...(o.case_item ? { case_item: o.case_item } : {}), evidence };
}
export async function through(w: World, m: Move, pack: Pack, o: { offered?: string[]; case_item?: string; situation?: Situation } = {}): Promise<Validated> {
  return validate(m, await vctx(w, pack, o));
}
/** True when validation let the move through as written: same kind, not held, not blocked. */
export const unchanged = (v: Validated, m: Move): boolean => !!v.move && !v.held && v.move.kind === m.kind && v.corrections.length === 0;
export const describeV = (v: Validated): string =>
  v.move ? `${v.move.kind}${v.held ? ' (held)' : ''}${v.corrections.length ? ` after ${v.corrections.map((c) => c.rule).join(',')}` : ''}` : `blocked by ${v.corrections.map((c) => c.rule).join(',')}${v.missing?.length ? ` (${v.missing.join(', ')})` : ''}`;

export const wordsOf = (m: Move): number => ownWords(m);
export const lineWords = (m: Move): number => wordCount(m.words?.text);
export const groundedIn = (m: Move, pack: Pack): { ok: boolean; missing: string[] } => {
  const g = checkGrounding(shownText(m).join('\n'), { evidence: pack.evidence, computed: pack.computed ?? [], allow: [cfg.principal.name, 'Jody', ...(pack.allow ?? [])] });
  return { ok: g.ok, missing: g.missing };
};

/** Apply a move on a board, then its inverse: the board must come back exactly. */
export function undoable(m: Move, board: BoardSnapshot, now = TUE): { ok: boolean; compiled: Compiled; after: BoardSnapshot } {
  const compiled = compile(m, board, { now });
  const after = applyOps(board, compiled.txn.ops);
  const back = applyOps(after, compiled.inverse.ops);
  return { ok: sameBoard(board, back), compiled, after };
}

/** Items one maker put on the board. */
export const itemsMadeBy = (b: BoardSnapshot, by: string): Item[] => Object.values(b.items).filter((i) => i.by === by);

/* ----------------------------------------------------------------- checks */

export interface Checks { ok(name: string, cond: boolean, detail?: string): void; done(summary: string): Outcome }
export function checks(): Checks {
  const failed: string[] = [];
  const passed: string[] = [];
  return {
    ok(name, cond, detail) { (cond ? passed : failed).push(detail && !cond ? `${name} (${detail})` : name); },
    done(summary) {
      return failed.length
        ? { pass: false, got: `${summary} FAILED: ${failed.join('; ')}` }
        : { pass: true, got: `${summary} Held: ${passed.join(', ')}.` };
    },
  };
}

export { CAPS, wordCount };

/** One record. The id is group plus a two digit number, as in the bank. */
export const rec = (group: ScenarioGroup, num: number, title: string, holdout: boolean, given: string, expect: string, run: Scenario['run'], skip?: string): Scenario => ({
  id: `${group}-${String(num).padStart(2, '0')}`, group, title, holdout, given, expect, ...(skip ? { skip } : {}), run,
});

/* ------------------------------------------------- scripted mind flows */

import type { SimThread } from '../sim/host.js';
import type { Signal } from '../types/world.js';

/** What a small model would return, as JSON, for a scripted run. The words are the record's. */
export const judgeJson = (stakes: Stakes, needs: NeedsThem, sure: Sure, deadline: number | null, o: { action?: string; kind?: string; anchor?: string } = {}) => ({
  situation: 'As the record gives it.', stakes, needs_them: needs, deadline: deadline == null ? null : new Date(deadline).toISOString(), sure,
  action: o.action ?? 'stage', intent_kind: o.kind ?? 'prepare', intent_anchor: o.anchor ?? 'new', reason: 'As the record gives it.',
});
export const writeJson = (o: { kind: string; anchor?: string; text?: string; why?: string; private?: boolean; question?: string; options?: string[]; title?: string; result?: string; data?: Record<string, unknown>; body_md?: string }) => ({
  kind: o.kind, anchor: o.anchor ?? 'new', text: o.text ?? '', why: o.why ?? 'It fits.', private: o.private ?? false, question: o.question ?? '',
  options: o.options ?? [], title: o.title ?? '', result: o.result ?? '', data_json: JSON.stringify(o.data ?? {}), body_md: o.body_md ?? '',
});
let sig = 0;
export const sid = (p = 's'): string => `${p}_${++sig}`;
export const mailSignal = (message: ReturnType<typeof mail>, id = sid('sig')): Signal => ({ kind: 'mail', id, at: message.at, message });
export const thread = (id: string, o: Partial<SimThread> & { at: number; from: string }): SimThread => ({
  thread_id: id, subject: o.subject ?? 'Hello', participants: o.participants ?? [o.from, SELF], read: o.read ?? false, first_at: o.first_at ?? o.at, last_at: o.at,
  last_from: o.from, to_self: o.to_self ?? true, message_count: o.message_count ?? 1, self_replied_at: o.self_replied_at ?? null, other_replies: o.other_replies ?? [],
  ...(o.snippet ? { snippet: o.snippet } : {}),
});
/** Jody's own top-level items on a board: what a person sees as "things Jody made". */
export const jodyTop = (b: BoardSnapshot): Item[] => Object.values(b.items).filter((i) => i.by === 'jody' && !i.parent);
