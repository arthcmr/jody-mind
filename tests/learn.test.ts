import { describe, expect, it } from 'vitest';
import {
  createDerivedStore, createLedgers, createMind, DAY,
  type Outcome, type OutcomeKind,
} from '../src/index.js';
import { createSimHost } from '../src/sim/host.js';
import {
  proposeShifts, applyLearning, sureReliability, calibrationWarning, explanationLevel, countByKind, styleFrom, earnedKinds,
  type RungShift,
} from '../src/learn/index.js';
import type { BoardSignal } from '../src/types/world.js';
import type { Sure } from '../src/types/judge.js';
import * as learn from '../src/learn/index.js';

const T0 = Date.UTC(2026, 11, 15, 18, 0); // Tue Dec 15 2026, 10:00 in Los Angeles
const KIND = 'mail.customer';
let seq = 0;
function oc(case_kind: string, outcome: OutcomeKind, at: number, extra: Partial<Outcome> = {}): Outcome {
  return { id: `o${seq++}`, at, move_id: `m${seq}`, case_kind, move_kind: 'note', rung: 2, outcome, ...extra };
}
/** `bad` unwelcome outcomes and `good` welcome ones, all one day old. */
function mix(kind: string, bad: number, good: number, at = T0 - DAY, badKind: OutcomeKind = 'removed'): Outcome[] {
  return [...Array.from({ length: bad }, () => oc(kind, badKind, at)), ...Array.from({ length: good }, () => oc(kind, 'opened', at))];
}

describe('proposeShifts thresholds', () => {
  it('needs at least 8 outcomes', () => {
    expect(proposeShifts(mix(KIND, 7, 0), T0, {})).toEqual([]);
    expect(proposeShifts(mix(KIND, 8, 0), T0, {})).toHaveLength(1);
  });
  it('60 percent unwelcome goes quieter, just under does not', () => {
    // 10 outcomes: 6 bad is 60 percent, 5 bad is 50 percent
    const p = proposeShifts(mix(KIND, 6, 4), T0, {});
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ case_kind: KIND, shift: -1, from: 0, n: 10 });
    expect(proposeShifts(mix(KIND, 5, 5), T0, {})).toEqual([]);
    // 9 outcomes: 5 bad is 55.6 percent, no change
    expect(proposeShifts(mix(KIND, 5, 4), T0, {})).toEqual([]);
  });
  it('ignored counts against', () => {
    const rows = [...mix(KIND, 0, 3), ...Array.from({ length: 5 }, () => oc(KIND, 'ignored', T0 - DAY))];
    const p = proposeShifts(rows, T0, {});
    expect(p[0]?.shift).toBe(-1);
    expect(p[0]?.why).toBe('You ignored 5 of the last 8 of these.');
  });
  it('85 percent welcome goes sooner, just under does not', () => {
    // 20 outcomes: 17 welcome is exactly 85 percent, 16 is 80
    const p = proposeShifts(mix(KIND, 3, 17), T0, {});
    expect(p[0]).toMatchObject({ shift: 1, from: 0 });
    expect(proposeShifts(mix(KIND, 4, 16), T0, {})).toEqual([]);
    // 7 of 8 is 87.5 percent
    expect(proposeShifts(mix(KIND, 1, 7), T0, {})[0]?.shift).toBe(1);
    // 6 of 8 is 75 percent
    expect(proposeShifts(mix(KIND, 2, 6), T0, {})).toEqual([]);
  });
  it('writes a plain reason', () => {
    expect(proposeShifts(mix(KIND, 7, 2), T0, {})[0]?.why).toBe('You removed 7 of the last 9 of these.');
    const mixed = [...mix(KIND, 4, 1), ...mix(KIND, 3, 0, T0 - DAY, 'undone')];
    expect(proposeShifts(mixed, T0, {})[0]?.why).toBe('You passed on 7 of the last 8 of these.');
    expect(proposeShifts(mix(KIND, 1, 8), T0, {})[0]?.why).toBe('You acted on 8 of the last 9 of these.');
  });
});

