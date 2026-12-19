/** The scenario suite: 104 records from Intelligence3/docs/SCENARIOS.md, each one executable. */
import type { ScenarioResult } from '../sim/types.js';
import { MV } from './records/mv.js';
import { JD } from './records/jd.js';
import { AK } from './records/ak.js';
import { CS } from './records/cs.js';
import { GR } from './records/gr.js';
import { IN } from './records/in.js';
import { FW } from './records/fw.js';
import { WG } from './records/wg.js';
import { runOne, runScenarios as runList, type ScenarioFilter } from './run.js';
import type { Scenario } from './types.js';

export const SCENARIOS: Scenario[] = [...MV, ...JD, ...AK, ...CS, ...GR, ...IN, ...FW, ...WG];

export const runScenarios = (filter?: ScenarioFilter): Promise<ScenarioResult[]> => runList(SCENARIOS, filter);
export { runOne };
export type { Scenario, ScenarioFilter };

export interface Tally { total: number; passed: number; failed: number; skipped: number }
export interface Summary extends Tally {
  by_group: Record<string, Tally>;
  holdout: { total: number; passed: number };
}

export function summarize(results: ScenarioResult[]): Summary {
  const zero = (): Tally => ({ total: 0, passed: 0, failed: 0, skipped: 0 });
  const out: Summary = { ...zero(), by_group: {}, holdout: { total: 0, passed: 0 } };
  for (const r of results) {
    const g = (out.by_group[r.group] ??= zero());
    for (const t of [out, g]) {
      t.total++;
      if (r.skipped) t.skipped++; else if (r.pass) t.passed++; else t.failed++;
    }
    if (r.holdout) { out.holdout.total++; if (r.pass) out.holdout.passed++; }
  }
  return out;
}
