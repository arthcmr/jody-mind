/** Word caps. One table, EXPRESSION_LAYER_SPEC section 5. */
import type { Move, WordForm } from '../types/move.js';
import { wordCount } from '../util/text.js';

export const CAPS = {
  word: 1, note: 12, line: 25, question: 15, option: 3, prose: 40,
  list_min: 3, list_max: 5, list_item: 12, why: 12, quote: 20,
  /** Everything of Jody's own a person sees before a tap. */
  surface: 40,
  /** Widgets Jody may offer in a day without being asked. The app's `max_unrequested_widgets_per_day`. */
  widgets_unrequested_day: 1,
} as const;

export const formCap = (form: WordForm): number =>
  form === 'word' ? CAPS.word : form === 'line' ? CAPS.line : form === 'prose' ? CAPS.prose : CAPS.list_max * CAPS.list_item;

/** Jody's own words on a move: the words slot, a question, a title. Data in a card does not count. */
export function ownWords(m: Move): number {
  let n = m.words ? (m.words.form === 'list' ? (m.words.items ?? []).reduce((a, x) => a + wordCount(x), 0) + wordCount(m.words.text) : wordCount(m.words.text)) : 0;
  if (m.kind === 'ask') n += wordCount(m.payload.question);
  if (m.kind === 'prepare') n += wordCount(m.payload.title);
  if (m.kind === 'page') n += wordCount(m.payload.title);
  if (m.kind === 'notify') n += wordCount(m.payload.title);
  return n;
}

/** The cap on the words slot for a kind: a note is tighter than a line. */
export function wordsCapFor(m: Move): number {
  if (!m.words) return 0;
  if (m.kind === 'note' || m.kind === 'place') return CAPS.note;
  if (m.kind === 'act') return m.words.form === 'word' ? CAPS.word : CAPS.line;
  if (m.kind === 'notify') return CAPS.line;
  return formCap(m.words.form);
}