describe('window, clamp, lockout and one change per call', () => {
  it('only looks at the last 30 days', () => {
    const old = mix(KIND, 9, 0, T0 - 31 * DAY);
    expect(proposeShifts(old, T0, {})).toEqual([]);
    const edge = mix(KIND, 9, 0, T0 - 29 * DAY);
    expect(proposeShifts(edge, T0, {})).toHaveLength(1);
    // Old welcome rows outside the window do not dilute recent bad ones
    expect(proposeShifts([...old.map((o) => ({ ...o, outcome: 'opened' as const })), ...mix(KIND, 8, 0)], T0, {})).toHaveLength(1);
  });
  it('never goes beyond one rung either way', () => {
    const down: Record<string, RungShift> = { [KIND]: { shift: -1, at: T0 - 20 * DAY, why: 'x', n: 9 } };
    expect(proposeShifts(mix(KIND, 9, 0), T0, down)).toEqual([]);
    const up: Record<string, RungShift> = { [KIND]: { shift: 1, at: T0 - 20 * DAY, why: 'x', n: 9 } };
    expect(proposeShifts(mix(KIND, 0, 9), T0, up)).toEqual([]);
    // From -1 a welcoming run goes back to 0, not to +1
    expect(proposeShifts(mix(KIND, 0, 9), T0, down)[0]).toMatchObject({ shift: 0, from: -1 });
  });
  it('leaves a kind alone for 7 days after it changed', () => {
    const cur = (ago: number): Record<string, RungShift> => ({ [KIND]: { shift: 1, at: T0 - ago, why: 'x', n: 9 } });
    expect(proposeShifts(mix(KIND, 9, 0), T0, cur(6 * DAY + 23 * 3600000))).toEqual([]);
    expect(proposeShifts(mix(KIND, 9, 0), T0, cur(7 * DAY))[0]).toMatchObject({ shift: 0, from: 1 });
  });
  it('changes at most one kind per call, the strongest evidence', () => {
    const rows = [...mix('mail.vendor', 6, 4), ...mix('mail.team', 9, 1), ...mix('calendar.updated', 0, 10)];
    const p = proposeShifts(rows, T0, {});
    expect(p).toHaveLength(1);
    expect(p[0]?.case_kind).toBe('calendar.updated'); // 100 percent beats 90 and 60
    const p2 = proposeShifts(rows.filter((o) => o.case_kind !== 'calendar.updated'), T0, {});
    expect(p2.map((x) => x.case_kind)).toEqual(['mail.team']);
  });
  it('a locked kind does not block another from changing', () => {
    const rows = [...mix('mail.team', 10, 0), ...mix('mail.vendor', 7, 3)];
    const p = proposeShifts(rows, T0, { 'mail.team': { shift: 1, at: T0 - DAY, why: 'x', n: 9 } });
    expect(p.map((x) => x.case_kind)).toEqual(['mail.vendor']);
  });
});

