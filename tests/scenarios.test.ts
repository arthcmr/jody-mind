import { describe, expect, it } from 'vitest';
import { SCENARIOS, runOne, runScenarios, summarize } from '../src/scenarios/index.js';
import { checks } from '../src/scenarios/types.js';

const COUNTS: Record<string, number> = { MV: 20, JD: 16, AK: 9, CS: 16, GR: 6, IN: 13, FW: 10, WG: 14 };
/** The records the bank marks holdout (SCENARIOS.md, "Holdout: yes"). */
const HOLDOUT = [
  'MV-04', 'MV-08', 'MV-12', 'MV-16', 'MV-20', 'JD-04', 'JD-08', 'JD-12', 'JD-16', 'AK-04', 'AK-08',
  'CS-04', 'CS-08', 'CS-12', 'CS-16', 'GR-04', 'IN-04', 'IN-08', 'IN-12', 'FW-04', 'FW-08',
];

describe('the scenario bank', () => {
  it('has all 104 ids, once each', () => {
    const want = Object.entries(COUNTS).flatMap(([g, n]) => Array.from({ length: n }, (_, i) => `${g}-${String(i + 1).padStart(2, '0')}`));
    const got = SCENARIOS.map((s) => s.id);
    expect(new Set(got).size).toBe(got.length);
    expect([...got].sort()).toEqual([...want].sort());
    expect(got).toHaveLength(104);
  });

  it('has the group counts of the bank', () => {
    for (const [g, n] of Object.entries(COUNTS)) expect(SCENARIOS.filter((s) => s.group === g)).toHaveLength(n);
  });

  it('marks exactly the 21 holdouts of the bank', () => {
    expect(SCENARIOS.filter((s) => s.holdout).map((s) => s.id).sort()).toEqual([...HOLDOUT].sort());
    expect(HOLDOUT).toHaveLength(21);
  });

  it('gives every record a given, an expectation and a typed skip reason', () => {
    for (const s of SCENARIOS) {
      expect(s.given.length, s.id).toBeGreaterThan(10);
      expect(s.expect.length, s.id).toBeGreaterThan(10);
      if (s.skip) expect(s.skip, s.id).toMatch(/^(CORE|NOT BUILT): /);
    }
  });
});

describe('the assertion kit', () => {
  it('fails when a check does not hold', () => {
    const c = checks();
    c.ok('holds', true);
    c.ok('breaks', false, 'detail');
    const r = c.done('summary');
    expect(r.pass).toBe(false);
    expect(r.got).toContain('breaks (detail)');
  });
});

describe('the scenario suite, run against the real code', () => {
  it('passes every record that is not skipped, and prints the summary and the skips', async () => {
    const results = await runScenarios();
    const summary = summarize(results);
    const failures = results.filter((r) => !r.pass && !r.skipped);
    const skips = SCENARIOS.filter((s) => s.skip);
    console.info(`scenarios: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped of ${summary.total}; holdout ${summary.holdout.passed}/${summary.holdout.total} passed`);
    console.info(`by group: ${Object.entries(summary.by_group).map(([g, t]) => `${g} ${t.passed}/${t.total} (${t.skipped} skipped)`).join(', ')}`);
    for (const s of skips) console.info(`skipped ${s.id}: ${s.skip}`);
    expect(failures.map((r) => `${r.id}: ${r.detail}`), 'records that fail').toEqual([]);
    expect(summary.total).toBe(104);
    expect(summary.holdout.total).toBe(21);
  });

  it('maps a skip to a skipped result with the reason as its detail', async () => {
    const skipped = (await runScenarios()).filter((r) => r.skipped);
    expect(skipped.length).toBe(SCENARIOS.filter((s) => s.skip).length);
    for (const r of skipped) {
      expect(r.pass).toBe(false);
      expect(r.detail).toMatch(/^(CORE|NOT BUILT): /);
    }
  });

  it('filters by group and by holdout', async () => {
    expect(await runScenarios({ group: 'GR' })).toHaveLength(6);
    expect(await runScenarios({ holdout: true })).toHaveLength(21);
  });

  it('keeps every CORE skip honest: the record still fails against the code', async () => {
    const stale: string[] = [];
    for (const s of SCENARIOS.filter((x) => x.skip?.startsWith('CORE:'))) {
      const live = await runOne({ ...s, skip: undefined as never });
      if (live.pass) stale.push(s.id);
    }
    expect(stale, 'CORE skips that now pass: remove the skip').toEqual([]);
  });
});
