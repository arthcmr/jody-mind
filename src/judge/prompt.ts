/**
 * Prompts for the two model steps: the Judge (small model, anchored words, no decimals) and the
 * Writer (one move as JSON). The system text is stable so the prefix caches. Everything that
 * changes goes in the user message. Replies are parsed defensively: a bad reply is no reply.
 */
import type { ModelRequest } from '../ports.js';
import type { Action, NeedsThem, Situation, Stakes, Sure, Verdict } from '../types/judge.js';
import { JUDGE_MOVE_KINDS, type Anchor, type MoveDraft, type MoveKind, type ResultKind, type Words } from '../types/move.js';
import type { ZoneName } from '../types/board.js';
import { describeSituation } from '../situation/build.js';
import { CAPS } from '../moves/caps.js';
import type { Prior } from '../priors/priors.js';
import type { WidgetCard } from '../types/catalog.js';
import { WIDGET_LIMITS } from '../catalog/catalog.js';
import { describeShortlist } from '../catalog/shortlist.js';

const STAKES: Stakes[] = ['trivial', 'routine', 'matters', 'serious', 'critical'];
const NEEDS: NeedsThem[] = ['no', 'fyi', 'their_call', 'only_they_can'];
const SURE: Sure[] = ['guess', 'likely', 'sure'];
const ACTIONS: Action[] = ['do', 'stage', 'ask', 'tell', 'hold', 'none'];
const ZONES: ZoneName[] = ['to_sort', 'now', 'later', 'delegate', 'eliminate'];
const RESULTS: ResultKind[] = ['email', 'schedule', 'options', 'plan', 'delegate', 'summary', 'answer'];

export const JUDGE_SYSTEM = `You are the judgment step of Jody, a chief of staff that lives on a person's planning board.
You read one thing that just happened and answer in fixed words. You do not write to the person. Code decides when and how loudly anything is delivered. Your job is to say what this is.

stakes: what is lost if nobody handles it.
- trivial: nothing. routine: a small delay or a little friction. matters: a relationship, a commitment or real money is touched. serious: a customer, a board member or a deadline is at risk. critical: lasting damage within hours.
needs_them: does it need this person in particular.
- no: nobody needs to act. fyi: worth knowing, nothing asked. their_call: a decision that is theirs to make. only_they_can: nobody else can do it and someone is waiting.
sure: how well the evidence supports your reading. guess, likely or sure. If you are filling a gap, say guess.
action: do (reversible and theirs to delegate), stage (prepare it and leave the last step to them), ask (one closed question), tell (a fact), hold (wait for more), none.
deadline: an ISO 8601 time only when the text states one or the calendar fixes one. Otherwise null. Never invent one.
intent: the kind of move that fits, and where it belongs: the id of an offered item, "new", "zone:<name>" or "widget:<key>". To add a widget from a "Could add" list, the kind is widget and the anchor is "widget_new:<key>".

Rules of the office:
- Most things need nothing. "none" is the common answer and a good one.
- Importance is earned by the sender and the stakes, not by capitals or the word urgent.
- Being on CC is for information.
- If it belongs to someone else, it is fyi at most.
- Never infer health, family or motive.
- Adding a widget is rare. Choose it only when the list offers one that fits a matter that will run for days.
Return only the JSON object.`;

export const JUDGE_SCHEMA = {
  name: 'verdict',
  schema: {
    type: 'object', additionalProperties: false,
    required: ['situation', 'stakes', 'needs_them', 'deadline', 'sure', 'action', 'intent_kind', 'intent_anchor', 'reason'],
    properties: {
      situation: { type: 'string', description: 'One short sentence: what is happening.' },
      stakes: { type: 'string', enum: STAKES },
      needs_them: { type: 'string', enum: NEEDS },
      deadline: { type: ['string', 'null'] },
      sure: { type: 'string', enum: SURE },
      action: { type: 'string', enum: ACTIONS },
      intent_kind: { type: 'string', enum: [...JUDGE_MOVE_KINDS] },
      intent_anchor: { type: 'string' },
      reason: { type: 'string', description: '12 words at most.' },
    },
  },
} as const;

export interface JudgeInput {
  situation: Situation;
  /** Who it is from and what they are to the principal, in plain words. */
  from: string;
  text: string;
  case_title?: string;
  already_said: string[];
  offered: { id: string; text: string }[];
  priors: Prior[];
  examples: { text: string; verdict: string }[];
  /** The widget shortlist, five at most. Empty or absent when nothing fits or the widget budget is spent. */
  could_add?: readonly WidgetCard[];
  escalate?: boolean;
  session_id?: string;
  tag?: string;
}