describe('applyLearning', () => {
  function setup() {
    let t = T0;
    const clock = { now: () => t };
    const store = createDerivedStore(clock);
    const ledgers = createLedgers(store, 'America/Los_Angeles');
    return { store, ledgers, set: (x: number) => { t = x; }, clock };
  }
  const seed = (ledgers: ReturnType<typeof createLedgers>, kind: string, bad: number, good: number, at: number) => {
    for (const o of mix(kind, bad, good, at)) { const { id: _id, ...rest } = o; ledgers.outcome(rest); }
  };
  it('writes the shift to the store and returns what changed', () => {
    const { store, ledgers } = setup();
    seed(ledgers, KIND, 7, 2, T0 - DAY);
    const out = applyLearning(store, ledgers, T0);
    expect(out).toHaveLength(1);
    expect(store.get<RungShift>('rung_shift', KIND)).toEqual({ shift: -1, at: T0, why: 'You removed 7 of the last 9 of these.', n: 9 });
  });
  it('runs at most once in 7 days, even for a different kind', () => {
    const { store, ledgers, set } = setup();
    seed(ledgers, KIND, 7, 2, T0 - DAY);
    expect(applyLearning(store, ledgers, T0)).toHaveLength(1);
    seed(ledgers, 'mail.team', 9, 0, T0);
    set(T0 + 6 * DAY);
    expect(applyLearning(store, ledgers, T0 + 6 * DAY)).toEqual([]);
    expect(store.get('rung_shift', 'mail.team')).toBeUndefined();
    set(T0 + 7 * DAY);
    expect(applyLearning(store, ledgers, T0 + 7 * DAY).map((p) => p.case_kind)).toEqual(['mail.team']);
  });
  it('an empty run still counts as a run', () => {
    const { store, ledgers, set } = setup();
    expect(applyLearning(store, ledgers, T0)).toEqual([]);
    seed(ledgers, KIND, 9, 0, T0);
    set(T0 + DAY);
    expect(applyLearning(store, ledgers, T0 + DAY)).toEqual([]);
  });
  it('a stored shift is respected on the next run', () => {
    const { store, ledgers, set } = setup();
    seed(ledgers, KIND, 9, 0, T0 - DAY);
    applyLearning(store, ledgers, T0);
    set(T0 + 8 * DAY);
    // Still bad, already at -1: nothing more to do
    seed(ledgers, KIND, 9, 0, T0 + 7 * DAY);
    expect(applyLearning(store, ledgers, T0 + 8 * DAY)).toEqual([]);
    expect(store.get<RungShift>('rung_shift', KIND)?.shift).toBe(-1);
  });
});

describe('reliability', () => {
  const withSure = (sure: Sure, good: number, bad: number): Outcome[] => [
    ...Array.from({ length: good }, () => oc(KIND, 'kept', T0, { sure })),
    ...Array.from({ length: bad }, () => oc(KIND, 'marked_wrong', T0, { sure })),
  ];
  it('counts moves and welcome share per word', () => {
    const t = sureReliability([...withSure('sure', 9, 1), ...withSure('likely', 3, 1), ...withSure('guess', 0, 2), oc(KIND, 'kept', T0)]);
    expect(t.sure).toEqual({ moves: 10, welcome: 9, share: 0.9 });
    expect(t.likely).toEqual({ moves: 4, welcome: 3, share: 0.75 });
    expect(t.guess).toEqual({ moves: 2, welcome: 0, share: 0 });
  });
  it('warns only with 20 or more each and sure no better than likely', () => {
    expect(calibrationWarning(sureReliability([...withSure('sure', 15, 5), ...withSure('likely', 18, 2)]))).toMatch(/Sure is not earning its word/);
    expect(calibrationWarning(sureReliability([...withSure('sure', 18, 2), ...withSure('likely', 15, 5)]))).toBeNull();
    expect(calibrationWarning(sureReliability([...withSure('sure', 15, 4), ...withSure('likely', 18, 2)]))).toBeNull(); // 19 sure
    expect(calibrationWarning(sureReliability([...withSure('sure', 15, 5), ...withSure('likely', 18, 1)]))).toBeNull(); // 19 likely
    expect(calibrationWarning(sureReliability([...withSure('sure', 16, 4), ...withSure('likely', 16, 4)]))).not.toBeNull(); // equal
  });
});

describe('decay', () => {
  it('fades from full to short to a word', () => {
    expect([1, 2, 3, 9, 10, 50].map((n) => explanationLevel(n))).toEqual(['full', 'full', 'short', 'short', 'word', 'word']);
  });
  it('is silent only for own-reversibility housekeeping, once familiar', () => {
    expect(explanationLevel(10, true)).toBe('silent');
    expect(explanationLevel(9, true)).toBe('short');
    expect(explanationLevel(1, true)).toBe('full');
  });
  it('counts by kind', () => {
    expect(countByKind([oc('a', 'kept', T0), oc('a', 'kept', T0), oc('b', 'kept', T0)])).toEqual({ a: 2, b: 1 });
  });
});

