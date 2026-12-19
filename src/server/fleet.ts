/**
 * Server side, part 2: fleet learning without content. Clients report counts of what people did
 * with Jody's moves, keyed only by the cell of the rung table and the rung used. The server adds
 * them up and proposes a default table for everyone. No text, no ids, no person.
 */
import type { NeedsThem, Stakes } from '../types/judge.js';
import type { Rung } from '../types/move.js';
import { DEFAULT_TABLE, type RungTable } from '../judge/rung.js';
import type { Outcome } from '../ledgers/ledgers.js';

/** What a client uploads: one row per cell and rung, counts only. */
export interface OutcomeReport {
  stakes: Stakes; needs_them: NeedsThem; rung: Rung;
  /** Shown and used: approved, opened, kept, answered. */
  welcome: number;
  /** Shown and rejected: undone, declined, removed, marked wrong. */
  unwelcome: number;
  /** Shown and ignored. */
  ignored: number;
}

const STAKES: Stakes[] = ['trivial', 'routine', 'matters', 'serious', 'critical'];
const NEEDS: NeedsThem[] = ['no', 'fyi', 'their_call', 'only_they_can'];
const WELCOME = new Set(['approved_unchanged', 'approved_edited', 'opened', 'kept', 'answered']);
const UNWELCOME = new Set(['undone', 'declined', 'removed', 'marked_wrong']);

/** Client side helper: turn the outcome ledger into the content-free report. Rows without a verdict are skipped. */
export function reportOutcomes(outcomes: Outcome[]): OutcomeReport[] {
  const rows = new Map<string, OutcomeReport>();
  for (const o of outcomes) {
    if (!o.stakes || !o.needs_them) continue;
    const k = `${o.stakes}|${o.needs_them}|${o.rung}`;
    const r = rows.get(k) ?? { stakes: o.stakes, needs_them: o.needs_them, rung: o.rung, welcome: 0, unwelcome: 0, ignored: 0 };
    if (WELCOME.has(o.outcome)) r.welcome++; else if (UNWELCOME.has(o.outcome)) r.unwelcome++; else r.ignored++;
    rows.set(k, r);
  }
  return [...rows.values()];
}

/** Drop anything that is not a count in a known cell. A report with extra fields is not trusted. */
export function sanitizeReport(input: unknown): OutcomeReport[] {
  if (!Array.isArray(input)) return [];
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), 10_000) : 0);
  return input.flatMap((r) => {
    if (!r || typeof r !== 'object') return [];
    const o = r as Record<string, unknown>;
    if (!STAKES.includes(o.stakes as Stakes) || !NEEDS.includes(o.needs_them as NeedsThem) || typeof o.rung !== 'number' || !Number.isFinite(o.rung) || o.rung < 0 || o.rung > 5) return [];
    return [{ stakes: o.stakes as Stakes, needs_them: o.needs_them as NeedsThem, rung: Math.floor(o.rung) as Rung, welcome: n(o.welcome), unwelcome: n(o.unwelcome), ignored: n(o.ignored) }];
  });
}

export interface FleetProposal {
  table: RungTable;
  changes: { stakes: Stakes; needs_them: NeedsThem; from: Rung; to: Rung; why: string; n: number }[];
}

/**
 * Propose the next default table. A cell moves one rung at most, only with enough evidence, and
 * never into the top two rungs: interrupting people is not something a fleet average decides.
 */
export function aggregateOutcomes(reports: OutcomeReport[][], current: RungTable = DEFAULT_TABLE, opts: { min_n?: number; min_people?: number } = {}): FleetProposal {
  const minN = opts.min_n ?? 200, minPeople = opts.min_people ?? 20;
  const table: RungTable = JSON.parse(JSON.stringify(current)) as RungTable;
  const changes: FleetProposal['changes'] = [];
  for (const stakes of STAKES) for (const needs of NEEDS) {
    const at = current[stakes][needs];
    let welcome = 0, unwelcome = 0, ignored = 0, peopleSeen = 0;
    for (const person of reports) {
      const rows = person.filter((r) => r.stakes === stakes && r.needs_them === needs && r.rung === at);
      if (rows.length) peopleSeen++;
      for (const r of rows) { welcome += r.welcome; unwelcome += r.unwelcome; ignored += r.ignored; }
    }
    const n = welcome + unwelcome + ignored;
    if (n < minN || peopleSeen < minPeople) continue;
    const bad = (unwelcome + ignored) / n, good = welcome / n;
    if (bad >= 0.6 && at > 0) {
      const to = (at - 1) as Rung;
      table[stakes][needs] = to;
      changes.push({ stakes, needs_them: needs, from: at, to, n, why: `${Math.round(bad * 100)}% were ignored or rejected.` });
    } else if (good >= 0.85 && at < 3) {
      const to = (at + 1) as Rung;
      table[stakes][needs] = to;
      changes.push({ stakes, needs_them: needs, from: at, to, n, why: `${Math.round(good * 100)}% were used.` });
    }
  }
  return { table, changes };
}
