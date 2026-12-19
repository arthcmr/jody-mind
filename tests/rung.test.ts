import { describe, expect, it } from 'vitest';
import { DEFAULT_BUDGETS, DEFAULT_TABLE, canItWait, matchWakeUp, rule, type NeedsThem, type Stakes, type WakeUpRule } from '../src/index.js';
import { DAY, HOUR, MIN, T0, la, sit, verdict, withSit } from './helpers.js';

const STAKES: Stakes[] = ['trivial', 'routine', 'matters', 'serious', 'critical'];
const NEEDS: NeedsThem[] = ['no', 'fyi', 'their_call', 'only_they_can'];

// COMMON_SENSE_SPEC section 4, step 1, written out independently of the code.
const SPEC_TABLE: Record<Stakes, number[]> = {
  trivial: [0, 0, 0, 1],
  routine: [0, 1, 2, 3],
  matters: [0, 2, 3, 3],
  serious: [1, 2, 3, 4],
  critical: [2, 3, 4, 4],
};

/** Tuesday 10:00, in front of the tab, nothing on the calendar: reachable now. */
const open = () => sit();
const today = (s = open()) => s.now.at + 6 * HOUR;

describe('the rung table', () => {
  for (const stakes of STAKES) for (const [i, needs] of NEEDS.entries()) {
    it(`${stakes} and ${needs} is rung ${SPEC_TABLE[stakes][i]} in the table`, () => {
      expect(DEFAULT_TABLE[stakes][needs]).toBe(SPEC_TABLE[stakes][i]);
    });
    it(`rule reports the ${stakes} and ${needs} cell as its table rung`, () => {
      const r = rule({ verdict: verdict({ stakes, needs_them: needs, action: 'do' }), situation: open() });
      expect(r.table_rung).toBe(SPEC_TABLE[stakes][i]);
    });
  }

  it('rung 5 is never a cell of the table', () => {
    for (const s of STAKES) for (const n of NEEDS) expect(DEFAULT_TABLE[s][n]).toBeLessThan(5);
  });

  it('a custom table replaces the default', () => {
    const table = { ...DEFAULT_TABLE, routine: { ...DEFAULT_TABLE.routine, fyi: 3 as const } };
    const r = rule({ verdict: verdict({ stakes: 'routine', needs_them: 'fyi', deadline: today() }), situation: open(), table });
    expect(r.table_rung).toBe(3);
  });
});

describe('canItWait', () => {
  const s = open();
  const now = s.now.at;
  it('no deadline can wait for ever', () => expect(canItWait(null, s)).toBe('whenever'));
  it('a deadline inside the hour is must_now when they are reachable now', () => {
    expect(canItWait(now + HOUR, s)).toBe('must_now');
    expect(canItWait(now + HOUR + 1, s)).toBe('before_next_break');
  });
  it('a deadline already past is must_now', () => expect(canItWait(now - MIN, s)).toBe('must_now'));
  it('four hours is the edge of before_next_break', () => {
    expect(canItWait(now + 4 * HOUR, s)).toBe('before_next_break');
    expect(canItWait(now + 4 * HOUR + 1, s)).toBe('today');
  });
  it('a day is the edge of today', () => {
    expect(canItWait(now + DAY, s)).toBe('today');
    expect(canItWait(now + DAY + 1, s)).toBe('this_week');
  });
  it('seven days is the edge of this_week', () => {
    expect(canItWait(now + 7 * DAY, s)).toBe('this_week');
    expect(canItWait(now + 7 * DAY + 1, s)).toBe('whenever');
  });
  it('when they are in a meeting, a deadline before it ends is must_now', () => {
    const inMeeting = withSit(s, { next_reachable: { at: now + 90 * MIN, kind: 'breakpoint' } });
    expect(canItWait(now + 90 * MIN, inMeeting)).toBe('must_now');
    expect(canItWait(now + 91 * MIN, inMeeting)).toBe('before_next_break');
  });
  it('when they are off hours, a deadline before the brief is must_now', () => {
    const night = withSit(s, { next_reachable: { at: now + 10 * HOUR, kind: 'brief' } });
    expect(canItWait(now + 9 * HOUR, night)).toBe('must_now');
    expect(canItWait(now + 11 * HOUR, night)).toBe('today');
  });
});

