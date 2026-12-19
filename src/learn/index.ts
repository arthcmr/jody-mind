export * from './shifts.js';
export * from './reliability.js';
export * from './decay.js';
export * from './style.js';
export * from './widgets.js';

import { earned } from '../moves/autonomy.js';
import type { Outcome } from '../ledgers/ledgers.js';

/**
 * Move kinds that can act outward and so never earn automatic handling. Outcomes do not record the
 * tool, so `act` (the only kind that calls tools such as send) is excluded as a whole.
 */
const OUTWARD_KINDS: ReadonlySet<string> = new Set(['act', 'none', 'retire']);

/**
 * The case_kind and move_kind pairs ("mail.customer|draft") whose history earned automatic
 * handling: five unchanged approvals and no undo since. Never for outward actions.
 */
export function earnedKinds(outcomes: Outcome[]): string[] {
  const groups = new Map<string, Outcome[]>();
  for (const o of outcomes) {
    if (OUTWARD_KINDS.has(o.move_kind)) continue;
    const k = `${o.case_kind}|${o.move_kind}`;
    const g = groups.get(k);
    if (g) g.push(o); else groups.set(k, [o]);
  }
  const out: string[] = [];
  for (const [k, rows] of groups) {
    const hist = rows.flatMap((r) => (r.outcome === 'approved_unchanged' || r.outcome === 'approved_edited' || r.outcome === 'undone' || r.outcome === 'declined' ? [{ outcome: r.outcome, at: r.at }] : []));
    if (earned(hist)) out.push(k);
  }
  return out.sort();
}
