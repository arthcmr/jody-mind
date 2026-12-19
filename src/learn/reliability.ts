/** How far each confidence word can be trusted. COMMON_SENSE_SPEC section 8. */
import type { Outcome } from '../ledgers/ledgers.js';
import type { Sure } from '../types/judge.js';
import { WELCOME } from './shifts.js';

export interface Reliability { moves: number; welcome: number; share: number }
export type ReliabilityTable = Record<Sure, Reliability>;

export const ENOUGH = 20;

export function sureReliability(outcomes: Outcome[]): ReliabilityTable {
  const t: ReliabilityTable = { guess: { moves: 0, welcome: 0, share: 0 }, likely: { moves: 0, welcome: 0, share: 0 }, sure: { moves: 0, welcome: 0, share: 0 } };
  for (const o of outcomes) {
    if (!o.sure) continue;
    const r = t[o.sure];
    r.moves++;
    if (WELCOME.has(o.outcome)) r.welcome++;
  }
  for (const r of Object.values(t)) r.share = r.moves ? r.welcome / r.moves : 0;
  return t;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** A plain sentence when "sure" does no better than "likely", with enough data on both. Else null. */
export function calibrationWarning(t: ReliabilityTable): string | null {
  if (t.sure.moves < ENOUGH || t.likely.moves < ENOUGH) return null;
  if (t.sure.share > t.likely.share) return null;
  return `When I say sure, you welcomed ${pct(t.sure.share)}. When I say likely, ${pct(t.likely.share)}. Sure is not earning its word.`;
}
