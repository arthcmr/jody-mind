/**
 * The mind. One pipeline for everything that happens: a message, a calendar change, a finding
 * from a detector, a gesture on the board, something the person typed.
 *
 *   situation -> noise -> case -> already knows -> judge -> rung -> write -> validate
 *             -> hold or compile -> apply -> journal -> ledgers
 *
 * Code owns every step but two: the judge's reading and the writer's words, and both are checked
 * by code before anything reaches the board. With no model connected the code judge and the
 * templates run instead, so the gates, the board watcher and the detectors still work.
 */
import type { Ports, ModelReply, ModelRequest } from './ports.js';
import { isJodys, textOf as itemText, type BoardSnapshot, type SourceRef } from './types/board.js';
import type { Budgets, Ruling, Situation, Verdict, WakeUpRule, StyleProfile } from './types/judge.js';
import type { Anchor, Correction, Move, MoveDraft, MoveKind, MoveOf, Payloads, Presence, Rung } from './types/move.js';
import type { Insight, Person, Signal } from './types/world.js';
import { buildSituation } from './situation/build.js';
import { askedDirectly, signalNoise } from './priors/noise.js';
import { priorsFor } from './priors/priors.js';
import { createCases, type Case, type Cases } from './cases/cases.js';
import { createLedgers, type Ledgers, type OutcomeKind } from './ledgers/ledgers.js';
import { alreadyKnows } from './knows/alreadyKnows.js';
import { DEFAULT_BUDGETS, DEFAULT_TABLE, rule, type RungTable } from './judge/rung.js';
import { heuristicVerdict } from './judge/heuristic.js';
import { evidenceOf, senderName, senderOf, textOf as signalText, titleOf, type Evidence } from './judge/evidence.js';
import { judgeRequest, parseDraft, parseVerdict, writerRequest } from './judge/prompt.js';
import { reversibilityOf, resolveAutonomy, earned } from './moves/autonomy.js';
import { compile, metaOf, resolveProposal } from './moves/compile.js';
import { createJournal, type Journal } from './moves/journal.js';
import { agentTxn } from './moves/ops.js';
import { validate, type ValidateContext } from './moves/validate.js';
import type { GroundingContext } from './moves/grounding.js';
import { watchItem } from './detectors/board.js';
import { applyLearning } from './learn/shifts.js';
import type { Detector } from './detectors/types.js';
import { DAY, MIN, clock12, dayLabel } from './util/time.js';
import { newId, overlap, truncateWords, wordCount } from './util/text.js';
import { CAPS } from './moves/caps.js';
import type { WidgetCard } from './types/catalog.js';
import { createCatalog, missingNeeds, recipeKeyOf, widgetKeysOn } from './catalog/catalog.js';
import { contextTags, shortlistWidgets, widgetAsked } from './catalog/shortlist.js';
import { createWidgetLedger, type WidgetLedger } from './catalog/events.js';
import { rowShowing, sourceIds } from './knows/alreadyKnows.js';

export interface MindConfig {
  principal: { name: string; role: string; email: string; working_hours?: [string, string]; brief_at?: string; style?: StyleProfile };
  tz: string;
  /** Where Jody's meta lives on an item. 'data' works with the kit as it is today. */
  metaIn?: 'item' | 'data';
  budgets?: Partial<Budgets>;
  table?: RungTable;
  wake_ups?: WakeUpRule[];
  access?: { connected: string[]; missing: string[] };
  holidays?: string[];
  detectors?: Detector[];
  /** An opaque id for sticky model routing. Never a name or an email. */
  session_id?: string;
  /** How long an item must be still before Jody reacts to it. Two seconds by default. */
  settle_ms?: number;
  /** Days before one of Jody's untouched notes fades. */
  note_age_days?: number;
  /** Names that are always fine to write: products, the company. */
  allow_names?: string[];
  /** Solved examples for the judge prompt. The holdout set is never passed here. */
  examples?: { text: string; verdict: string; tags?: string[] }[];
  /** Until this time the person is in their first week with Jody. Adds the `first_week` tag to the widget shortlist. */
  first_week_until?: number;
}

export type DecisionOutcome = 'noise' | 'known' | 'quiet' | 'held' | 'delivered' | 'blocked' | 'answered' | 'learned';

/** The record of one signal: what came in, each gate it met, and what happened. */
export interface Decision {
  id: string;
  signal_id: string;
  signal_kind: Signal['kind'];
  at: number;
  title: string;
  from?: string;
  outcome: DecisionOutcome;
  steps: { step: string; detail: string }[];
  case_id?: string;
  judged_by?: 'code' | 'rules' | 'model';
  ruling?: Ruling;
  /** Recipe keys of the widgets the Judge could have added this turn, best first. */
  shortlist?: string[];
  moves: Move[];
  corrections: Correction[];
  presence: Presence[];
  model_calls: { lane: string; model: string; ms: number; cost_usd: number; in: number; out: number; cached: number }[];
}

export interface HeldMove {
  id: string;
  move: Move;
  signal_id: string;
  decision_id: string;
  evidence: GroundingContext;
  fact: string;
  deliver_at: number;
  reason: string;
  held_at: number;
}

export type MindEvent =
  | { type: 'decision'; decision: Decision }
  | { type: 'presence'; presence: Presence; move: Move }
  /** Something for the host to run with its own tools: a draft, a calendar hold. */
  | { type: 'action'; move_id: string; item: string; action: { label: string; kind: string } };

export interface DaySummary { came_in: number; filtered: number; already_knew: number; quiet: number; waiting: number; reached: number; on_board_quietly: number; handled_while_waiting: number; nudges: number; model_calls: number; cost_usd: number }

export interface Mind {
  /** Feed one thing that happened. Resolves with what Jody decided. */
  ingest(signal: Signal): Promise<Decision>;
  /** Advance time: release what was held, react to settled board items, tidy old notes. */
  tick(): Promise<Decision[]>;
  /** Run the detectors and feed what they find through the pipeline. */
  scan(): Promise<Decision[]>;
  /** The person typed something to Jody, optionally about an item. */
  ask(text: string, item?: string): Promise<Decision>;
  /** Take one of Jody's moves back. */
  undo(move_id: string): boolean;
  /** Accept or decline a proposal ghost. */
  resolve(ghost_id: string, accept: boolean): boolean;
  /** The person tapped the action chip on one of Jody's notes. */
  act(item_id: string): boolean;
  situation(): Promise<Situation>;
  decisions(): Decision[];
  held(): HeldMove[];
  summary(): DaySummary;
  /** A connected account was removed: delete everything derived from it. */
  forget(source: string): number;
  on(fn: (e: MindEvent) => void): () => void;
  /** The widget library as the mind reads it: the cards that passed their check. */
  catalog(): WidgetCard[];
  /** Widget item ids in the order a host should refresh them: pinned first, then in view, then the rest. */
  refreshOrder(): string[];
  readonly widgets: WidgetLedger;
  readonly journal: Journal;
  readonly cases: Cases;
  readonly ledgers: Ledgers;
  readonly config: MindConfig;
}

const WHY_MAX = CAPS.why;
const cleanSubject = (s: string) => s.replace(/^((re|fwd?|fw):\s*)+/i, '').trim();
const firstName = (n: string) => n.split(/\s+/)[0] ?? n;

