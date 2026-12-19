/** Runs records and turns their outcomes into the `ScenarioResult` rows the dashboard and the tests share. */
import type { ScenarioResult } from '../sim/types.js';
import type { Scenario } from './types.js';

export interface ScenarioFilter { group?: string; holdout?: boolean }

export async function runOne(s: Scenario): Promise<ScenarioResult> {
  const head = { id: s.id, group: s.group, title: s.title, holdout: s.holdout };
  if (s.skip) return { ...head, pass: false, skipped: true, detail: s.skip };
  try {
    const r = await s.run();
    return { ...head, pass: r.pass, detail: `Expected: ${s.expect} Got: ${r.got}` };
  } catch (err) {
    const name = err instanceof Error ? err.name : 'Error';
    return { ...head, pass: false, detail: `Expected: ${s.expect} Got: threw ${name}` };
  }
}

export async function runScenarios(all: Scenario[], filter?: ScenarioFilter): Promise<ScenarioResult[]> {
  const picked = all.filter((s) => (!filter?.group || s.group === filter.group) && (filter?.holdout === undefined || s.holdout === filter.holdout));
  const out: ScenarioResult[] = [];
  for (const s of picked) out.push(await runOne(s));
  return out;
}