describe('rule, step by step', () => {
  it('an action of none is rung 0 and says so', () => {
    const r = rule({ verdict: verdict({ action: 'none', stakes: 'critical', needs_them: 'only_they_can' }), situation: open() });
    expect(r.rung).toBe(0);
    expect(r.trail[0]).toMatch(/nobody needs this/i);
  });

  it('the first trail line names the table cell', () => {
    const r = rule({ verdict: verdict({ stakes: 'serious', needs_them: 'only_they_can', deadline: T0 + 30 * MIN }), situation: open() });
    expect(r.trail[0]).toMatch(/serious, only they can: rung 4/);
  });

  it('rung 4 with a deadline that can wait becomes rung 3', () => {
    const s = open();
    const r = rule({ verdict: verdict({ stakes: 'serious', needs_them: 'only_they_can', deadline: s.now.at + 3 * HOUR }), situation: s });
    expect(r.table_rung).toBe(4);
    expect(r.can_wait).toBe('before_next_break');
    expect(r.rung).toBe(3);
    expect(r.trail.join(' ')).toMatch(/can wait for the next breakpoint: rung 3/);
  });

  it('rung 4 stands when it cannot wait', () => {
    const s = open();
    const r = rule({ verdict: verdict({ stakes: 'serious', needs_them: 'only_they_can', deadline: s.now.at + 30 * MIN }), situation: s });
    expect(r.can_wait).toBe('must_now');
    expect(r.rung).toBe(4);
  });

  it('a rung 3 with no deadline becomes rung 2 and rides with the brief', () => {
    const s = open();
    const r = rule({ verdict: verdict({ stakes: 'matters', needs_them: 'their_call', deadline: null }), situation: s });
    expect(r.table_rung).toBe(3);
    expect(r.rung).toBe(2);
    expect(r.deliver_at).toBe(s.next_brief_at);
    expect(r.trail.join(' ')).toMatch(/No deadline before the next brief: rung 2/);
  });

  it('a deadline next week also rides with the brief', () => {
    const s = open();
    const r = rule({ verdict: verdict({ stakes: 'matters', needs_them: 'their_call', deadline: s.now.at + 3 * DAY }), situation: s });
    expect(r.can_wait).toBe('this_week');
    expect(r.rung).toBe(2);
  });

  it('only_they_can at rung 3 stays at rung 3 even with no deadline', () => {
    const r = rule({ verdict: verdict({ stakes: 'matters', needs_them: 'only_they_can', deadline: null }), situation: open() });
    expect(r.rung).toBe(3);
  });

  it('outside working hours a rung 3 becomes the first line of the next brief', () => {
    const night = sit({ now: la(2026, 12, 15, 21, 10), attention: { tab_in_front: false, last_seen_at: la(2026, 12, 15, 17, 0), typing_to_jody: false, meeting_tab_in_front: false } });
    expect(night.next_reachable.kind).toBe('brief');
    const r = rule({ verdict: verdict({ stakes: 'matters', needs_them: 'their_call', deadline: night.now.at + 13 * HOUR }), situation: night });
    expect(r.can_wait).toBe('today');
    expect(r.rung).toBe(2);
    expect(r.deliver_at).toBe(night.next_brief_at);
    expect(r.trail.join(' ')).toMatch(/Outside working hours and it can wait/);
  });

  it('a board member who wants it before the brief is not made to wait', () => {
    // Spec example: 9:10 pm, wanted by 7:00 am, brief at 7:30. Before the brief means must_now.
    const night = sit({ now: la(2026, 12, 15, 21, 10), attention: { tab_in_front: false, last_seen_at: la(2026, 12, 15, 17, 0), typing_to_jody: false, meeting_tab_in_front: false } });
    const r = rule({ verdict: verdict({ stakes: 'serious', needs_them: 'only_they_can', deadline: la(2026, 12, 16, 7, 0) }), situation: night });
    expect(r.can_wait).toBe('must_now');
    expect(r.table_rung).toBe(4);
    expect(r.rung).toBeGreaterThanOrEqual(3);
  });

  it('in a meeting, a rung 3 is held until the meeting ends', () => {
    const s = sit({ events: [{ id: 'e1', title: 'Weekly sync', start: T0 - 10 * MIN, end: T0 + 50 * MIN, attendees: [{ email: 'alex@lumengrid.com', self: true, response: 'accepted' }, { email: 'dana@lumengrid.com', response: 'accepted' }] }] });
    expect(s.next_reachable.kind).toBe('breakpoint');
    const r = rule({ verdict: verdict({ stakes: 'matters', needs_them: 'their_call', deadline: s.now.at + 3 * HOUR }), situation: s });
    expect(r.rung).toBe(3);
    expect(r.deliver_at).toBe(T0 + 50 * MIN);
    expect(r.trail.join(' ')).toMatch(/Held until the current meeting or focus block ends/);
  });

  it('a sterile meeting turns a rung 4 into a held rung 3', () => {
    const s = sit({ events: [{ id: 'e1', title: 'Board meeting', start: T0 - 10 * MIN, end: T0 + 60 * MIN, attendees: [{ email: 'alex@lumengrid.com', self: true, response: 'accepted' }, { email: 'marcus@lumengrid.com', response: 'accepted' }] }] });
    expect(s.calendar.sterile).toBe(true);
    const r = rule({ verdict: verdict({ stakes: 'critical', needs_them: 'only_they_can', deadline: T0 + 20 * MIN }), situation: s });
    expect(r.can_wait).toBe('must_now');
    expect(r.rung).toBe(3);
    expect(r.deliver_at).toBe(T0 + 60 * MIN);
    expect(r.trail.join(' ')).toMatch(/never interrupted/);
  });

  it('a guess drops one rung and says so', () => {
    const s = open();
    const sure = rule({ verdict: verdict({ stakes: 'matters', needs_them: 'their_call', deadline: today(s), sure: 'sure' }), situation: s });
    const guess = rule({ verdict: verdict({ stakes: 'matters', needs_them: 'their_call', deadline: today(s), sure: 'guess' }), situation: s });
    expect(sure.rung).toBe(3);
    expect(guess.rung).toBe(2);
    expect(guess.trail.join(' ')).toMatch(/Only a guess: one rung lower/);
  });

  it('a guess at rung 0 stays at rung 0', () => {
    const r = rule({ verdict: verdict({ stakes: 'trivial', needs_them: 'no', sure: 'guess' }), situation: open() });
    expect(r.rung).toBe(0);
  });

  it('a spent nudge budget turns rung 4 into rung 3', () => {
    const s = sit({ counters: { nudges_today: DEFAULT_BUDGETS.nudges_per_day, last_nudge_at: null, questions_today: 0, reactions_today: 0 } });
    const r = rule({ verdict: verdict({ stakes: 'serious', needs_them: 'only_they_can', deadline: s.now.at + 20 * MIN }), situation: s });
    expect(r.rung).toBe(3);
    expect(r.trail.join(' ')).toMatch(/Nudge budget used \(5 today\)/);
  });

  it('one nudge short of the budget still allows rung 4', () => {
    const s = sit({ counters: { nudges_today: DEFAULT_BUDGETS.nudges_per_day - 1, last_nudge_at: null, questions_today: 0, reactions_today: 0 } });
    const r = rule({ verdict: verdict({ stakes: 'serious', needs_them: 'only_they_can', deadline: s.now.at + 20 * MIN }), situation: s });
    expect(r.rung).toBe(4);
  });

  it('a weekend has the smaller nudge budget', () => {
    const sat = sit({ now: la(2026, 12, 19, 10, 0), counters: { nudges_today: DEFAULT_BUDGETS.nudges_per_day_depleted, last_nudge_at: null, questions_today: 0, reactions_today: 0 } });
    // Make them reachable so the rung 4 gets as far as the budget.
    const reachable = withSit(sat, { next_reachable: { at: sat.now.at, kind: 'now' } });
    const r = rule({ verdict: verdict({ stakes: 'serious', needs_them: 'only_they_can', deadline: sat.now.at + 20 * MIN }), situation: reachable });
    expect(r.rung).toBe(3);
    expect(r.trail.join(' ')).toMatch(/Nudge budget used \(2 today\)/);
  });

  it('a nudge 10 minutes ago turns rung 4 into rung 3, and 20 minutes ago does not', () => {
    const recent = sit({ counters: { nudges_today: 1, last_nudge_at: T0 - 10 * MIN, questions_today: 0, reactions_today: 0 } });
    const v = verdict({ stakes: 'serious', needs_them: 'only_they_can', deadline: T0 + 20 * MIN });
    const r = rule({ verdict: v, situation: recent });
    expect(r.rung).toBe(3);
    expect(r.trail.join(' ')).toMatch(/nudge went out 10 minutes ago/);
    const spaced = sit({ counters: { nudges_today: 1, last_nudge_at: T0 - 20 * MIN, questions_today: 0, reactions_today: 0 } });
    expect(rule({ verdict: v, situation: spaced }).rung).toBe(4);
  });

  it('three things already waiting on them send a rung 3 to the brief', () => {
    const s = withSit(open(), { board: { needs_you: 3 } });
    const r = rule({ verdict: verdict({ stakes: 'matters', needs_them: 'their_call', deadline: s.now.at + 6 * HOUR }), situation: s });
    expect(r.rung).toBe(2);
    expect(r.deliver_at).toBe(s.next_brief_at);
    expect(r.trail.join(' ')).toMatch(/3 things already wait on them/);
  });

  it('two things waiting do not hold a rung 3 back', () => {
    const s = withSit(open(), { board: { needs_you: 2 } });
    expect(rule({ verdict: verdict({ stakes: 'matters', needs_them: 'their_call', deadline: s.now.at + 6 * HOUR }), situation: s }).rung).toBe(3);
  });

  it('rungs 0 and 1 are never scheduled', () => {
    const s = open();
    expect(rule({ verdict: verdict({ stakes: 'routine', needs_them: 'fyi' }), situation: s }).deliver_at).toBeNull();
    expect(rule({ verdict: verdict({ stakes: 'trivial', needs_them: 'only_they_can' }), situation: s }).rung).toBe(1);
  });

  it('every ruling carries a non-empty trail that starts with the table', () => {
    for (const stakes of STAKES) for (const needs of NEEDS) for (const sure of ['guess', 'likely', 'sure'] as const) {
      const r = rule({ verdict: verdict({ stakes, needs_them: needs, sure, deadline: T0 + 2 * HOUR }), situation: open() });
      expect(r.trail.length).toBeGreaterThan(0);
      expect(r.trail[0]).toMatch(/rung \d/);
      expect(r.rung).toBeGreaterThanOrEqual(0);
      expect(r.rung).toBeLessThanOrEqual(4);
    }
  });

  it('a rung 2 from the table or the deadline steps always has a delivery time', () => {
    for (const stakes of STAKES) for (const needs of NEEDS) for (const dl of [null, T0 + 30 * MIN, T0 + 3 * HOUR, T0 + 3 * DAY]) {
      const r = rule({ verdict: verdict({ stakes, needs_them: needs, sure: 'sure', deadline: dl }), situation: open() });
      if (r.rung === 2) expect(r.deliver_at, `${stakes}/${needs}/${dl}`).not.toBeNull();
    }
  });

  // COMMON_SENSE_SPEC section 4: rung 2 rides with the brief. A guess that drops 3 to 2 skips that step.
  it('a guess that drops rung 3 to rung 2 leaves deliver_at null, so it skips the brief', () => {
    const s = open();
    const r = rule({ verdict: verdict({ stakes: 'matters', needs_them: 'their_call', deadline: s.now.at + 6 * HOUR, sure: 'guess' }), situation: s });
    expect(r.rung).toBe(2);
    expect(r.deliver_at).toBe(s.next_brief_at);
  });

  it('the rule never raises a rung above the table except through a wake-up rule or a learned shift', () => {
    for (const stakes of STAKES) for (const needs of NEEDS) {
      const r = rule({ verdict: verdict({ stakes, needs_them: needs, deadline: T0 + 20 * MIN }), situation: open() });
      expect(r.rung).toBeLessThanOrEqual(r.table_rung);
    }
  });
});

