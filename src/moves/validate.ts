/**
 * Validators M1 to M16. They run on the move, after it is written and before it is compiled.
 * They correct where they can and block where they must, and every correction is traced.
 * EXPRESSION_LAYER_SPEC section 5.
 */
import { isJodys, type BoardSnapshot } from '../types/board.js';
import type { Budgets, Situation } from '../types/judge.js';
import type { Anchor, Correction, Move, MoveOf, Op_ } from './validate.types.js';
import { truncateWords, wordCount, sentences } from '../util/text.js';
import { CAPS, ownWords, wordsCapFor } from './caps.js';
import { anchorItem } from './compile.js';
import { checkGrounding, type GroundingContext } from './grounding.js';
import type { WidgetCard } from '../types/catalog.js';
import { missingNeeds, recipeKeyOf, widgetKeysOn } from '../catalog/catalog.js';
import { fit } from '../catalog/schema.js';
import { metaOf } from './compile.js';
import { DAY, nextLocalTime } from '../util/time.js';

export interface ValidateContext {
  board: BoardSnapshot;
  situation: Situation;
  budgets: Budgets;
  /** Item ids the Judge was offered as anchors. Empty means any existing item is fine. */
  offered: string[];
  /** The case's live item on the board, if it has one. */
  case_item?: string;
  evidence: GroundingContext;
  /** The widget catalog for this turn. Absent means no catalog: no widget is added and a refresh is unchecked, as before Phase I. */
  widgets?: WidgetRules;
}

export interface WidgetRules {
  card(key: string): WidgetCard | undefined;
  /** Keys the Judge was offered this turn. An uninstructed widget must be one of them. */
  shortlist: readonly string[];
  /** Uninstructed widgets already proposed today. */
  proposed_today: number;
}

export interface Validated {
  move: Move | null; corrections: Correction[]; held: boolean; missing?: string[];
  /** When a validator held the move for a set time (M15: the next day). */
  until?: number;
}

const strings = (v: unknown, out: string[] = []): string[] => {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (k !== 'tool' && k !== 'args') strings(x, out); });
  return out;
};

/** Every string of Jody's that a person will read on this move. */
export function shownText(m: Move): string[] {
  const out: string[] = [];
  if (m.words) { out.push(m.words.text); if (m.words.items) out.push(...m.words.items); }
  if (m.kind === 'ask') out.push(m.payload.question, ...m.payload.options.map((o) => o.label));
  if (m.kind === 'prepare') out.push(m.payload.title, ...strings(m.payload.data));
  if (m.kind === 'page') out.push(m.payload.title, m.payload.body_md);
  if (m.kind === 'notify') out.push(m.payload.title);
  if (m.kind === 'refresh') out.push(...strings(m.payload.data));
  return out.filter(Boolean);
}

/** A patch that only sets data on a widget is the widget doing its job. Moving, resizing or removing their widget is a change to their thing. */
const touchesTheirs = (ops: Op_[], board: BoardSnapshot): boolean =>
  ops.some((o) => {
    if (o.op !== 'patch' && o.op !== 'remove') return false;
    const it = board.items[o.id];
    if (!it || isJodys(it)) return false;
    return it.type !== 'widget' || o.op === 'remove' || Object.keys(o.set).length > 0;
  });

/** An unanswered proposal of Jody's is on the board. */
const openProposal = (board: BoardSnapshot): boolean =>
  Object.values(board.items).some((i) => i.type === 'proposal' && isJodys(i) && metaOf(i)?.state === 'proposed');

