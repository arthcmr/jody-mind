/**
 * Validators M1 to M13. They run on the move, after it is written and before it is compiled.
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

export interface ValidateContext {
  board: BoardSnapshot;
  situation: Situation;
  budgets: Budgets;
  /** Item ids the Judge was offered as anchors. Empty means any existing item is fine. */
  offered: string[];
  /** The case's live item on the board, if it has one. */
  case_item?: string;
  evidence: GroundingContext;
}

export interface Validated { move: Move | null; corrections: Correction[]; held: boolean; missing?: string[] }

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

const touchesTheirs = (ops: Op_[], board: BoardSnapshot): boolean =>
  ops.some((o) => (o.op === 'patch' || o.op === 'remove') && !!board.items[o.id] && !isJodys(board.items[o.id]) && board.items[o.id]!.type !== 'widget');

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
  const hold = (rule: string, detail: string): Validated => { fix(rule, 'held', detail); return { move: m, corrections, held: true }; };

  if (m.kind === 'none') return { move: m, corrections, held: false };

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
      const brief = ctx.board.widgets?.brief;
      const text = m.words?.text ?? (m.kind === 'ask' ? m.payload.question : '');
      if (brief && text) fix('M11', 'refresh', 'The board is full, so it rides in the brief.',
        { ...base(), kind: 'refresh', anchor: { widget: 'brief' }, payload: { data: { lines: [text] } } } as MoveOf<'refresh'>);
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