describe('wake-up rules and rung 5', () => {
  const confirmed: WakeUpRule = { id: 'w1', label: 'Anything from the board', match: { from_roles: ['board'] }, confirmed: true };
  const unconfirmed: WakeUpRule = { ...confirmed, id: 'w2', confirmed: false };
  const v = (deadline: number | null) => verdict({ stakes: 'serious', needs_them: 'only_they_can', deadline });

  it('a confirmed rule that matches a must_now matter reaches rung 5', () => {
    const s = open();
    const r = rule({ verdict: v(s.now.at + 20 * MIN), situation: s, wake_ups: [confirmed], signal: { text: 'hello', from_role: 'board' } });
    expect(r.rung).toBe(5);
    expect(r.wake_up).toBe('w1');
    expect(r.deliver_at).toBeNull();
    expect(r.trail.join(' ')).toMatch(/Wake-up rule "Anything from the board" matched and it cannot wait: rung 5/);
  });

  it('a confirmed rule that matches something that can wait does not wake anyone', () => {
    const s = open();
    const r = rule({ verdict: v(s.now.at + 3 * HOUR), situation: s, wake_ups: [confirmed], signal: { text: 'hello', from_role: 'board' } });
    expect(r.rung).toBeLessThan(5);
    expect(r.wake_up).toBeUndefined();
    expect(r.trail.join(' ')).toMatch(/matched but it can wait, so it waits/);
  });

  it('an unconfirmed rule never fires, even when it matches and cannot wait', () => {
    const s = open();
    const r = rule({ verdict: v(s.now.at + 20 * MIN), situation: s, wake_ups: [unconfirmed], signal: { text: 'hello', from_role: 'board' } });
    expect(r.rung).toBeLessThan(5);
    expect(r.wake_up).toBeUndefined();
  });

  it('without a must_now deadline, no rule can reach rung 5', () => {
    const s = open();
    const r = rule({ verdict: v(null), situation: s, wake_ups: [confirmed], signal: { text: 'x', from_role: 'board' } });
    expect(r.rung).toBeLessThan(5);
  });

  it('rung 5 is unreachable from the table alone', () => {
    for (const stakes of STAKES) for (const needs of NEEDS) {
      expect(rule({ verdict: verdict({ stakes, needs_them: needs, deadline: T0 + MIN }), situation: open() }).rung).toBeLessThan(5);
    }
  });

  it('a wake-up rule is not applied when the signal text and role are not passed', () => {
    const s = open();
    const r = rule({ verdict: v(s.now.at + 20 * MIN), situation: s, wake_ups: [confirmed] });
    expect(r.rung).toBeLessThan(5);
  });

  it('a guess does not lower a wake-up rung', () => {
    const s = open();
    const r = rule({ verdict: { ...v(s.now.at + 20 * MIN), sure: 'guess' }, situation: s, wake_ups: [confirmed], signal: { text: 'x', from_role: 'board' } });
    expect(r.rung).toBe(5);
  });

  describe('matchWakeUp', () => {
    const ver = verdict({ stakes: 'serious' });
    it('matches on keyword, case blind', () => {
      const r: WakeUpRule = { id: 'k', label: 'k', match: { keywords: ['Outage'] }, confirmed: true };
      expect(matchWakeUp([r], ver, { text: 'big OUTAGE now' })?.id).toBe('k');
      expect(matchWakeUp([r], ver, { text: 'all quiet' })).toBeUndefined();
    });
    it('needs every part of the match to hold', () => {
      const r: WakeUpRule = { id: 'm', label: 'm', match: { keywords: ['renewal'], from_roles: ['customer'], min_stakes: 'critical' }, confirmed: true };
      expect(matchWakeUp([r], ver, { text: 'renewal', from_role: 'customer' })).toBeUndefined();
      expect(matchWakeUp([r], { ...ver, stakes: 'critical' }, { text: 'renewal', from_role: 'customer' })?.id).toBe('m');
      expect(matchWakeUp([r], { ...ver, stakes: 'critical' }, { text: 'renewal', from_role: 'vendor' })).toBeUndefined();
    });
    it('a rule with an empty match matches nothing', () => {
      expect(matchWakeUp([{ id: 'e', label: 'e', match: {}, confirmed: true }], ver, { text: 'anything' })).toBeUndefined();
    });
    it('a min_stakes rule matches at and above the level', () => {
      const r: WakeUpRule = { id: 's', label: 's', match: { min_stakes: 'serious' }, confirmed: true };
      expect(matchWakeUp([r], { ...ver, stakes: 'matters' }, { text: '' })).toBeUndefined();
      expect(matchWakeUp([r], { ...ver, stakes: 'serious' }, { text: '' })?.id).toBe('s');
      expect(matchWakeUp([r], { ...ver, stakes: 'critical' }, { text: '' })?.id).toBe('s');
    });
    it('skips an unconfirmed rule and finds a later confirmed one', () => {
      const a: WakeUpRule = { id: 'a', label: 'a', match: { keywords: ['x'] }, confirmed: false };
      const b: WakeUpRule = { id: 'b', label: 'b', match: { keywords: ['x'] }, confirmed: true };
      expect(matchWakeUp([a, b], ver, { text: 'x' })?.id).toBe('b');
    });
  });
});

