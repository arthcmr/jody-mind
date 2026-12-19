import { describe, expect, it } from 'vitest';
import { createLedgers, resetIds } from '../src/index.js';
import { DAY, HOUR, MIN, T0, TZ, freshStore, la } from './helpers.js';

const setup = (start = T0) => { resetIds(); const f = freshStore(start); return { ...f, ledgers: createLedgers(f.store, TZ) }; };

describe('counters roll over by local day', () => {
  it('start at zero for the day of the clock', () => {
    const { ledgers } = setup();
    const c = ledgers.counters(T0);
    expect(c.day).toBe('2026-12-15');
    expect(c).toMatchObject({ came_in: 0, noise: 0, known: 0, quiet: 0, blocked: 0, held: 0, reached: 0, ambient: 0, nudges: 0, last_nudge_at: null, questions: 0, reactions: 0, model_calls: 0, cost_usd: 0 });
  });
  it('bump adds one, or the amount given', () => {
    const { ledgers } = setup();
    ledgers.bump(T0, 'came_in');
    ledgers.bump(T0, 'came_in');
    ledgers.bump(T0, 'noise', 5);
    expect(ledgers.counters(T0)).toMatchObject({ came_in: 2, noise: 5 });
  });
  it('a new local day starts again at zero, and the old day is kept', () => {
    const { ledgers } = setup();
    ledgers.bump(la(2026, 12, 15, 23, 30), 'came_in', 3);
    expect(ledgers.counters(la(2026, 12, 16, 0, 30)).came_in).toBe(0);
    ledgers.bump(la(2026, 12, 16, 0, 30), 'came_in');
    expect(ledgers.counters(la(2026, 12, 15, 23, 59)).came_in).toBe(3);
    expect(ledgers.days().map((d) => [d.day, d.came_in])).toEqual([['2026-12-15', 3], ['2026-12-16', 1]]);
  });
  it('the day changes at local midnight, not at UTC midnight', () => {
    const { ledgers } = setup();
    // 4:30 pm in Los Angeles is already past midnight in UTC.
    const afternoon = la(2026, 12, 15, 16, 30);
    const evening = la(2026, 12, 15, 23, 59);
    ledgers.bump(afternoon, 'came_in');
    expect(ledgers.counters(evening).came_in).toBe(1);
    expect(ledgers.counters(evening).day).toBe('2026-12-15');
  });
  it('nudged counts a nudge and remembers when', () => {
    const { ledgers } = setup();
    ledgers.nudged(T0);
    ledgers.nudged(T0 + 30 * MIN);
    expect(ledgers.counters(T0)).toMatchObject({ nudges: 2, last_nudge_at: T0 + 30 * MIN });
  });
  it('yesterday\'s nudge does not count today', () => {
    const { ledgers } = setup();
    ledgers.nudged(la(2026, 12, 14, 20, 0));
    expect(ledgers.counters(T0).nudges).toBe(0);
    expect(ledgers.counters(T0).last_nudge_at).toBeNull();
  });
  it('cost is a running sum of fractions', () => {
    const { ledgers } = setup();
    ledgers.bump(T0, 'cost_usd', 0.0012);
    ledgers.bump(T0, 'cost_usd', 0.0008);
    expect(ledgers.counters(T0).cost_usd).toBeCloseTo(0.002, 10);
  });
  it('days are kept for 30 days', () => {
    const { ledgers, clock } = setup();
    ledgers.bump(T0, 'came_in');
    clock.advance(29 * DAY);
    expect(ledgers.days()).toHaveLength(1);
    clock.advance(2 * DAY);
    expect(ledgers.days()).toHaveLength(0);
  });
  it('days lists the oldest first', () => {
    const { ledgers } = setup();
    ledgers.bump(la(2026, 12, 17, 9), 'came_in');
    ledgers.bump(la(2026, 12, 15, 9), 'came_in');
    ledgers.bump(la(2026, 12, 16, 9), 'came_in');
    expect(ledgers.days().map((d) => d.day)).toEqual(['2026-12-15', '2026-12-16', '2026-12-17']);
  });
});