describe('style', () => {
  const base = { preferred_length: 0.5, list_tolerance: 0.5, explanation_appetite: 0.5 };
  const sig = (kind: BoardSignal['kind'], detail?: Record<string, unknown>): BoardSignal => ({ kind, at: T0, item: 'i', jodys: true, ...(detail ? { detail } : {}) });
  it('nudges by 0.05', () => {
    expect(styleFrom(base, [sig('sent_edited', { shorter: true })]).preferred_length).toBe(0.45);
    expect(styleFrom(base, [sig('opened', { form: 'page' })]).explanation_appetite).toBe(0.55);
    expect(styleFrom(base, [sig('removed', { form: 'list' })]).list_tolerance).toBe(0.45);
  });
  it('ignores signals that do not apply', () => {
    expect(styleFrom(base, [sig('sent_edited'), sig('opened'), sig('removed'), { ...sig('removed', { form: 'list' }), jodys: false }])).toEqual(base);
  });
  it('never moves more than 0.15 and stays inside 0 to 1', () => {
    const many = Array.from({ length: 10 }, () => sig('sent_edited', { shorter: true }));
    expect(styleFrom(base, many).preferred_length).toBe(0.35);
    expect(styleFrom({ ...base, preferred_length: 0.02 }, many).preferred_length).toBe(0);
    const pages = Array.from({ length: 10 }, () => sig('opened', { form: 'page' }));
    expect(styleFrom({ ...base, explanation_appetite: 0.98 }, pages).explanation_appetite).toBe(1);
  });
});

describe('earnedKinds', () => {
  it('lists case and move kind pairs with five unchanged approvals and no undo', () => {
    const five = Array.from({ length: 5 }, (_, i) => oc(KIND, 'approved_unchanged', T0 + i, { move_kind: 'prepare' }));
    expect(earnedKinds(five)).toEqual([`${KIND}|prepare`]);
    expect(earnedKinds(five.slice(0, 4))).toEqual([]);
    expect(earnedKinds([...five, oc(KIND, 'undone', T0 + 10, { move_kind: 'prepare' })])).toEqual([]);
  });
  it('never earns for outward actions', () => {
    const five = Array.from({ length: 5 }, (_, i) => oc(KIND, 'approved_unchanged', T0 + i, { move_kind: 'act' }));
    expect(earnedKinds(five)).toEqual([]);
  });
  it('is re-exported from the learn index', () => {
    expect(learn.earnedKinds).toBe(earnedKinds);
  });
});

describe('integration with the mind', () => {
  async function rungFor(shiftFirst: boolean): Promise<number> {
    const h = createSimHost({
      now: T0, self: 'alex@lumengrid.com',
      people: [{ id: 'p1', name: 'Rachel Kim', email: 'rachel@redwood.com', role: 'customer' }],
    });
    const ledgers = createLedgers(h.ports.store, 'America/Los_Angeles');
    if (shiftFirst) {
      for (const o of mix(KIND, 8, 1, T0 - 2 * DAY)) { const { id: _id, ...rest } = o; ledgers.outcome(rest); }
      const changed = applyLearning(h.ports.store, ledgers, T0);
      expect(changed[0]).toMatchObject({ case_kind: KIND, shift: -1 });
    }
    const mind = createMind(h.ports, { principal: { name: 'Alex Rivera', role: 'COO', email: 'alex@lumengrid.com' }, tz: 'America/Los_Angeles' });
    const d = await mind.ingest({
      kind: 'mail', id: 's2', at: T0,
      message: { id: 'm2', thread_id: 't2', at: T0, from: { name: 'Rachel Kim', email: 'rachel@redwood.com' }, to: ['alex@lumengrid.com'], cc: [], subject: 'Renewal terms', snippet: 'Can you confirm the renewal terms by 3pm?', labels: ['UNREAD'] },
    });
    expect(d.ruling).toBeDefined();
    return d.ruling!.rung;
  }
  it('a learned -1 shift lands the same signal one rung lower', async () => {
    const before = await rungFor(false);
    const after = await rungFor(true);
    expect(before).toBeGreaterThan(0);
    expect(after).toBe(before - 1);
  });
});