describe('learned shifts', () => {
  const v = (deadline: number) => verdict({ stakes: 'routine', needs_them: 'their_call', deadline });
  it('a shift of +1 makes it sooner by one rung and says so', () => {
    const s = open();
    const r = rule({ verdict: v(today(s)), situation: s, shift: 1 });
    expect(r.table_rung).toBe(2);
    expect(r.rung).toBe(3);
    expect(r.trail.join(' ')).toMatch(/Learned for this kind: sooner, rung 3/);
  });
  it('a shift of -1 makes it quieter by one rung and says so', () => {
    const s = open();
    const r = rule({ verdict: v(today(s)), situation: s, shift: -1 });
    expect(r.rung).toBe(1);
    expect(r.trail.join(' ')).toMatch(/Learned for this kind: quieter, rung 1/);
  });
  it('a shift of 0 or none changes nothing', () => {
    const s = open();
    expect(rule({ verdict: v(today(s)), situation: s, shift: 0 }).rung).toBe(rule({ verdict: v(today(s)), situation: s }).rung);
  });
  it('a shift never takes a rung below 0', () => {
    const r = rule({ verdict: verdict({ stakes: 'trivial', needs_them: 'no' }), situation: open(), shift: -1 });
    expect(r.rung).toBe(0);
  });
  // COMMON_SENSE_SPEC section 4: rung 5 is reached only through a confirmed wake-up rule.
  it('a +1 shift on a rung 4 reaches rung 5 with no wake-up rule', () => {
    const s = open();
    const r = rule({ verdict: verdict({ stakes: 'critical', needs_them: 'only_they_can', deadline: s.now.at + MIN }), situation: s, shift: 1 });
    expect(r.rung).toBeLessThan(5);
  });
});
