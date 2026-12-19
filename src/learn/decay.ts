/** Explanations fade as they become familiar. EXPRESSION_LAYER_SPEC section 6. */
import type { Outcome } from '../ledgers/ledgers.js';
import type { JournalEntry } from '../types/move.js';

export type ExplanationLevel = 'full' | 'short' | 'word' | 'silent';

/**
 * `timesSeen` counts this showing, so the first time is 1. Times 1 and 2 are full, 3 to 9 short,
 * 10 and later a word. Own-reversibility housekeeping goes silent from the 10th.
 */
export function explanationLevel(timesSeen: number, ownHousekeeping = false): ExplanationLevel {
  if (timesSeen <= 2) return 'full';
  if (timesSeen <= 9) return 'short';
  return ownHousekeeping ? 'silent' : 'word';
}

/** Count outcomes by case kind, or journal entries by move kind. */
export function countByKind(rows: (Outcome | JournalEntry)[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = 'case_kind' in r ? r.case_kind : r.kind;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}