export function judgeRequest(i: JudgeInput): ModelRequest {
  const parts = [
    describeSituation(i.situation),
    i.priors.length ? `Defaults that apply:\n${i.priors.map((p) => `- ${p.when}: ${p.default}`).join('\n')}` : '',
    i.examples.length ? `Examples:\n${i.examples.map((e) => `${e.text}\n=> ${e.verdict}`).join('\n\n')}` : '',
    i.case_title ? `This belongs to an open matter: ${i.case_title}.` : '',
    i.already_said.length ? `Jody already said:\n${i.already_said.map((s) => `- ${s}`).join('\n')}` : '',
    i.offered.length ? `Items it could belong beside:\n${i.offered.map((o) => `- ${o.id}: ${o.text}`).join('\n')}` : 'No existing item fits.',
    describeShortlist((i.could_add ?? []).slice(0, WIDGET_LIMITS.candidates)),
    `From: ${i.from}\n---\n${i.text.slice(0, 4000)}\n---`,
  ];
  return {
    lane: i.escalate ? 'judge_escalated' : 'judge', system: JUDGE_SYSTEM, cache: true,
    messages: [{ role: 'user', content: parts.filter(Boolean).join('\n\n') }],
    schema: JUDGE_SCHEMA, max_tokens: 400, temperature: 0,
    ...(i.session_id ? { session_id: i.session_id } : {}), ...(i.tag ? { tag: i.tag } : {}),
  };
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const oneOf = <T extends string>(v: unknown, set: readonly T[]): T | null => (typeof v === 'string' && (set as readonly string[]).includes(v) ? (v as T) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function parseAnchor(v: unknown, offered: string[]): Anchor | 'new' {
  if (obj(v)) {
    const o = obj(v)!;
    if (typeof o.item === 'string' && offered.includes(o.item)) return { item: o.item };
    if (oneOf(o.zone, ZONES)) return { zone: o.zone as ZoneName };
    if (typeof o.widget === 'string') return { widget: o.widget };
    if (typeof o.section === 'string' && offered.includes(o.section)) return { section: o.section };
    if (o.surface === 'bubble' || o.surface === 'chat' || o.surface === 'notification') return { surface: o.surface };
    return 'new';
  }
  const s = str(v).trim();
  if (s.startsWith('zone:') && oneOf(s.slice(5), ZONES)) return { zone: s.slice(5) as ZoneName };
  if (s.startsWith('widget:')) return { widget: s.slice(7) };
  if (s === 'bubble' || s === 'chat') return { surface: s };
  if (offered.includes(s)) return { item: s };
  return 'new';
}

/** Null when the reply is not a verdict. The caller then falls back to the code judge. */
export function parseVerdict(json: unknown, offered: string[]): Verdict | null {
  const o = obj(json);
  if (!o) return null;
  const stakes = oneOf(o.stakes, STAKES), needs = oneOf(o.needs_them, NEEDS), sure = oneOf(o.sure, SURE), action = oneOf(o.action, ACTIONS);
  let kind = oneOf(o.intent_kind, JUDGE_MOVE_KINDS as readonly MoveKind[]) ?? 'none';
  if (!stakes || !needs || !sure || !action) return null;
  // "widget_new:<key>" names a catalog card. The key is checked against the shortlist by the caller, never trusted here.
  const rawAnchor = str(o.intent_anchor).trim();
  const named = rawAnchor.startsWith('widget_new:');
  if (named) kind = 'widget';
  const recipe = named ? rawAnchor.slice('widget_new:'.length).trim().slice(0, 60) : '';
  const at = typeof o.deadline === 'string' ? Date.parse(o.deadline) : NaN;
  return {
    situation: str(o.situation), stakes, needs_them: needs, deadline: Number.isFinite(at) ? at : null, sure, action,
    intent: kind === 'widget' ? { kind, anchor: 'new', recipe } : { kind, anchor: parseAnchor(o.intent_anchor, offered) }, reason: str(o.reason),
  };
}

export const WRITER_SYSTEM = `You are the hands of Jody, a chief of staff that lives on a person's planning board.
You make one move on the board. A move is a change the person can see and take back. Words are optional and short. Jody does not chat.

Kinds:
- note: a few words attached to an existing item. ${CAPS.note} words at most.
- place: a new sticky note in a zone. ${CAPS.note} words at most.
- ask: one closed question on an item. ${CAPS.question} words, two or three options of ${CAPS.option} words. The first option is the one you recommend.
- prepare: work done for them (a draft email, a schedule, options, a plan, a summary, an answer) as a task with a result card. The last step stays theirs.
- propose: a change to something of theirs, shown as a ghost they accept or decline.
- page: longer writing, as a document. Only when asked for or when it cannot be shorter.
- say: one line in Jody's bubble. ${CAPS.line} words at most. Only when they asked a question.
- none: nothing is the right move more often than not.

Rules:
- Use only facts from the evidence. Every number, date, time and name you write must appear there, written the same way. If it is not there, leave it out.
- No arithmetic. No rounding. Keep currencies and units.
- No greetings, no "I", no praise, no explanation of what you are doing.
- Say it once. If Jody already said it, choose none.
- Anything about a person is plain facts, never a judgment of them, and set private to true.
- "why" is ${CAPS.why} words at most: the reason this is here.
Return only the JSON object.`;

export const WRITER_SCHEMA = {
  name: 'move',
  schema: {
    type: 'object', additionalProperties: false,
    required: ['kind', 'anchor', 'text', 'why', 'private', 'question', 'options', 'title', 'result', 'data_json', 'body_md'],
    properties: {
      kind: { type: 'string', enum: ['none', 'note', 'place', 'ask', 'prepare', 'propose', 'page', 'say'] },
      anchor: { type: 'string', description: 'An offered item id, "new", "zone:<name>" or "widget:<key>".' },
      text: { type: 'string', description: 'The words on the move. Empty when the kind carries none.' },
      why: { type: 'string' },
      private: { type: 'boolean' },
      question: { type: 'string', description: 'For ask. Otherwise empty.' },
      options: { type: 'array', items: { type: 'string' }, description: 'For ask. Otherwise empty.' },
      title: { type: 'string', description: 'For prepare and page. Otherwise empty.' },
      result: { type: 'string', enum: [...RESULTS, ''], description: 'For prepare. Otherwise empty.' },
      data_json: { type: 'string', description: 'For prepare: the result card as a JSON object string, e.g. {"to":"..","subject":"..","body":".."}. Otherwise empty.' },
      body_md: { type: 'string', description: 'For page. Otherwise empty.' },
    },
  },
} as const;

export interface WriterInput {
  situation: Situation;
  /** What the judge decided, in words. Empty when the person asked directly. */
  verdict?: Verdict;
  /** What the person typed or handed over, when they asked. */
  instruction?: string;
  evidence: string[];
  computed: string[];
  already_said: string[];
  offered: { id: string; text: string }[];
  style: { preferred_length: number; explanation_appetite: number };
  /** Tokens the last attempt used that are not in the evidence. */
  remove?: string[];
  session_id?: string;
  tag?: string;
}

export function writerRequest(i: WriterInput): ModelRequest {
  const v = i.verdict;
  const parts = [
    describeSituation(i.situation),
    i.instruction ? `They asked: ${i.instruction}` : v ? `The judgment: ${v.situation} Stakes ${v.stakes}. Needs them: ${v.needs_them.replace(/_/g, ' ')}. Do: ${v.action}. Suggested kind: ${v.intent.kind}.` : '',
    `Evidence:\n${i.evidence.filter(Boolean).map((e) => `- ${e.slice(0, 1500)}`).join('\n')}`,
    i.computed.length ? `Computed by code, safe to use as written:\n${i.computed.map((c) => `- ${c}`).join('\n')}` : '',
    i.already_said.length ? `Jody already said:\n${i.already_said.map((s) => `- ${s}`).join('\n')}` : '',
    i.offered.length ? `Items it could belong beside:\n${i.offered.map((o) => `- ${o.id}: ${o.text}`).join('\n')}` : 'No existing item fits. Use "new".',
    i.style.preferred_length < 0.35 ? 'They like it short.' : '',
    i.remove?.length ? `Your last attempt used things that are not in the evidence: ${i.remove.join(', ')}. Write it again without them.` : '',
  ];
  return {
    lane: 'writer', system: WRITER_SYSTEM, cache: true,
    messages: [{ role: 'user', content: parts.filter(Boolean).join('\n\n') }],
    schema: WRITER_SCHEMA, max_tokens: 900, temperature: 0.3,
    ...(i.session_id ? { session_id: i.session_id } : {}), ...(i.tag ? { tag: i.tag } : {}),
  };
}

/** Turn the writer's flat JSON into a draft. Null when it is not usable. */
export function parseDraft(json: unknown, offered: string[]): MoveDraft | null {
  const o = obj(json);
  if (!o) return null;
  const kind = oneOf(o.kind, ['none', 'note', 'place', 'ask', 'prepare', 'propose', 'page', 'say'] as const);
  if (!kind) return null;
  const a = parseAnchor(o.anchor, offered);
  const anchor: Anchor | undefined = a === 'new' ? undefined : a;
  const text = str(o.text).trim();
  const words: Words | undefined = text ? { form: kind === 'say' && text.split(/\s+/).length > CAPS.line ? 'prose' : 'line', text } : undefined;
  const common = { kind, ...(anchor ? { anchor } : {}), ...(words ? { words } : {}), why: str(o.why), private: o.private === true } satisfies MoveDraft;
  switch (kind) {
    case 'ask': {
      const options = Array.isArray(o.options) ? o.options.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];
      return { ...common, payload: { question: str(o.question) || text, options: options.map((label) => ({ label })), default_index: 0, default_at: null } };
    }
    case 'prepare': {
      let data: Record<string, unknown> = {};
      try { data = obj(JSON.parse(str(o.data_json) || '{}')) ?? {}; } catch { return null; }
      const result = oneOf(o.result, RESULTS);
      if (!result) return null;
      return { ...common, payload: { title: str(o.title), result, stage: 'review', data } };
    }
    case 'page': return { ...common, payload: { title: str(o.title), body_md: str(o.body_md), folder: 'jody' } };
    case 'say': return { ...common, anchor: { surface: 'bubble' }, payload: { refs: anchor && 'item' in anchor ? [anchor.item] : [] } };
    // A model never writes ops. A proposal from a model has no change, so it is dropped to a note.
    case 'propose': return { ...common, kind: anchor ? 'note' : 'place', payload: {} };
    default: return { ...common, payload: kind === 'none' ? undefined : {} };
  }
}
