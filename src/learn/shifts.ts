/**
 * Learning rung shifts from the outcome ledger. COMMON_SENSE_SPEC section 8, EXPRESSION_LAYER_SPEC
 * section 8. No model. A shift is one rung either way, a kind changes at most once a week, and
 * only one kind changes per run, so the table moves one row a week at most.
 */
import type { DerivedStore } from '../ports.js';
import type { Ledgers, Outcome, OutcomeKind } from '../ledgers/ledgers.js';
import { DAY } from '../util/time.js';

export const WELCOME: ReadonlySet<OutcomeKind> = new Set<OutcomeKind>(['approved_unchanged', 'approved_edited', 'opened', 'kept', 'answered']);
export const UNWELCOME: ReadonlySet<OutcomeKind> = new Set<OutcomeKind>(['undone', 'declined', 'removed', 'marked_wrong']);

export interface RungShift { shift: -1 | 0 | 1; at: number; why: string; n: number }
export interface ShiftProposal extends RungShift { case_kind: string; from: -1 | 0 | 1 }

export const WINDOW_MS = 30 * DAY;
export const LOCKOUT_MS = 7 * DAY;
export const MIN_OUTCOMES = 8;
export const QUIETER_AT = 0.6;
export const SOONER_AT = 0.85;

const clampShift = (n: number): -1 | 0 | 1 => (n <= -1 ? -1 : n >= 1 ? 1 : 0);
const VERB: Partial<Record<OutcomeKind, string>> = { undone: 'undid', declined: 'declined', removed: 'removed', marked_wrong: 'marked wrong', ignored: 'ignored' };

function whyQuieter(rows: Outcome[], against: number): string {
  const counts = new Map<OutcomeKind, number>();
  for (const o of rows) if (o.outcome === 'ignored' || UNWELCOME.has(o.outcome)) counts.set(o.outcome, (counts.get(o.outcome) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const verb = counts.size === 1 && top ? (VERB[top[0]] ?? 'passed on') : 'passed on';
  return `You ${verb} ${against} of the last ${rows.length} of these.`;
}

/** At most one change: the kind with the strongest evidence. Pure. */
export function proposeShifts(outcomes: Outcome[], now: number, current: Record<string, RungShift>): ShiftProposal[] {
  const byKind = new Map<string, Outcome[]>();
  for (const o of outcomes) {
    if (o.at <= now - WINDOW_MS || o.at > now) continue;
    const list = byKind.get(o.case_kind);
    if (list) list.push(o); else byKind.set(o.case_kind, [o]);
  }
  let best: { p: ShiftProposal; strength: number } | null = null;
  for (const [kind, rows] of [...byKind.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const n = rows.length;
    if (n < MIN_OUTCOMES) continue;
    const cur = current[kind];
    if (cur && now - cur.at < LOCKOUT_MS) continue;
    const from = cur?.shift ?? 0;
    const welcome = rows.filter((o) => WELCOME.has(o.outcome)).length;
    const against = n - welcome;
    let to: -1 | 0 | 1 | null = null;
    let share = 0;
    let why = '';
    if (against / n >= QUIETER_AT) { to = clampShift(from - 1); share = against / n; why = whyQuieter(rows, against); }
    else if (welcome / n >= SOONER_AT) { to = clampShift(from + 1); share = welcome / n; why = `You acted on ${welcome} of the last ${n} of these.`; }
    if (to == null || to === from) continue;
    const strength = share * 1000 + n;
    if (!best || strength > best.strength) best = { p: { case_kind: kind, from, shift: to, at: now, why, n }, strength };
  }
  return best ? [best.p] : [];
}

const RUN_KIND = 'learn_run';
const RUN_ID = 'last';
const SHIFT_TTL = 30 * DAY;

/** Read the shifts for the kinds that have outcomes. */
export function currentShifts(store: DerivedStore, outcomes: Outcome[]): Record<string, RungShift> {
  const out: Record<string, RungShift> = {};
  for (const k of new Set(outcomes.map((o) => o.case_kind))) {
    const s = store.get<RungShift>('rung_shift', k);
    if (s) out[k] = s;
  }
  return out;
}

/** Run the weekly learning step. Does nothing if it already ran in the last seven days. */
export function applyLearning(store: DerivedStore, ledgers: Ledgers, now: number): ShiftProposal[] {
  const last = store.get<{ at: number }>(RUN_KIND, RUN_ID);
  if (last && now - last.at < LOCKOUT_MS) return [];
  const outcomes = ledgers.outcomes();
  const changed = proposeShifts(outcomes, now, currentShifts(store, outcomes));
  for (const p of changed) {
    store.put('rung_shift', p.case_kind, { shift: p.shift, at: p.at, why: p.why, n: p.n } satisfies RungShift, { ttl_ms: SHIFT_TTL, source: 'jody' });
  }
  store.put(RUN_KIND, RUN_ID, { at: now }, { ttl_ms: SHIFT_TTL, source: 'jody' });
  return changed;
}