describe('asked within seven days', () => {
  it('a question asked a moment ago was asked', () => {
    const { ledgers } = setup();
    ledgers.recordAsked('Which day works for the board prep?', T0);
    expect(ledgers.wasAsked('Which day works for the board prep?', T0 + MIN)).toBe(true);
  });
  it('a question that is much like it was asked', () => {
    const { ledgers } = setup();
    ledgers.recordAsked('Which day works for the board prep?', T0);
    expect(ledgers.wasAsked('Which day works for board prep?', T0 + HOUR)).toBe(true);
  });
  it('a different question was not asked', () => {
    const { ledgers } = setup();
    ledgers.recordAsked('Which day works for the board prep?', T0);
    expect(ledgers.wasAsked('Should I move the vendor call?', T0 + HOUR)).toBe(false);
  });
  it('six days later it still counts, eight days later it does not', () => {
    const { ledgers, clock } = setup();
    ledgers.recordAsked('Which day works for the board prep?', T0);
    clock.set(T0 + 6 * DAY);
    expect(ledgers.wasAsked('Which day works for the board prep?', T0 + 6 * DAY)).toBe(true);
    clock.set(T0 + 8 * DAY);
    expect(ledgers.wasAsked('Which day works for the board prep?', T0 + 8 * DAY)).toBe(false);
  });
  it('the exact seven day edge is already allowed again', () => {
    const { ledgers, clock } = setup();
    ledgers.recordAsked('Which day works for the board prep?', T0);
    clock.set(T0 + 7 * DAY - 1);
    expect(ledgers.wasAsked('Which day works for the board prep?', T0 + 7 * DAY)).toBe(false);
  });
  it('with nothing asked, nothing was asked', () => expect(setup().ledgers.wasAsked('Anything?', T0)).toBe(false));
});

describe('recent outputs keep ten', () => {
  it('keeps the last ten, oldest first', () => {
    const { ledgers } = setup();
    for (let i = 0; i < 14; i++) ledgers.recordOutput('note', `Line number ${i}.`, T0 + i * MIN);
    const out = ledgers.outputs();
    expect(out).toHaveLength(10);
    expect(out.map((o) => o.at)).toEqual(Array.from({ length: 10 }, (_, i) => T0 + (i + 4) * MIN));
  });
  it('stores the shape of an output, not its words', () => {
    const { ledgers } = setup();
    ledgers.recordOutput('say', 'Done. Moved it to later.', T0);
    const [o] = ledgers.outputs();
    expect(o).toEqual({ kind: 'say', at: T0, skeleton: 'say:2:done' });
    expect(JSON.stringify(o)).not.toContain('Moved');
  });
  it('an output with no words has a zero skeleton', () => {
    const { ledgers } = setup();
    ledgers.recordOutput('act', undefined, T0);
    expect(ledgers.outputs()[0]!.skeleton).toBe('act:0');
  });
  it('outputs are kept for two days', () => {
    const { ledgers, clock } = setup();
    ledgers.recordOutput('note', 'A line.', T0);
    clock.advance(DAY);
    expect(ledgers.outputs()).toHaveLength(1);
    clock.advance(DAY + 1);
    expect(ledgers.outputs()).toHaveLength(0);
  });
});

describe('reactions and outcomes', () => {
  it('remembers an item it already reacted to', () => {
    const { ledgers } = setup();
    expect(ledgers.reactedTo('n1')).toBe(false);
    ledgers.recordReaction('n1', T0);
    expect(ledgers.reactedTo('n1')).toBe(true);
    expect(ledgers.reactedTo('n2')).toBe(false);
  });
  it('an outcome gets an id and is listed oldest first', () => {
    const { ledgers } = setup();
    const late = ledgers.outcome({ at: T0 + 5, move_id: 'mv2', case_kind: 'mail.customer', move_kind: 'place', rung: 3, outcome: 'kept' });
    const early = ledgers.outcome({ at: T0, move_id: 'mv1', case_kind: 'mail.customer', move_kind: 'place', rung: 3, outcome: 'undone', stakes: 'matters', needs_them: 'their_call', sure: 'likely' });
    expect(late.id).not.toBe(early.id);
    expect(ledgers.outcomes().map((o) => o.move_id)).toEqual(['mv1', 'mv2']);
    expect(ledgers.outcomes()[0]).toMatchObject({ stakes: 'matters', needs_them: 'their_call', sure: 'likely' });
  });
  it('keeps counts and ids, never message text', () => {
    const { ledgers, store } = setup();
    ledgers.outcome({ at: T0, move_id: 'mv1', case_kind: 'mail.customer', move_kind: 'place', rung: 3, outcome: 'opened' });
    ledgers.bump(T0, 'came_in');
    ledgers.recordOutput('note', 'Rachel is waiting on the renewal terms.', T0);
    const dump = JSON.stringify((store as unknown as { dump(): unknown }).dump());
    expect(dump).not.toContain('Rachel');
    expect(dump).not.toContain('renewal');
  });
});
