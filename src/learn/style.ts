/** Small nudges to the style profile from board signals. EXPRESSION_LAYER_SPEC section 8. */
import type { StyleProfile } from '../types/judge.js';
import type { BoardSignal } from '../types/world.js';

export const STEP = 0.05;
export const MAX_MOVE = 0.15;

const is = (s: BoardSignal, key: string, value: string) => s.detail?.[key] === value;
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const round = (n: number) => Math.round(n * 1000) / 1000;

export function styleFrom(prev: StyleProfile, signals: BoardSignal[]): StyleProfile {
  const delta = { preferred_length: 0, list_tolerance: 0, explanation_appetite: 0 };
  for (const s of signals) {
    if (!s.jodys) continue;
    if (s.kind === 'sent_edited' && s.detail?.shorter === true) delta.preferred_length -= STEP;
    else if (s.kind === 'opened' && (is(s, 'form', 'page') || is(s, 'type', 'page'))) delta.explanation_appetite += STEP;
    else if (s.kind === 'removed' && (is(s, 'form', 'list') || is(s, 'type', 'list'))) delta.list_tolerance -= STEP;
  }
  const move = (key: keyof StyleProfile): number => {
    const d = Math.max(-MAX_MOVE, Math.min(MAX_MOVE, delta[key]));
    return round(clamp01(prev[key] + d));
  };
  return { preferred_length: move('preferred_length'), list_tolerance: move('list_tolerance'), explanation_appetite: move('explanation_appetite') };
}