export function validate(input: Move, ctx: ValidateContext): Validated {
  let m: Move = input;
  const corrections: Correction[] = [];
  const fix = (rule: string, to: Correction['to'], detail: string, next?: Move) => {
    corrections.push({ rule, from: m.kind, to, detail });
    if (next) m = next;
  };
  const base = () => { const { kind: _k, payload: _p, ...rest } = m as Move & { payload: unknown }; return rest; };
  const blocked = (rule: string, detail: string, missing?: string[]): Validated => {
    fix(rule, 'blocked', detail);
    return { move: null, corrections, held: false, ...(missing ? { missing } : {}) };
  };
  const hold = (rule: string, detail: string, until?: number): Validated => { fix(rule, 'held', detail); return { move: m, corrections, held: true, ...(until != null ? { until } : {}) }; };

  if (m.kind === 'none') return { move: m, corrections, held: false };

  // M14: a widget comes from the catalog, was offered this turn, and its connections are there.
  if (m.kind === 'widget') {
    const w = ctx.widgets;
    const p = m.payload;
    const card = w && typeof p?.recipe === 'string' ? w.card(p.recipe) : undefined;
    if (!w || !card) return blocked('M14', 'That widget is not in the catalog.');
    if (!m.instructed && !w.shortlist.includes(card.key)) return blocked('M14', 'That widget was not offered this turn.');
    const missing = missingNeeds(card, ctx.situation.access.connected);
    if (missing.length) return blocked('M14', `It needs a connection that is not there: ${missing.join(', ')}.`);
    if (card.singleton && widgetKeysOn(ctx.board).includes(card.key)) {
      const id = ctx.board.widgets?.[card.key] ?? Object.values(ctx.board.items).find((i) => i.type === 'widget' && recipeKeyOf(i) === card.key)?.id;
      if (!m.instructed || !id) return blocked('M14', 'One is already on the board.');
      fix('M14', 'act', 'One is already on the board, so it is brought into view.',
        { ...base(), kind: 'act', anchor: { item: id }, words: { form: 'line', text: `${card.name} is already here.` }, payload: { ops: [{ op: 'reorder', ids: [id], to: 'top' }], label: `${card.name} is already here` } } as MoveOf<'act'>);
    } else {
      let next = m;
      if (p.params !== undefined) {
        const f = card.params ? fit(p.params, card.params) : { ok: true, value: undefined, dropped: Object.keys(p.params), errors: [] };
        if (!f.ok) return blocked('M14', `Its parameters do not fit: ${f.errors.join('; ')}.`);
        if (f.dropped.length) {
          const { params: _drop, ...rest } = p;
          next = { ...next, payload: { ...rest, ...(f.value && Object.keys(f.value as object).length ? { params: f.value as Record<string, unknown> } : {}) } };
          fix('M14', 'widget', `Parameters the widget does not take were dropped: ${f.dropped.join(', ')}.`, next);
        }
      }
      if (p.size && !(p.size.w > 0 && p.size.h > 0)) { const { size: _s, ...rest } = next.payload; next = { ...next, payload: rest }; fix('M14', 'widget', 'An unusable size was dropped.', next); }
      const a = next.anchor;
      if (a && ('surface' in a || 'widget' in a)) { next = { ...next, anchor: { zone: 'to_sort' } }; fix('M14', 'widget', 'A widget lands on the board, so it goes beside To sort.', next); }
      // Code owns autonomy: a widget is Jody's own card, so it is added, asked for or not. Unasked, it comes
      // with a note (compile) and counts against the day's budget (M15).
      const autonomy = 'auto';
      if (next.autonomy !== autonomy) { next = { ...next, autonomy }; m = next; }

      // M15: one unrequested widget a day, and none while a proposal of Jody's is unanswered.
      if (!m.instructed) {
        const waiting = openProposal(ctx.board);
        const spent = w.proposed_today >= CAPS.widgets_unrequested_day;
        if (waiting || spent) {
          const detail = waiting ? 'A proposal of Jody\'s is still unanswered.' : 'One unrequested widget a day.';
          if (m.rung < 2) return blocked('M15', `${detail} Dropped.`);
          const s = ctx.situation;
          // Tomorrow's brief: the next brief if it falls on a later day, otherwise the one after it.
          const midnight = nextLocalTime(s.now.at, s.now.tz, '00:00');
          return hold('M15', `${detail} Held.`, spent ? (s.next_brief_at >= midnight ? s.next_brief_at : s.next_brief_at + DAY) : undefined);
        }
      }
    }
  }

  // M2: their things are theirs. An uninstructed change to one becomes a proposal.
  if (m.kind === 'act' && !m.instructed && touchesTheirs(m.payload.ops, ctx.board)) {
    const ops = m.payload.ops;
    const first = ops[0];
    const preview = first?.op === 'remove' ? 'strike' : first?.op === 'patch' && (first.set.x != null || first.set.y != null) ? 'arrow' : 'ghost';
    fix('M2', 'propose', 'It would change something the person made, so it is offered instead.',
      { ...base(), kind: 'propose', payload: { change: ops, preview, expires_at: ctx.situation.now.at + 7 * 86_400_000 }, autonomy: 'ask' } as MoveOf<'propose'>);
  }
  if (m.kind === 'refresh') {
    const t = anchorItem(m.anchor, ctx.board);
    if (t && !isJodys(t) && t.type !== 'widget' && !m.instructed) {
      const text = strings(m.payload.data)[0] ?? m.words?.text ?? '';
      fix('M2', 'note', 'The card is theirs, so the fact goes beside it.',
        { ...base(), kind: 'note', anchor: { item: t.id }, words: { form: 'line', text: truncateWords(text, CAPS.note) }, payload: {} } as MoveOf<'note'>);
    }
  }

  // M1: the anchor exists and was offered.
  const needsBoardAnchor = m.kind !== 'say' && m.kind !== 'notify' && m.kind !== 'act' && m.kind !== 'retire';
  if (needsBoardAnchor) {
    const a = m.anchor;
    const named = a && ('item' in a ? a.item : 'section' in a ? a.section : undefined);
    const t = anchorItem(a, ctx.board);
    const offeredOk = !named || ctx.offered.length === 0 || ctx.offered.includes(named) || (t ? isJodys(t) : false);
    const widgetMissing = a && 'widget' in a && !t;
    if (!a || (named && (!t || !offeredOk)) || widgetMissing) {
      const zone: Anchor = { zone: 'to_sort' };
      if (m.kind === 'refresh' || m.kind === 'gather') {
        const text = m.words?.text ?? (m.kind === 'refresh' ? strings(m.payload.data)[0] : undefined) ?? '';
        if (!text) return blocked('M1', 'Nothing to anchor to and nothing to say.');
        fix('M1', 'say', 'Its anchor does not exist, so it is said instead.',
          { ...base(), kind: 'say', anchor: { surface: 'bubble' }, words: { form: 'line', text: truncateWords(text, CAPS.line) }, payload: { refs: [] } } as MoveOf<'say'>);
      } else if (m.kind === 'note') {
        fix('M1', 'place', 'Its anchor does not exist, so it lands in To sort.', { ...base(), kind: 'place', anchor: zone, payload: {} } as MoveOf<'place'>);
      } else fix('M1', m.kind, 'Its anchor does not exist, so it lands in To sort.', { ...m, anchor: zone } as Move);
    }
  }

  // M3: one live item per case.
  if (ctx.case_item && ctx.board.items[ctx.case_item]) {
    const onCase = m.anchor && 'item' in m.anchor && m.anchor.item === ctx.case_item;
    if (m.kind === 'place') {
      fix('M3', 'note', 'The case already has an item, so the fact goes on it.', { ...base(), kind: 'note', anchor: { item: ctx.case_item }, payload: {} } as MoveOf<'note'>);
    } else if (m.kind === 'prepare' && isJodys(ctx.board.items[ctx.case_item])) {
      // Jody already prepared something for this matter: the new work updates it in place.
      fix('M3', 'refresh', 'The case already has prepared work, so it is updated in place.',
        { ...base(), kind: 'refresh', anchor: { item: ctx.case_item }, payload: { data: { title: m.payload.title, result: m.payload.result, ...m.payload.data } } } as MoveOf<'refresh'>);
    } else if ((m.kind === 'ask' || m.kind === 'prepare' || m.kind === 'page') && !onCase) {
      fix('M3', m.kind, 'Anchored to the case item that is already on the board.', { ...m, anchor: { item: ctx.case_item } } as Move);
    }
  }

  // M16: a refresh sets only what the widget's card accepts. Without a catalog it is unchecked, as before.
  if (m.kind === 'refresh' && ctx.widgets) {
    const t = anchorItem(m.anchor, ctx.board);
    const key = m.anchor && 'widget' in m.anchor ? m.anchor.widget : t?.type === 'widget' ? recipeKeyOf(t) : undefined;
    if (t && (t.type === 'widget' || (m.anchor && 'widget' in m.anchor))) {
      const card = key ? ctx.widgets.card(key) : undefined;
      if (!card?.accepts) return blocked('M16', card ? 'That widget does not take updates from Jody.' : 'That widget is not in the catalog, so it is not refreshed.');
      const f = fit(m.payload.data, card.accepts);
      if (!f.ok) return blocked('M16', `The update does not fit the widget: ${f.errors.join('; ')}.`);
      const capText = (v: unknown): unknown =>
        typeof v === 'string' ? (wordCount(v) > CAPS.prose ? truncateWords(v, CAPS.prose) : v)
        : Array.isArray(v) ? v.map(capText)
        : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, capText(x)])) : v;
      const data = capText(f.value) as Record<string, unknown>;
      const trimmed = JSON.stringify(data) !== JSON.stringify(f.value);
      if (f.dropped.length || trimmed) {
        if (!Object.keys(data).length) return blocked('M16', `Nothing in the update is something the widget takes: ${f.dropped.join(', ')}.`);
        fix('M16', 'refresh', [f.dropped.length ? `Keys the widget does not take were dropped: ${f.dropped.join(', ')}.` : '', trimmed ? 'Long text was trimmed.' : ''].filter(Boolean).join(' '),
          { ...m, payload: { data } } as Move);
      }
    }
  }

  // M9: an outward move that was not instructed waits for a tap.
  if (m.reversibility === 'outward' && !m.instructed && m.autonomy === 'auto') fix('M9', m.kind, 'Other people will see this, so it waits for a tap.', { ...m, autonomy: 'ask' } as Move);

  // M4: a real, closed question.
  if (m.kind === 'ask') {
    const p = m.payload;
    const opts = p.options.filter((o) => o.label.trim());
    if (!p.question.trim() || opts.length < 2) {
      const text = m.words?.text || p.question;
      if (!text.trim()) return blocked('M4', 'An ask with no question.');
      const t = anchorItem(m.anchor, ctx.board);
      fix('M4', t ? 'note' : 'say', 'Not a real question, so it loses its buttons.', t
        ? ({ ...base(), kind: 'note', words: { form: 'line', text: truncateWords(text, CAPS.note) }, payload: {} } as MoveOf<'note'>)
        : ({ ...base(), kind: 'say', anchor: { surface: 'bubble' }, words: { form: 'line', text: truncateWords(text, CAPS.line) }, payload: { refs: [] } } as MoveOf<'say'>));
    } else {
      const trimmed = opts.slice(0, 3).map((o) => (wordCount(o.label) > CAPS.option ? { ...o, label: truncateWords(o.label, CAPS.option).replace(/\.$/, '') } : o));
      const q = wordCount(p.question) > CAPS.question ? truncateWords(p.question, CAPS.question).replace(/\.$/, '?') : p.question;
      if (trimmed.length !== p.options.length || trimmed.some((o, i) => o.label !== p.options[i]!.label) || q !== p.question)
        fix('M4', 'ask', 'Question or option labels trimmed to their caps.', { ...m, payload: { ...p, question: q, options: trimmed } } as Move);
    }
  }

  // M13: a list has three to five items.
  if (m.words?.form === 'list') {
    const items = m.words.items ?? [];
    if (items.length < CAPS.list_min) {
      fix('M13', m.kind, 'One or two items are a sentence, not a list.', { ...m, words: { form: 'line', text: [m.words.text, ...items].filter(Boolean).join(' ') } } as Move);
    } else if (items.length > CAPS.list_max) {
      fix('M13', 'page', 'More than five items is a page.', { ...base(), kind: 'page', anchor: m.anchor && !('surface' in m.anchor) ? m.anchor : { zone: 'to_sort' },
        words: { form: 'line', text: truncateWords(m.words.text || `${items.length} items, in a page.`, CAPS.line) },
        payload: { title: m.words.text || 'Notes', body_md: items.map((i) => `- ${i}`).join('\n'), folder: 'jody' } } as MoveOf<'page'>);
    }
  }

  // M5: words within caps. A little over is trimmed. A lot over becomes a page with one line pointing to it.
  if (m.words && m.words.form !== 'list') {
    const cap = wordsCapFor(m);
    const n = wordCount(m.words.text);
    if (n > cap) {
      if (n <= cap * 1.5 || m.kind === 'notify' || m.kind === 'act') {
        fix('M5', m.kind, `Words trimmed from ${n} to ${cap}.`, { ...m, words: { ...m.words, text: truncateWords(m.words.text, cap) } } as Move);
      } else if (m.kind === 'say' || m.kind === 'place' || m.kind === 'note') {
        const pointer = truncateWords(sentences(m.words.text)[0] ?? m.words.text, CAPS.line);
        fix('M5', 'page', `${n} words is a page, with one line pointing to it.`, { ...base(), kind: 'page',
          anchor: m.anchor && !('surface' in m.anchor) ? m.anchor : { zone: 'to_sort' }, words: { form: 'line', text: pointer },
          payload: { title: truncateWords(pointer, 8).replace(/\.$/, ''), body_md: m.words.text, folder: 'jody' } } as MoveOf<'page'>);
      } else fix('M5', m.kind, `Words trimmed from ${n} to ${cap}.`, { ...m, words: { ...m.words, text: truncateWords(m.words.text, cap) } } as Move);
    }
  }
  if (ownWords(m) > CAPS.surface && m.words) {
    const spare = Math.max(1, CAPS.surface - (ownWords(m) - wordCount(m.words.text)));
    fix('M5', m.kind, `Over ${CAPS.surface} words before a tap: trimmed.`, { ...m, words: { ...m.words, text: truncateWords(m.words.text, spare) } } as Move);
  }
  if (wordCount(m.why) > CAPS.why) fix('M5', m.kind, `The reason trimmed to ${CAPS.why} words.`, { ...m, why: truncateWords(m.why, CAPS.why) } as Move);

  // M12: the payload has the shape its primitive needs.
  if (m.kind === 'prepare' && (!m.payload.title || !m.payload.result || typeof m.payload.data !== 'object')) return blocked('M12', 'Prepared work without a title, a kind or data.');
  if (m.kind === 'propose' && m.payload.change.length === 0) return blocked('M12', 'A proposal with no change.');
  if (m.kind === 'page' && !m.payload.body_md.trim()) return blocked('M12', 'A page with no body.');
  if ((m.kind === 'note' || m.kind === 'place' || m.kind === 'say') && !m.words?.text.trim()) return blocked('M12', 'Nothing to show.');

  // M7: a claim about the world has a source.
  if (m.sources.length === 0 && m.kind !== 'retire' && !(m.kind === 'act' && m.instructed)) return blocked('M7', 'No source for what it says.');

  // M6: grounding.
  const g = checkGrounding(shownText(m).join('\n'), ctx.evidence);
  if (!g.ok) return blocked('M6', `Not in the evidence: ${g.missing.join(', ')}.`, g.missing);

  // M10: a notification is one line and opens something.
  if (m.kind === 'notify' && (!m.words?.text || !ctx.board.items[m.payload.open])) return blocked('M10', 'A notification needs one line and an item to open.');

  // M11: board budgets. Below rung 3, a full board folds new things into the brief.
  if ((m.kind === 'place' || m.kind === 'ask' || m.kind === 'page') && !m.instructed) {
    if (m.kind === 'ask' && ctx.situation.board.open_questions >= ctx.budgets.open_questions_max) return hold('M11', 'Three questions are already open.');
    if (m.kind === 'ask' && ctx.situation.budgets.questions_today >= ctx.budgets.unrequested_questions_per_day) return hold('M11', 'Enough unrequested questions for one day.');
    if (m.rung < 3 && ctx.situation.board.jody_items_in_view >= ctx.budgets.jody_items_in_view_max) {
      // With a catalog, the brief must say it takes lines. Otherwise the move waits.
      const briefKey = ['brief', 'morning_brief'].find((k) => ctx.board.widgets?.[k] && ctx.board.items[ctx.board.widgets[k]!]);
      const takesLines = (k: string): boolean => { const f = fit({ lines: ['x'] }, ctx.widgets?.card(k)?.accepts ?? null); return !!ctx.widgets?.card(k)?.accepts && f.ok && !f.dropped.length; };
      const brief = briefKey && (!ctx.widgets || takesLines(briefKey)) ? briefKey : undefined;
      const text = m.words?.text ?? (m.kind === 'ask' ? m.payload.question : '');
      if (brief && text) fix('M11', 'refresh', 'The board is full, so it rides in the brief.',
        { ...base(), kind: 'refresh', anchor: { widget: brief }, payload: { data: { lines: [text] } } } as MoveOf<'refresh'>);
      else return hold('M11', 'The board is full.');
    }
  }

  // M8: anything about a person is prose, private, and waits for a private moment.
  if (m.private) {
    if (m.kind === 'notify') return blocked('M8', 'Nothing private goes in a notification.');
    const s = ctx.situation;
    if (s.attention.meeting_tab_in_front || s.calendar.in_meeting) return hold('M8', 'Private. Held until no meeting is in front.');
  }

  return { move: m, corrections, held: false };
}