export function createMind(ports: Ports, config: MindConfig): Mind {
  const { clock, store } = ports;
  const self = config.principal.email;
  const metaIn = config.metaIn ?? 'item';
  const budgets: Budgets = { ...DEFAULT_BUDGETS, ...config.budgets };
  const table = config.table ?? DEFAULT_TABLE;
  const settle = config.settle_ms ?? 2000;
  // Keeps a person's calls on one provider so the cached prefix is reused. An opaque id, never an email.
  const session = config.session_id ?? 'jody';
  const cases = createCases(store);
  const journal = createJournal(store);
  const ledgers = createLedgers(store, config.tz);
  const widgets = createWidgetLedger(store, config.tz);
  const listeners = new Set<(e: MindEvent) => void>();
  const log: Decision[] = [];
  /** Items waiting to be still: item id -> last change. In memory only. */
  const pending = new Map<string, number>();
  const emit = (e: MindEvent) => listeners.forEach((fn) => fn(e));
  const trace = (step: string, detail: Record<string, unknown>) => ports.trace?.({ at: clock.now(), step, detail });

  const people = () => ports.people.all();
  const board = () => ports.board.snapshot();
  const catalog = createCatalog(ports.catalog, trace);
  /** The widget rules for a validation. Nothing when the host has no catalog, so validation is as before. */
  const rules = (shortlist: readonly string[] = []): Pick<ValidateContext, 'widgets'> =>
    catalog.present ? { widgets: { card: (k) => catalog.card(k), shortlist, proposed_today: widgets.proposedToday(clock.now()) } } : {};
  const firstWeek = () => config.first_week_until != null && clock.now() < config.first_week_until;
  /** Context tags that matched a widget move's card, kept until the move lands so the ledger can record them. */
  const moveTags = new Map<string, string[]>();

  async function situationNow(): Promise<Situation> {
    const now = clock.now();
    const events = await ports.calendar.events(now - DAY, now + 7 * DAY);
    const c = ledgers.counters(now);
    return buildSituation({
      now, tz: config.tz, events, attention: ports.attention.read(), board: board(), principal: config.principal,
      counters: { nudges_today: c.nudges, last_nudge_at: c.last_nudge_at, questions_today: c.questions, reactions_today: c.reactions },
      last_outputs: ledgers.outputs(), access: config.access ?? { connected: [], missing: [] }, ...(config.holidays ? { holidays: config.holidays } : {}),
      ...(catalog.present ? { catalog: catalog.cards() } : {}),
    });
  }

  function open(signal: Signal): Decision {
    const d: Decision = {
      id: newId('dec'), signal_id: signal.id, signal_kind: signal.kind, at: clock.now(), title: titleOf(signal),
      outcome: 'quiet', steps: [], moves: [], corrections: [], presence: [], model_calls: [],
    };
    const who = senderName(signal, people());
    if (who) d.from = who;
    return d;
  }
  const step = (d: Decision, name: string, detail: string) => { d.steps.push({ step: name, detail }); trace(name, { signal: d.signal_id }); };
  function close(d: Decision, outcome: DecisionOutcome): Decision {
    d.outcome = outcome;
    log.push(d);
    if (log.length > 1000) log.splice(0, log.length - 1000);
    emit({ type: 'decision', decision: d });
    return d;
  }

  async function model(req: ModelRequest, d: Decision): Promise<ModelReply | null> {
    if (!ports.model) return null;
    try {
      const r = await ports.model.complete(req);
      d.model_calls.push({ lane: req.lane, model: r.model, ms: r.ms, cost_usd: r.usage.cost_usd, in: r.usage.in, out: r.usage.out, cached: r.usage.cached });
      ledgers.bump(clock.now(), 'model_calls');
      if (r.usage.cost_usd) ledgers.bump(clock.now(), 'cost_usd', r.usage.cost_usd);
      return r;
    } catch (err) {
      // The message of a model error can carry request text, so only its name is kept.
      step(d, 'model', `The ${req.lane} call failed (${err instanceof Error ? err.name : 'error'}). Falling back to code.`);
      return null;
    }
  }

  function caseKind(signal: Signal, sender?: Person): string {
    if (signal.kind === 'insight') return `insight.${signal.insight.detector}`;
    if (signal.kind === 'mail' || signal.kind === 'chat') return `${signal.kind}.${sender?.role ?? 'unknown'}`;
    if (signal.kind === 'calendar') return `calendar.${signal.change}`;
    return signal.kind;
  }

  /** Items the judge and writer may anchor to: the case's item, the insight's anchor, and close matches in view. */
  function offeredFor(signal: Signal, c: Case | undefined, b: BoardSnapshot, s: Situation): { id: string; text: string }[] {
    const ids = new Set<string>();
    if (c?.item_id && b.items[c.item_id]) ids.add(c.item_id);
    if (signal.kind === 'insight' && signal.insight.anchor && 'item' in signal.insight.anchor && b.items[signal.insight.anchor.item]) ids.add(signal.insight.anchor.item);
    if (signal.kind === 'ask' && signal.item && b.items[signal.item]) ids.add(signal.item);
    const title = c?.title || titleOf(signal);
    for (const id of s.attention.looking_at) {
      const it = b.items[id];
      if (ids.size >= 5) break;
      if (it && !it.parent && it.type !== 'widget' && overlap(itemText(it), title) >= 0.5) ids.add(id);
    }
    return [...ids].map((id) => ({ id, text: truncateWords(itemText(b.items[id]!), 16) }));
  }

  /** The owner of a matter, when the org map says someone other than the principal owns it. */
  function ownerOf(text: string): Person | undefined {
    const low = text.toLowerCase();
    return people().find((p) => p.role !== 'self' && p.owns?.some((o) => low.includes(o.toLowerCase())));
  }

  /** A line built by code from the signal's own fields. The fallback when no model writes. */
  function templateDraft(signal: Signal, v: Verdict, now: number): MoveDraft | null {
    const who = firstName(senderName(signal, people()));
    const when = (at: number) => `${dayLabel(at, now, config.tz)} ${clock12(at, config.tz)}`;
    const zone: Anchor = { zone: v.needs_them === 'only_they_can' || (v.deadline != null && v.deadline - now < DAY) ? 'now' : 'to_sort' };
    switch (signal.kind) {
      case 'insight': {
        const i = signal.insight;
        const why = truncateWords(`Found by ${i.detector.replace(/^board\./, 'reading your ').replace(/[._]/g, ' ')}`, WHY_MAX).replace(/\.$/, '');
        const words = { form: 'line' as const, text: i.line };
        if (i.anchor && 'item' in i.anchor)
          return { kind: 'note', anchor: i.anchor, words, payload: i.action ? { action: { label: i.action.label, kind: i.action.kind } } : {}, why };
        // A finding about an event sits on the calendar, pointing at its row.
        if (i.anchor && 'widget' in i.anchor) return { kind: 'note', anchor: i.anchor, words, payload: { ...(i.sources[0] ? { link: i.sources[0].id } : {}), ...(i.action ? { action: { label: i.action.label, kind: i.action.kind } } : {}) }, why };
        return { kind: 'place', anchor: i.anchor ?? zone, words, payload: i.action ? { links: [] } : {}, why };
      }
      case 'mail': {
        const subject = cleanSubject(signal.message.subject);
        const text = v.needs_them === 'fyi' || v.needs_them === 'no' ? `${who}: ${subject}` : `${who} is waiting on you: ${subject}`;
        return { kind: 'place', anchor: zone, words: { form: 'line', text: truncateWords(text, CAPS.note) }, payload: {}, why: truncateWords(v.reason, WHY_MAX) };
      }
      case 'calendar': {
        const e = signal.event;
        const title = truncateWords(e.title, 6).replace(/\.$/, '');
        const text = signal.change === 'cancelled' ? `${title} was cancelled.` : `${who ? `${who} invited you: ` : ''}${title}, ${when(e.start)}.`;
        return { kind: 'place', anchor: zone, words: { form: 'line', text: truncateWords(text, CAPS.note) }, payload: {}, why: truncateWords(v.reason, WHY_MAX) };
      }
      case 'chat':
        return { kind: 'place', anchor: zone, words: { form: 'line', text: truncateWords(`${who}: ${signal.message.text}`, CAPS.note) }, payload: {}, why: truncateWords(v.reason, WHY_MAX) };
      default: return null;
    }
  }

  /** Fill the fields code owns and give the payload the shape its kind needs. */
  function toMove(draft: MoveDraft, o: { case_id: string | null; instructed: boolean; rung: Rung; deliver_at: number | null; sources: SourceRef[]; history_kind: string }): Move | null {
    const kind = draft.kind;
    const reversibility = reversibilityOf(draft.tool ? { tool: draft.tool } : undefined);
    const history = ledgers.outcomes().filter((x) => x.case_kind === o.history_kind && x.move_kind === kind)
      .flatMap((x) => (x.outcome === 'approved_unchanged' || x.outcome === 'approved_edited' || x.outcome === 'undone' || x.outcome === 'declined' ? [{ outcome: x.outcome, at: x.at }] : []));
    const base = {
      id: newId('mv'), case_id: o.case_id, instructed: o.instructed, why: draft.why?.trim() || 'It came in for you.',
      sources: o.sources, reversibility, autonomy: resolveAutonomy({ reversibility, instructed: o.instructed, earned: reversibility === 'reversible' && earned(history) }),
      rung: o.rung, deliver_at: o.deliver_at,
      ...(draft.anchor ? { anchor: draft.anchor } : {}), ...(draft.words ? { words: draft.words } : {}), ...(draft.private ? { private: true } : {}),
    };
    const p = (draft.payload ?? {}) as Record<string, unknown>;
    switch (kind) {
      case 'none': return { ...base, kind, payload: undefined };
      case 'note': return { ...base, kind, payload: p as Payloads['note'] };
      case 'place': return { ...base, kind, payload: p as Payloads['place'] };
      case 'say': return { ...base, kind, anchor: { surface: 'bubble' }, payload: { refs: Array.isArray(p.refs) ? (p.refs as string[]) : [] } };
      case 'ask': return Array.isArray(p.options) ? { ...base, kind, payload: p as unknown as Payloads['ask'] } : null;
      case 'prepare': return typeof p.title === 'string' ? { ...base, kind, payload: p as unknown as Payloads['prepare'] } : null;
      case 'page': return typeof p.body_md === 'string' ? { ...base, kind, payload: p as unknown as Payloads['page'] } : null;
      case 'refresh': return { ...base, kind, payload: { data: (p.data as Record<string, unknown>) ?? {} } };
      case 'propose': return Array.isArray(p.change) ? { ...base, kind, payload: p as unknown as Payloads['propose'] } : null;
      case 'gather': return Array.isArray(p.items) ? { ...base, kind, payload: p as unknown as Payloads['gather'] } : null;
      case 'act': return Array.isArray(p.ops) ? { ...base, kind, payload: p as unknown as Payloads['act'] } : null;
      case 'notify': return typeof p.open === 'string' ? { ...base, kind, anchor: { surface: 'notification' }, payload: p as unknown as Payloads['notify'] } : null;
      case 'retire': return Array.isArray(p.items) ? { ...base, kind, payload: p as unknown as Payloads['retire'] } : null;
      // A widget is added, asked for or not (unasked: with a note, one a day). Code decides, never the model.
      case 'widget': return typeof p.recipe === 'string' ? { ...base, kind, autonomy: 'auto', payload: p as unknown as Payloads['widget'] } : null;
    }
    return null;
  }

  /** What the person did with a move, with the verdict it came from, for learning. */
  function recordOutcome(entry: { move_id: string; case_id: string | null; kind: MoveKind; rung: Rung }, outcome: OutcomeKind, at: number): Case | undefined {
    const cs = entry.case_id ? cases.get(entry.case_id) : undefined;
    const v = store.get<Pick<Verdict, 'stakes' | 'needs_them' | 'sure'>>('verdict', entry.move_id);
    ledgers.outcome({ at, move_id: entry.move_id, case_kind: cs?.kind ?? 'unknown', move_kind: entry.kind, rung: entry.rung, outcome, ...(v ? { stakes: v.stakes, needs_them: v.needs_them, sure: v.sure } : {}) });
    return cs;
  }

  /** What became of a widget Jody added (removed, undone, marked wrong): the ledger keeps it by recipe key. */
  function widgetOutcome(entry: { move_id: string; kind: MoveKind }, outcome: OutcomeKind, at: number): void {
    if (entry.kind !== 'widget') return;
    const key = widgets.keyOfMove(entry.move_id);
    if (!key) return;
    if (outcome === 'approved_unchanged' || outcome === 'approved_edited') widgets.record({ at, key, event: 'accepted', move_id: entry.move_id });
    else if (outcome === 'declined' || outcome === 'removed' || outcome === 'undone' || outcome === 'marked_wrong') widgets.record({ at, key, event: outcome === 'removed' || outcome === 'undone' ? 'removed' : 'declined', move_id: entry.move_id });
  }

  const shown = (m: Move): string =>
    [m.words?.text, m.kind === 'ask' ? m.payload.question : '', m.kind === 'prepare' || m.kind === 'page' ? m.payload.title : ''].filter(Boolean).join(' ');

  /** Put a validated move on the board and record it everywhere it needs to be. */
  function deliver(m: Move, d: Decision, fact?: string): string[] {
    const now = clock.now();
    const b = board();
    const c = compile(m, b, { now, metaIn, card: (k) => catalog.card(k) });
    if (c.txn.ops.length) ports.board.apply(c.txn);
    journal.record(c, now);
    if (m.kind === 'widget') {
      const tags = moveTags.get(m.id);
      moveTags.delete(m.id);
      widgets.record({ at: now, key: m.payload.recipe, event: m.instructed ? 'added' : 'proposed', move_id: m.id, ...(tags ? { tags } : {}) });
    }
    d.moves.push(m);
    d.presence.push(c.presence);
    emit({ type: 'presence', presence: c.presence, move: m });
    const text = fact ?? shown(m);
    if (m.case_id && m.kind !== 'retire') {
      const top = c.created.map((id) => c.txn.ops.find((o) => o.op === 'add' && o.item.id === id)).find((o) => o?.op === 'add' && !o.item.parent);
      const cs = cases.get(m.case_id);
      const anchored = m.anchor && 'item' in m.anchor ? m.anchor.item : undefined;
      cases.recordSaid(m.case_id, { fact: text, at: now, move_id: m.id, rung: m.rung },
        cs?.item_id && b.items[cs.item_id] ? undefined : top?.op === 'add' ? top.item.id : anchored ?? cs?.item_id ?? null);
    }
    if (m.kind !== 'retire') ledgers.recordOutput(m.kind, text, now);
    if (m.kind === 'ask' && !m.instructed) { ledgers.bump(now, 'questions'); ledgers.recordAsked(m.payload.question, now); }
    return c.created;
  }

  function hold(m: Move, d: Decision, ev: GroundingContext, fact: string, at: number, reason: string): void {
    const h: HeldMove = { id: m.id, move: m, signal_id: d.signal_id, decision_id: d.id, evidence: ev, fact, deliver_at: at, reason, held_at: clock.now() };
    store.put('held', h.id, h, { ttl_ms: 7 * DAY, source: m.sources.some((s) => s.kind === 'mail' || s.kind === 'calendar' || s.kind === 'drive') ? 'google' : 'jody' });
    ledgers.bump(clock.now(), 'held');
    step(d, 'hold', reason);
  }

  /** Validate, then hold or deliver. Returns the outcome for the decision. */
  function land(m: Move, d: Decision, s: Situation, ev: GroundingContext, offered: string[], fact: string, caseItem?: string, shortlist: readonly string[] = []): { outcome: DecisionOutcome; missing?: string[] } {
    const now = clock.now();
    const v = validate(m, { board: board(), situation: s, budgets, offered, ...(caseItem ? { case_item: caseItem } : {}), evidence: ev, ...rules(shortlist) });
    d.corrections.push(...v.corrections);
    for (const c of v.corrections) step(d, c.rule, c.detail);
    if (!v.move) { ledgers.bump(now, 'blocked'); return { outcome: 'blocked', ...(v.missing ? { missing: v.missing } : {}) }; }
    const move = v.move;
    if (move.kind === 'none') return { outcome: 'quiet' };
    if (move.kind === 'ask' && !move.instructed && ledgers.wasAsked(move.payload.question, now)) {
      step(d, 'asked', 'This was asked in the last seven days, so it is not asked again.');
      return { outcome: 'quiet' };
    }
    if (v.held) { hold(move, d, ev, fact, v.until ?? Math.max(s.next_reachable.at, now + 30 * MIN), 'A validator held it for a better moment.'); return { outcome: 'held' }; }
    if (move.deliver_at != null && move.deliver_at > now) {
      hold(move, d, ev, fact, move.deliver_at, move.rung === 2 ? 'It can wait: it rides with the next brief.' : 'Held until they can be reached without interrupting.');
      return { outcome: 'held' };
    }
    const created = deliver(move, d, fact);
    loud(move, created, d, s, ev);
    count(move, now);
    return { outcome: 'delivered' };
  }

  function count(m: Move, now: number): void {
    if (m.rung >= 3 || m.instructed) ledgers.bump(now, 'reached'); else ledgers.bump(now, 'ambient');
    if (m.rung >= 4) ledgers.nudged(now);
  }

  /** Rung 4 adds one line in the bubble. Rung 5 adds a notification. Both point at the item. */
  function loud(m: Move, created: string[], d: Decision, s: Situation, ev: GroundingContext): void {
    if (m.rung < 4 || m.kind === 'say' || m.kind === 'notify') return;
    const b = board();
    const item = created.find((id) => b.items[id] && !b.items[id]!.parent) ?? (m.anchor && 'item' in m.anchor ? m.anchor.item : undefined);
    const text = truncateWords(shown(m), CAPS.line);
    if (!item || !text) return;
    const common = { id: newId('mv'), case_id: m.case_id, instructed: false, why: m.why, sources: m.sources, reversibility: 'own' as const, autonomy: 'auto' as const, rung: m.rung, deliver_at: null, ...(m.private ? { private: true } : {}) };
    const extra: Move = m.rung >= 5
      ? { ...common, kind: 'notify', anchor: { surface: 'notification' }, words: { form: 'line', text }, payload: { title: truncateWords(text, 8).replace(/\.$/, ''), open: item } }
      : { ...common, kind: 'say', anchor: { surface: 'bubble' }, words: { form: 'line', text }, payload: { refs: [item] } };
    const v = validate(extra, { board: b, situation: s, budgets, offered: [], evidence: ev, ...rules() });
    d.corrections.push(...v.corrections);
    if (v.move && !v.held) deliver(v.move, d, text);
  }

  async function write(signal: Signal, d: Decision, s: Situation, v: Verdict | undefined, ev: Evidence, offered: { id: string; text: string }[], said: string[], remove?: string[], instruction?: string): Promise<MoveDraft | null> {
    const r = await model(writerRequest({
      situation: s, ...(v ? { verdict: v } : {}), ...(instruction ? { instruction } : {}), evidence: ev.evidence, computed: ev.computed, already_said: said, offered,
      style: s.principal.style, ...(remove ? { remove } : {}), session_id: `${session}:writer`, tag: `${signal.id}:write${remove ? ':repair' : ''}`,
    }), d);
    if (!r) return null;
    const draft = parseDraft(r.json, offered.map((o) => o.id));
    if (!draft) step(d, 'write', 'The writer did not return a usable move.');
    return draft;
  }

  async function pipeline(signal: Exclude<Signal, { kind: 'board' } | { kind: 'ask' }>): Promise<Decision> {
    const now = clock.now();
    const d = open(signal);
    ledgers.bump(now, 'came_in');
    const sender = senderOf(signal, people());

    // 1. Noise never reaches a model.
    const noise = signalNoise(signal, self, sender);
    // An automatic reply is not an answer. When Jody has an item waiting on that thread, it says so there.
    if (noise?.prior === 'mail.auto_reply_is_not_an_answer' && signal.kind === 'mail') {
      const waiting = cases.byKey(`thread:${signal.message.thread_id}`);
      const b0 = board();
      if (waiting?.status === 'open' && waiting.item_id && b0.items[waiting.item_id]) {
        const s0 = await situationNow();
        const ev0 = evidenceOf(signal, people(), now, config.tz);
        const until = /\buntil ((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.? \d{1,2}|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)\b/.exec(signalText(signal))?.[1];
        const who = firstName(senderName(signal, people()));
        const line = `${who} is out${until ? ` until ${until}` : ''}. The reply is automatic.`;
        d.case_id = waiting.id;
        step(d, 'noise', 'An automatic reply. The matter still waits, so the item says so.');
        const m0 = toMove({ kind: 'note', anchor: { item: waiting.item_id }, words: { form: 'line', text: line }, payload: {}, why: 'An automatic reply is not an answer.' },
          { case_id: waiting.id, instructed: false, rung: 1, deliver_at: null, sources: ev0.sources, history_kind: waiting.kind });
        const r0 = m0 ? land(m0, d, s0, { evidence: ev0.evidence, computed: [...ev0.computed, line] }, [waiting.item_id], line, undefined) : { outcome: 'blocked' as const };
        return close(d, r0.outcome);
      }
    }
    if (noise) { step(d, 'noise', noise.reason); ledgers.bump(now, 'noise'); return close(d, 'noise'); }

    const s = await situationNow();
    const c = cases.attach(signal, caseKind(signal, sender), signal.kind === 'chat' && sender?.email ? [sender.email] : []);
    d.case_id = c.id;
    const b = board();
    const ev = evidenceOf(signal, people(), now, config.tz);
    const text = signalText(signal);
    const caseItem = c.item_id && b.items[c.item_id] ? c.item_id : undefined;

    // The widget shortlist: code picks a few cards from the library before any model runs.
    let shortlist: WidgetCard[] = [];
    let tags: string[] = [];
    if (catalog.present) {
      tags = contextTags({ situation: s, source: signal.kind, ...(sender ? { role: sender.role } : {}), text: `${c.title} ${text}`, first_week: firstWeek() });
      widgets.sawTags(tags, now);
      const budgetOpen = widgets.proposedToday(now) < CAPS.widgets_unrequested_day
        && !Object.values(b.items).some((i) => i.type === 'proposal' && isJodys(i) && metaOf(i)?.state === 'proposed');
      if (budgetOpen) shortlist = shortlistWidgets(catalog.cards(), { tags, on_board: widgetKeysOn(b), connected: s.access.connected, blocked: widgets.blocked(now) });
      if (shortlist.length) { d.shortlist = shortlist.map((w) => w.key); step(d, 'shortlist', `Could add: ${d.shortlist.join(', ')}.`); }
    }

    // A cancelled meeting frees its prep: what Jody made for it fades, and anything queued is dropped.
    if (signal.kind === 'calendar' && signal.change === 'cancelled') {
      for (const h of store.list<HeldMove>('held')) if (h.move.case_id === c.id) store.delete('held', h.id);
      if (caseItem && isJodys(b.items[caseItem])) {
        const m = toMove({ kind: 'retire', payload: { items: [caseItem] }, why: 'The meeting was cancelled.' }, { case_id: c.id, instructed: false, rung: 1, deliver_at: null, sources: ev.sources, history_kind: c.kind });
        if (m) { deliver(m, d); step(d, 'retire', 'The meeting was cancelled, so its prep fades.'); cases.close(c.id); return close(d, 'delivered'); }
      }
    }

    // 2. Do they already know?
    const thread = signal.kind === 'mail' ? await ports.mail.threadState(signal.message.thread_id) : null;
    const direct = signal.kind === 'mail' ? askedDirectly(signal.message, self) : signal.kind === 'chat' ? !!(signal.message.dm || signal.message.mentions_self) : true;
    const owner = signal.kind === 'mail' || signal.kind === 'chat' ? ownerOf(text) : undefined;
    if (owner) {
      // Who owns the matter is a fact from the org map, so the writer may name them.
      ev.evidence.push(`${owner.name} owns ${owner.owns?.find((o) => text.toLowerCase().includes(o.toLowerCase())) ?? 'this'}.`);
      ev.sources.push({ kind: 'org_map', id: owner.id, label: `${owner.name}, owner` });
    }
    const fact = signal.kind === 'insight' ? signal.insight.line : undefined;
    const knows = alreadyKnows({ signal, situation: s, board: b, thread, said: c.said, ...(fact ? { fact } : {}), ...(owner ? { owner } : {}), asked_directly: direct });
    const seen = knows.knows && knows.then === 'quiet';
    if (seen) step(d, 'already_knows', knows.detail);
    if (knows.knows && !seen) {
      step(d, 'already_knows', knows.detail);
      ledgers.bump(now, 'known');
      if (knows.then === 'close') {
        cases.close(c.id);
        if (caseItem && isJodys(b.items[caseItem])) {
          const m = toMove({ kind: 'retire', payload: { items: [caseItem] }, why: 'They handled it.' }, { case_id: c.id, instructed: false, rung: 1, deliver_at: null, sources: ev.sources, history_kind: c.kind });
          if (m) deliver(m, d);
        }
      }
      return close(d, 'known');
    }

    // 3. Judge: the model when there is one and the signal needs reading, code otherwise.
    const offered = offeredFor(signal, c, b, s);
    const offeredIds = offered.map((o) => o.id);
    const said = c.said.slice(-3).map((x) => x.fact);
    let verdict: Verdict | null = null;
    const codeOnly = signal.kind === 'insight' && signal.insight.model === 'none';
    if (ports.model && !codeOnly) {
      const role = sender?.role ?? 'unknown';
      const escalate = role === 'board' || role === 'investor' || c.signals > 3;
      const examples = (config.examples ?? []).filter((e) => !e.tags || e.tags.includes(signal.kind) || e.tags.includes(role)).slice(0, 4);
      const r = await model(judgeRequest({
        situation: s, from: `${senderName(signal, people()) || 'A detector'} (${role}${direct ? '' : ', the principal is on CC'})`, text,
        ...(c.signals > 1 && c.title ? { case_title: c.title } : {}), already_said: said, offered, priors: priorsFor(text), examples, ...(shortlist.length ? { could_add: shortlist } : {}), escalate,
        session_id: `${session}:judge`, tag: `${signal.id}:judge`,
      }), d);
      verdict = r ? parseVerdict(r.json, offeredIds) : null;
      if (verdict) d.judged_by = 'model';
      else if (r) step(d, 'judge', 'The judge did not return a verdict. Using the code judge.');
    }
    if (!verdict) { verdict = heuristicVerdict(signal, s, self, sender); d.judged_by = codeOnly ? 'code' : 'rules'; }
    step(d, 'judge', `${verdict.stakes}, ${verdict.needs_them.replace(/_/g, ' ')}, ${verdict.sure}. ${verdict.reason}`);

    // 4. Rung: a lookup and a subtraction.
    const shift = store.get<{ shift: -1 | 0 | 1 }>('rung_shift', c.kind)?.shift ?? 0;
    const ruling = rule({ verdict, situation: s, table, budgets, ...(config.wake_ups ? { wake_ups: config.wake_ups } : {}), signal: { text, ...(sender ? { from_role: sender.role } : {}) }, shift });
    if (seen && ruling.rung > 1) { ruling.rung = 1; ruling.deliver_at = null; ruling.trail.push('They already read it: a quiet note at most.'); }
    d.ruling = ruling;
    for (const t of ruling.trail) step(d, 'rung', t);
    if (ruling.rung === 0) { ledgers.bump(now, seen ? 'known' : 'quiet'); return close(d, seen ? 'known' : 'quiet'); }
    // They removed or declined what Jody said about this matter: stay quiet on it for a week, unless it is pressing.
    if (c.quiet_until != null && now < c.quiet_until && ruling.rung <= 3) {
      step(d, 'quiet', 'They dismissed this matter recently, so Jody stays quiet on it.');
      ledgers.bump(now, 'quiet');
      return close(d, 'quiet');
    }

    const build = (dr: MoveDraft, byCode: boolean) => {
      const m = toMove(dr, { case_id: c.id, instructed: false, rung: ruling.rung, deliver_at: ruling.deliver_at, sources: ev.sources, history_kind: c.kind });
      if (m) store.put('verdict', m.id, { stakes: verdict!.stakes, needs_them: verdict!.needs_them, sure: verdict!.sure }, { ttl_ms: 30 * DAY, source: 'jody' });
      // A line code built from the signal's own fields is computed, so it is allowed as written.
      const g: GroundingContext = { evidence: ev.evidence, computed: [...ev.computed, ...(byCode && dr.words ? [dr.words.text] : [])], allow: [config.principal.name, 'Jody', ...(config.allow_names ?? [])], names: people().map((p) => p.name) };
      return { m, g };
    };

    // The judge chose to add a widget. The key must be one it was offered: anything else is no move.
    if (verdict.intent.kind === 'widget') {
      const card = shortlist.find((w) => w.key === verdict!.intent.recipe);
      if (!card) {
        step(d, 'widget', 'The judge named a widget that was not offered, so nothing is added.');
        trace('widget_unknown', { signal: signal.id });
        ledgers.bump(now, 'quiet');
        return close(d, 'quiet');
      }
      // Near the matter's own item when it has one, otherwise beside To sort.
      const anchor: Anchor = caseItem ? { item: caseItem } : offered[0] ? { item: offered[0].id } : { zone: 'to_sort' };
      const line = truncateWords(`${card.name}: ${card.shows || card.use_when}`, CAPS.line);
      const { m: wm, g: wg } = build({ kind: 'widget', anchor, words: { form: 'line', text: line }, payload: { recipe: card.key }, why: truncateWords(verdict.reason || 'It fits this matter.', WHY_MAX) }, true);
      if (!wm) { ledgers.bump(now, 'blocked'); return close(d, 'blocked'); }
      moveTags.set(wm.id, card.tags.filter((t) => tags.includes(t)));
      const r = land(wm, d, s, wg, offeredIds, line, undefined, shortlist.map((w) => w.key));
      if (r.outcome !== 'delivered' && r.outcome !== 'held') moveTags.delete(wm.id);
      return close(d, r.outcome);
    }

    // 5. Write: the model when it adds something, a code line otherwise.
    const useWriter = !!ports.model && !codeOnly && (verdict.action === 'stage' || verdict.action === 'ask' || verdict.action === 'do' || signal.kind === 'chat' || signal.kind === 'mail');
    let draft = useWriter ? await write(signal, d, s, verdict, ev, offered, said) : null;
    const written = !!draft;
    if (!draft) draft = templateDraft(signal, verdict, now);
    if (!draft || draft.kind === 'none') { step(d, 'write', 'Nothing worth putting on the board.'); ledgers.bump(now, 'quiet'); return close(d, 'quiet'); }

    // A widget in view already has a row for this: the fact goes on that row instead of a new note.
    const shownRow = signal.kind === 'insight' ? null : rowShowing(b, s, sourceIds(signal));
    if (shownRow?.key && b.widgets?.[shownRow.key] === shownRow.item && (draft.kind === 'place' || (draft.kind === 'note' && !draft.anchor))) {
      step(d, 'widget_row', 'A widget in view shows this row, so the note sits on it.');
      draft = { ...draft, kind: 'note', anchor: { widget: shownRow.key }, payload: { ...(draft.payload as Record<string, unknown> | undefined), link: shownRow.row.id } };
    }
    let { m, g } = build(draft, !written);
    if (!m) { step(d, 'write', 'The move did not have the shape its kind needs.'); ledgers.bump(now, 'blocked'); return close(d, 'blocked'); }
    const factOf = (mv: Move) => fact ?? shown(mv);
    let res = land(m, d, s, g, offeredIds, factOf(m), caseItem);

    // 6. One repair when the writer used something that is not in the evidence. Then the code line.
    if (res.outcome === 'blocked' && written) {
      const again = res.missing?.length ? await write(signal, d, s, verdict, ev, offered, said, res.missing) : null;
      if (again && again.kind !== 'none') {
        step(d, 'repair', 'Written again without what was not in the evidence.');
        ({ m, g } = build(again, false));
        if (m) res = land(m, d, s, g, offeredIds, factOf(m), caseItem);
      }
      // Still not grounded. When they need to know, a plain line built by code. Otherwise silence beats a guess.
      if (res.outcome === 'blocked') {
        const t = ruling.rung >= 3 ? templateDraft(signal, verdict, now) : null;
        if (t) { step(d, 'repair', 'Fell back to a line built by code.'); ({ m, g } = build(t, true)); if (m) res = land(m, d, s, g, offeredIds, factOf(m), caseItem); }
        else step(d, 'repair', 'It could not be said from the evidence, so nothing is said.');
      }
    }
    return close(d, res.outcome);
  }

  /** The person asked, by typing or by handing an item over. Never scored: it is answered. */
  async function answer(signal: Extract<Signal, { kind: 'ask' }>): Promise<Decision> {
    const now = clock.now();
    const d = open(signal);
    const s = await situationNow();
    const b = board();
    const item = signal.item ? b.items[signal.item] : undefined;
    const c = cases.attach(signal, 'ask');
    d.case_id = c.id;
    const ev = evidenceOf(signal, people(), now, config.tz);
    if (item) ev.evidence.push(itemText(item));
    // What Jody may draw on: the item, its open matter, and the people the org map knows.
    for (const p of people()) if (p.role !== 'self' && (signal.text + ' ' + (item ? itemText(item) : '')).toLowerCase().includes(firstName(p.name).toLowerCase())) ev.evidence.push(`${p.name}${p.org ? `, ${p.org}` : ''}${p.email ? ` <${p.email}>` : ''}`);
    const offered = offeredFor(signal, c, b, s);
    const sources: SourceRef[] = [...ev.sources, ...(item ? [{ kind: 'board' as const, id: item.id, label: 'Your note' }] : [])];
    step(d, 'ask', item ? 'They handed an item to Jody.' : 'They asked Jody directly.');

    // "Add the hiring widget": matched by code against the catalog, so it works with no model connected.
    const wanted = catalog.present ? widgetAsked(signal.text, catalog.cards()) : null;
    if (wanted) {
      step(d, 'widget', `They asked for the ${wanted.name} widget.`);
      const here = `${wanted.name} is already here.`;
      const added = `Added ${wanted.name}.`;
      const wg: GroundingContext = { evidence: ev.evidence, computed: [...ev.computed, here, added, wanted.name], allow: [config.principal.name, 'Jody', wanted.name, ...(config.allow_names ?? [])], names: people().map((p) => p.name) };
      const wm = toMove({ kind: 'widget', anchor: item ? { item: item.id } : { zone: 'to_sort' }, words: { form: 'line', text: added }, payload: { recipe: wanted.key }, why: 'They asked for it.' },
        { case_id: c.id, instructed: true, rung: 3, deliver_at: null, sources: sources.length ? sources : [{ kind: 'said_by_you', id: signal.id, label: 'You asked' }], history_kind: 'ask' });
      let r: { outcome: DecisionOutcome } = wm ? land(wm, d, s, wg, offered.map((o) => o.id), added, undefined, [wanted.key]) : { outcome: 'blocked' };
      if (r.outcome === 'blocked') {
        // Say plainly why not, rather than nothing.
        const missing = missingNeeds(wanted, s.access.connected);
        const text = missing.length ? `${wanted.name} needs a connection first.` : `I could not add ${wanted.name}.`;
        const sm = toMove({ kind: 'say', words: { form: 'line', text }, payload: { refs: [] }, why: 'They asked.' }, { case_id: c.id, instructed: true, rung: 3, deliver_at: null, sources: [{ kind: 'said_by_you', id: signal.id, label: 'You asked' }], history_kind: 'ask' });
        if (sm) r = land(sm, d, s, { evidence: [], computed: [text], allow: [wanted.name] }, [], text, undefined);
      }
      return close(d, r.outcome === 'delivered' ? 'answered' : r.outcome);
    }

    let draft = await write(signal, d, s, undefined, ev, offered, [], undefined, [signal.text, item ? `About the note: "${itemText(item)}"` : ''].filter(Boolean).join('\n'));
    const byModel = !!draft;
    if (!draft) draft = { kind: 'say', words: { form: 'line', text: 'No model is connected, so this has to wait.' }, payload: { refs: item ? [item.id] : [] }, why: 'They asked.' };
    const g = (dr: MoveDraft): GroundingContext => ({ evidence: ev.evidence, computed: [...ev.computed, ...(byModel ? [] : [dr.words?.text ?? ''])], allow: [config.principal.name, 'Jody', ...(config.allow_names ?? [])], names: people().map((p) => p.name) });
    const mk = (dr: MoveDraft) => toMove(dr, { case_id: c.id, instructed: true, rung: 3, deliver_at: null, sources, history_kind: 'ask' });
    let m = mk(draft);
    let res: { outcome: DecisionOutcome; missing?: string[] } = m ? land(m, d, s, g(draft), offered.map((o) => o.id), shown(m), undefined) : { outcome: 'blocked' };
    if (res.outcome === 'blocked' && byModel && res.missing?.length) {
      const again = await write(signal, d, s, undefined, ev, offered, [], res.missing, signal.text);
      if (again) { step(d, 'repair', 'Written again without what was not in the evidence.'); m = mk(again); if (m) res = land(m, d, s, g(again), offered.map((o) => o.id), shown(m), undefined); }
    }
    if (res.outcome === 'blocked') {
      // An answer that cannot be grounded is said plainly rather than made up.
      const sorry: MoveDraft = { kind: 'say', words: { form: 'line', text: 'I could not do that from what I can see.' }, payload: { refs: [] }, why: 'They asked.' };
      const sm = mk(sorry);
      if (sm) res = land(sm, d, s, { evidence: [], computed: [sorry.words!.text] }, [], sorry.words!.text, undefined);
    }
    return close(d, res.outcome === 'delivered' ? 'answered' : res.outcome);
  }

  const OUTCOME: Partial<Record<string, OutcomeKind>> = {
    accepted: 'approved_unchanged', sent_unchanged: 'approved_unchanged', sent_edited: 'approved_edited', declined: 'declined',
    undone: 'undone', marked_wrong: 'marked_wrong', kept: 'kept', opened: 'opened', removed: 'removed', answered: 'answered',
  };

  /** A gesture on the board: something to learn from, or something to react to. */
  async function gesture(signal: Extract<Signal, { kind: 'board' }>): Promise<Decision> {
    const g = signal.signal;
    const b = board();
    const d = open(signal);
    const item = b.items[g.item];

    if (g.kind === 'widget_added' || g.kind === 'widget_removed' || g.kind === 'widget_pinned' || g.kind === 'widget_row_opened') {
      const key = (typeof g.detail?.recipe === 'string' ? g.detail.recipe : undefined) ?? recipeKeyOf(item)
        ?? Object.entries(b.widgets ?? {}).find(([, id]) => id === g.item)?.[0] ?? widgets.keyOfMove(typeof g.detail?.move === 'string' ? g.detail.move : '');
      const moveId = (typeof g.detail?.move === 'string' ? g.detail.move : undefined) ?? (item ? metaOf(item)?.move : undefined);
      if (g.kind === 'widget_added') {
        // They added it by hand: they want it, so Jody never offers that one.
        if (!g.jodys && key) {
          const s = await situationNow();
          widgets.record({ at: signal.at, key, event: 'wanted', tags: contextTags({ situation: s, first_week: firstWeek() }) });
          step(d, 'widget', 'They added this widget themselves. Jody will not add it.');
        }
      } else if (g.kind === 'widget_removed') {
        widgets.unpin(g.item);
        if (g.jodys && key) {
          // Removing a widget Jody added is a no to that widget, for 30 days.
          widgets.record({ at: signal.at, key, event: 'removed', ...(moveId ? { move_id: moveId } : {}) });
          const entry = moveId ? journal.get(moveId) : undefined;
          if (entry) recordOutcome(entry, 'removed', signal.at);
          step(d, 'widget', 'They removed a widget Jody added. Jody will not add it again for 30 days.');
        } else step(d, 'widget', 'They removed their own widget. Nothing to learn.');
      } else if (g.kind === 'widget_pinned') {
        if (g.detail?.pinned === false) { widgets.unpin(g.item); step(d, 'widget', 'Unpinned.'); }
        else {
          widgets.pin(g.item, key ?? '', signal.at);
          step(d, 'widget', 'Pinned: it is refreshed first and never tidied away.');
          // A quiet refresh, run by the host with its own tools.
          emit({ type: 'action', move_id: moveId ?? '', item: g.item, action: { label: 'Refresh', kind: 'refresh_widget' } });
        }
      } else {
        const rowId = typeof g.detail?.row === 'string' ? g.detail.row : undefined;
        if (key) widgets.record({ at: signal.at, key, event: 'row_opened' });
        const cs = rowId ? (cases.byKey(`event:${rowId}`) ?? cases.byKey(`thread:${rowId}`) ?? cases.byKey(`drive:${rowId}`)) : undefined;
        const last = cs?.said[cs.said.length - 1];
        const entry = last ? journal.get(last.move_id) : undefined;
        if (entry) { recordOutcome(entry, 'opened', signal.at); step(d, 'learn', 'They opened the row a matter is about. Recorded: opened.'); }
      }
      return close(d, 'learned');
    }

    if (g.kind === 'handed_to_jody') {
      step(d, 'board', 'Handing an item to Jody is an instruction, however it was done.');
      close(d, 'learned');
      return answer({ kind: 'ask', id: `${signal.id}:ask`, at: signal.at, text: typeof g.detail?.text === 'string' ? g.detail.text : 'Take care of this.', item: g.item });
    }

    if (g.jodys) {
      const meta = item ? metaOf(item) : undefined;
      const moveId = (typeof g.detail?.move === 'string' ? g.detail.move : undefined) ?? meta?.move;
      const entry = moveId ? journal.get(moveId) : undefined;
      const outcome = g.kind === 'moved_to_zone' && g.detail?.zone === 'eliminate' ? 'declined' : OUTCOME[g.kind];
      if (entry && outcome) {
        const cs = recordOutcome(entry, outcome, signal.at);
        widgetOutcome(entry, outcome, signal.at);
        step(d, 'learn', `Recorded: ${outcome.replace(/_/g, ' ')}.`);
        const dismissed = outcome === 'removed' || outcome === 'declined' || outcome === 'marked_wrong';
        if (dismissed && cs) {
          cases.save({ ...cs, quiet_until: signal.at + 7 * DAY });
          // Two dismissals in a row of the same kind raise the bar for that kind. One correction does too.
          const last = ledgers.outcomes().filter((o) => o.case_kind === cs.kind).slice(-2);
          const twice = last.length === 2 && last.every((o) => o.outcome === 'removed' || o.outcome === 'declined' || o.outcome === 'marked_wrong');
          if (twice || outcome === 'marked_wrong') {
            store.put('rung_shift', cs.kind, { shift: -1, at: signal.at, why: outcome === 'marked_wrong' ? 'You said one of these was wrong.' : 'You dismissed the last two of these.', n: last.length }, { ttl_ms: 30 * DAY, source: 'jody' });
            step(d, 'learn', 'This kind of thing is now one rung quieter.');
          }
        }
        if (outcome === 'marked_wrong' && item && isJodys(item)) {
          // "That is wrong": the item goes, and Jody says in one line what changes.
          const s = await situationNow();
          const base = { case_id: entry.case_id, instructed: true, sources: [{ kind: 'ledger' as const, id: entry.move_id, label: 'Your correction' }], reversibility: 'own' as const, autonomy: 'auto' as const, rung: 1 as Rung, deliver_at: null };
          const gone: Move = { ...base, id: newId('mv'), kind: 'act', payload: { ops: [{ op: 'remove', id: item.id }], label: 'Removed what was wrong' }, why: 'They said it was wrong.' };
          const text = 'Removed. I will flag fewer like this.';
          const say: Move = { ...base, id: newId('mv'), kind: 'say', anchor: { surface: 'bubble' }, words: { form: 'line', text }, payload: { refs: [] }, why: 'They said it was wrong.' };
          for (const mv of [gone, say]) {
            const v = validate(mv, { board: board(), situation: s, budgets, offered: [], evidence: { evidence: [], computed: [text] }, ...rules() });
            if (v.move && !v.held) deliver(v.move, d, text);
          }
        }
      }
      return close(d, 'learned');
    }

    if ((g.kind === 'created' || g.kind === 'edited') && item) {
      pending.set(g.item, signal.at);
      step(d, 'board', 'Their item changed. Jody waits for it to be still before reading it.');
    } else if (g.kind === 'removed') {
      const c = cases.byKey(`insight:board:${g.item}`) ?? cases.byKey(`item:${g.item}`);
      if (c) { cases.close(c.id); step(d, 'board', 'They removed the item, so its matter is closed.'); }
      pending.delete(g.item);
    }
    return close(d, 'learned');
  }

  /** React to items that have been still long enough. One reaction per item, three a day. */
  async function react(): Promise<Decision[]> {
    const now = clock.now();
    const out: Decision[] = [];
    const due = [...pending].filter(([, at]) => now - at >= settle);
    if (!due.length) return out;
    const events = await ports.calendar.events(now - DAY, now + 14 * DAY);
    for (const [id] of due) {
      pending.delete(id);
      const b = board();
      const item = b.items[id];
      if (!item || ledgers.reactedTo(id)) continue;
      const insight = watchItem({ item, board: b, people: people(), events, cases: cases.open(), now, tz: config.tz, self });
      if (!insight) continue;
      if (ledgers.counters(now).reactions >= budgets.board_reactions_per_day) {
        const d = open({ kind: 'insight', id: newId('sig'), at: now, insight });
        step(d, 'budget', `${budgets.board_reactions_per_day} reactions to the board today already. Staying quiet.`);
        ledgers.bump(now, 'came_in'); ledgers.bump(now, 'quiet');
        out.push(close(d, 'quiet'));
        continue;
      }
      const d = await pipeline({ kind: 'insight', id: newId('sig'), at: now, insight });
      if (d.outcome === 'delivered') { ledgers.recordReaction(id, now); ledgers.bump(now, 'reactions'); }
      out.push(d);
    }
    return out;
  }

  /** Release what was held and is now due, if it still needs saying. */
  async function release(): Promise<Decision[]> {
    const now = clock.now();
    const due = store.list<HeldMove>('held').filter((h) => h.deliver_at <= now).sort((a, b) => a.deliver_at - b.deliver_at);
    if (!due.length) return [];
    const s = await situationNow();
    const out: Decision[] = [];
    let briefed = 0;
    const refs: string[] = [];
    for (const h of due) {
      const m = h.move;
      const cs = m.case_id ? cases.get(m.case_id) : undefined;
      const d: Decision = { id: newId('dec'), signal_id: h.signal_id, signal_kind: 'insight', at: now, title: h.fact, outcome: 'quiet', steps: [], moves: [], corrections: [], presence: [], model_calls: [], ...(m.case_id ? { case_id: m.case_id } : {}) };
      // The matter closed while it waited: the best outcome, and nothing is said.
      if (cs && cs.status === 'closed') {
        store.delete('held', h.id);
        ledgers.bump(now, 'dropped_while_held');
        step(d, 'release', 'It was handled while it waited, so it is never shown.');
        out.push(close(d, 'known'));
        continue;
      }
      // Rung 3 waits for a moment they can be reached. Rung 2 lands quietly with the brief.
      if (m.rung >= 3 && s.next_reachable.kind !== 'now') {
        store.put('held', h.id, { ...h, deliver_at: Math.max(s.next_reachable.at, now + MIN) }, { ttl_ms: 7 * DAY, source: 'google' });
        continue;
      }
      store.delete('held', h.id);
      const b = board();
      const caseItem = cs?.item_id && b.items[cs.item_id] ? cs.item_id : undefined;
      // A held widget was offered when it was held. It is still checked against what the person did since.
      const offeredKeys = m.kind === 'widget' && !widgets.blocked(now).includes(m.payload.recipe) ? [m.payload.recipe] : [];
      const v = validate({ ...m, deliver_at: null } as Move, { board: b, situation: s, budgets, offered: [], ...(caseItem ? { case_item: caseItem } : {}), evidence: h.evidence, ...rules(offeredKeys) });
      d.corrections.push(...v.corrections);
      if (!v.move || v.move.kind === 'none') { step(d, 'release', 'It no longer passes the checks, so it is dropped.'); out.push(close(d, 'blocked')); continue; }
      if (v.held) { store.put('held', h.id, { ...h, deliver_at: v.until ?? now + 30 * MIN }, { ttl_ms: 7 * DAY, source: 'google' }); continue; }
      step(d, 'release', m.rung === 2 ? 'Delivered with the brief.' : 'Delivered at a breakpoint.');
      const created = deliver(v.move, d, h.fact);
      loud(v.move, created, d, s, h.evidence);
      count(v.move, now);
      if (m.rung === 2) { briefed++; const top = created.find((id) => board().items[id] && !board().items[id]!.parent); if (top) refs.push(top); }
      out.push(close(d, 'delivered'));
    }
    // The brief is one line that points at what landed. The items carry the detail.
    if (briefed > 0) {
      const text = briefed === 1 ? 'One thing came in overnight. It is on your board.' : `${briefed} things came in overnight. They are on your board.`;
      const d: Decision = { id: newId('dec'), signal_id: 'brief', signal_kind: 'insight', at: now, title: 'Morning brief', outcome: 'quiet', steps: [], moves: [], corrections: [], presence: [], model_calls: [] };
      const say: Move = { id: newId('mv'), case_id: null, kind: 'say', anchor: { surface: 'bubble' }, words: { form: 'line', text }, payload: { refs }, instructed: false, why: 'The morning brief.', sources: [{ kind: 'ledger', id: 'held', label: 'What Jody held for you' }], reversibility: 'own', autonomy: 'auto', rung: 2, deliver_at: null };
      const v = validate(say, { board: board(), situation: s, budgets, offered: [], evidence: { evidence: [], computed: [text] }, ...rules() });
      if (v.move && !v.held) { deliver(v.move, d, text); step(d, 'brief', `${briefed} held items delivered with one line.`); out.push(close(d, 'delivered')); }
    }
    return out;
  }

  /** Jody's untouched notes fade after a while, and faded ones go on the next pass. */
  function tidy(): Decision[] {
    const now = clock.now();
    const b = board();
    const age = (config.note_age_days ?? 7) * DAY;
    const pinned = new Set(widgets.pinned());
    const old = Object.values(b.items).filter((it) => {
      // A pinned widget is never tidied away.
      if (!isJodys(it) || pinned.has(it.id)) return false;
      const meta = metaOf(it);
      if (meta?.expires_at != null && meta.expires_at <= now) return true;
      const data = it.data as { faded?: boolean; faded_at?: number; kind?: string; question?: { answered: unknown } };
      if (data.faded) return true;
      const isNote = it.type === 'sticky' || (it.type === 'sticker' && data.kind === 'note');
      return isNote && it.born != null && now - it.born >= age && !Object.values(b.items).some((x) => x.parent?.id === it.id && !(x.data as { faded?: boolean }).faded);
    }).map((it) => it.id);
    if (!old.length) return [];
    const d: Decision = { id: newId('dec'), signal_id: 'tidy', signal_kind: 'insight', at: now, title: 'Tidying old notes', outcome: 'quiet', steps: [], moves: [], corrections: [], presence: [], model_calls: [] };
    const m: Move = { id: newId('mv'), case_id: null, kind: 'retire', payload: { items: old }, instructed: false, why: 'Old notes fade, then go.', sources: [], reversibility: 'own', autonomy: 'auto', rung: 1, deliver_at: null };
    deliver(m, d);
    step(d, 'retire', `${old.length} of Jody's old notes faded or went.`);
    return [close(d, 'delivered')];
  }

  let lastTidy = 0;

  const api: Mind = {
    config, journal, cases, ledgers, widgets,
    catalog: () => [...catalog.cards()],
    refreshOrder() {
      const b = board();
      const ids = Object.values(b.items).filter((i) => i.type === 'widget' && !i.hidden).map((i) => i.id);
      for (const id of Object.values(b.widgets ?? {})) if (b.items[id] && !ids.includes(id)) ids.push(id);
      const pinned = widgets.pinned();
      const inRect = (id: string) => { const it = b.items[id]!; const v = b.view; return !!v && it.x < v.x + v.w && it.x + it.w > v.x && it.y < v.y + v.h && it.y + it.h > v.y; };
      const rank = (id: string) => (pinned.includes(id) ? 0 : inRect(id) ? 1 : 2);
      return ids.map((id, i) => ({ id, i })).sort((x, y) => rank(x.id) - rank(y.id) || x.i - y.i).map((x) => x.id);
    },
    async ingest(signal) {
      if (signal.kind === 'board') return gesture(signal);
      if (signal.kind === 'ask') return answer(signal);
      return pipeline(signal);
    },
    async tick() {
      const now = clock.now();
      store.sweep(now);
      const out = [...(await release()), ...(await react())];
      if (now - lastTidy >= DAY) {
        lastTidy = now;
        out.push(...tidy());
        // Learning runs at most once a week and moves one kind by one rung. It limits itself.
        applyLearning(store, ledgers, now);
      }
      return out;
    },
    async scan() {
      const now = clock.now();
      const detectors = config.detectors ?? [];
      if (!detectors.length) return [];
      const [events, threads] = await Promise.all([ports.calendar.events(now - 14 * DAY, now + 14 * DAY), ports.mail.recent ? ports.mail.recent(now - 14 * DAY) : Promise.resolve([])]);
      const ctx = { now, tz: config.tz, self, working_hours: config.principal.working_hours ?? (['08:00', '18:00'] as [string, string]), events, threads, people: people(), board: board() };
      const out: Decision[] = [];
      for (const det of detectors) {
        let found: Insight[] = [];
        try { found = det.run(ctx); } catch { trace('detector_failed', { detector: det.id }); }
        for (const found1 of found) {
          // A calendar finding belongs on the calendar when the board has one.
          const cal = !found1.anchor && found1.sources[0]?.kind === 'calendar' && board().widgets?.calendar;
          const insight: Insight = cal ? { ...found1, anchor: { widget: 'calendar' } } : found1;
          out.push(await pipeline({ kind: 'insight', id: newId('sig'), at: now, insight }));
        }
      }
      return out;
    },
    ask: (text, item) => answer({ kind: 'ask', id: newId('sig'), at: clock.now(), text, ...(item ? { item } : {}) }),
    undo(move_id) {
      const now = clock.now();
      const entry = journal.get(move_id);
      const txn = journal.undo(move_id, now);
      if (!txn || !entry) return false;
      // Only what still exists is undone: the person may have removed or changed things since.
      const b = board();
      const ops = txn.ops.filter((o) => (o.op === 'add' ? !b.items[o.item.id] : o.op === 'reorder' ? true : !!b.items[o.id]));
      if (ops.length) ports.board.apply({ ...txn, ops });
      const cs = recordOutcome(entry, 'undone', now);
      widgetOutcome(entry, 'undone', now);
      if (cs) cases.save({ ...cs, item_id: cs.item_id && entry.created.includes(cs.item_id) ? null : cs.item_id, quiet_until: now + 7 * DAY });
      return true;
    },
    resolve(ghost_id, accept) {
      const b = board();
      const ghost = b.items[ghost_id];
      if (!ghost) return false;
      const ops = resolveProposal(b, ghost_id, accept, metaIn);
      ports.board.apply(agentTxn(ops, accept ? 'Accepted Jody\'s proposal' : 'Declined Jody\'s proposal'));
      const moveId = metaOf(ghost)?.move;
      const entry = moveId ? journal.get(moveId) : undefined;
      if (entry) { recordOutcome(entry, accept ? 'approved_unchanged' : 'declined', clock.now()); widgetOutcome(entry, accept ? 'approved_unchanged' : 'declined', clock.now()); }
      return true;
    },
    act(item_id) {
      const it = board().items[item_id];
      const action = it ? (it.data as { action?: { label: string; kind: string } }).action : undefined;
      const meta = it ? metaOf(it) : undefined;
      if (!it || !action || !meta) return false;
      const entry = journal.get(meta.move);
      if (entry) recordOutcome(entry, 'approved_unchanged', clock.now());
      emit({ type: 'action', move_id: meta.move, item: it.parent?.id ?? item_id, action });
      return true;
    },
    situation: situationNow,
    decisions: () => [...log],
    held: () => store.list<HeldMove>('held').sort((a, b) => a.deliver_at - b.deliver_at),
    summary() {
      const c = ledgers.counters(clock.now());
      return {
        came_in: c.came_in, filtered: c.noise, already_knew: c.known, quiet: c.quiet, waiting: store.list<HeldMove>('held').length,
        reached: c.reached, on_board_quietly: c.ambient, handled_while_waiting: c.dropped_while_held, nudges: c.nudges, model_calls: c.model_calls, cost_usd: c.cost_usd,
      };
    },
    forget: (source) => store.forget(source),
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  return api;
}

/** For hosts that want the word count of what a move shows, e.g. to size a bubble. */
export const moveWords = (m: Move): number => wordCount(m.words?.text);
export type { MoveKind, MoveOf };
