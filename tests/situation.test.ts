import { describe, expect, it } from 'vitest';
import { attending, boardReading, describeSituation, isExternal, isMeeting } from '../src/index.js';
import { HOUR, MIN, SELF, T0, attention, board, event, item, jodyItem, la, reminder, sit } from './helpers.js';

/** A meeting from `a` to `b` minutes after T0 (Tuesday 10:00). */
const meet = (id: string, a: number, b: number, over: Partial<ReturnType<typeof event>> = {}) => event(id, T0 + a * MIN, T0 + b * MIN, over);
const away = (mins: number) => attention({ last_seen_at: T0 - mins * MIN });

describe('day_kind', () => {
  it('a Tuesday is a workday', () => expect(sit().now.day_kind).toBe('workday'));
  it('a Saturday is a weekend', () => expect(sit({ now: la(2026, 12, 19, 10) }).now.day_kind).toBe('weekend'));
  it('a Sunday is a weekend', () => expect(sit({ now: la(2026, 12, 20, 10) }).now.day_kind).toBe('weekend'));
  it('a listed holiday is a holiday, even on a weekday', () => {
    expect(sit({ now: la(2026, 12, 25, 10), holidays: ['2026-12-25'] }).now.day_kind).toBe('holiday');
    expect(sit({ now: la(2026, 12, 25, 10) }).now.day_kind).toBe('workday');
  });
  it('an out-of-office event that covers now makes the day out_of_office', () => {
    const s = sit({ events: [event('o1', T0 - 8 * HOUR, T0 + 30 * HOUR, { kind: 'out_of_office' })] });
    expect(s.now.day_kind).toBe('out_of_office');
    expect(s.now.working).toBe(false);
  });
  it('an out-of-office event that already ended does not count', () => {
    expect(sit({ events: [event('o1', T0 - 30 * HOUR, T0 - HOUR, { kind: 'out_of_office' })] }).now.day_kind).toBe('workday');
  });
  it('an out-of-office event the person declined does not count', () => {
    const declined = event('o1', T0 - 8 * HOUR, T0 + 30 * HOUR, { kind: 'out_of_office', attendees: [{ email: SELF, self: true, response: 'declined' }] });
    expect(sit({ events: [declined] }).now.day_kind).toBe('workday');
  });
  it('the weekday is read in the principal timezone, not UTC', () => {
    // Friday 6 pm in Los Angeles is already Saturday in UTC.
    const s = sit({ now: la(2026, 12, 18, 18, 30) });
    expect(s.now.weekday).toBe('Friday');
    expect(s.now.day_kind).toBe('workday');
  });
});

describe('part and working', () => {
  const at = (h: number, m = 0) => sit({ now: la(2026, 12, 15, h, m) });
  it.each([
    [3, 'night'], [5, 'before_work'], [7, 'before_work'], [8, 'morning'], [11, 'morning'], [12, 'midday'], [13, 'midday'],
    [14, 'afternoon'], [17, 'afternoon'], [18, 'evening'], [21, 'evening'], [22, 'night'], [23, 'night'],
  ] as const)('at %i:00 it is %s', (h, part) => expect(at(h).now.part).toBe(part));
  it('11:30 is where morning ends', () => {
    expect(at(11, 29).now.part).toBe('morning');
    expect(at(11, 30).now.part).toBe('midday');
  });
  it('working is true from 08:00 up to 18:00 on a workday', () => {
    expect(at(7, 59).now.working).toBe(false);
    expect(at(8, 0).now.working).toBe(true);
    expect(at(17, 59).now.working).toBe(true);
    expect(at(18, 0).now.working).toBe(false);
  });
  it('a weekend morning is not working time', () => expect(sit({ now: la(2026, 12, 19, 10) }).now.working).toBe(false));
  it('custom working hours move the edges', () => {
    const s = sit({ now: la(2026, 12, 15, 19, 0), principal: { name: 'Alex Rivera', role: 'COO', email: SELF, working_hours: ['10:00', '20:00'] } });
    expect(s.now.working).toBe(true);
    expect(s.now.working_hours).toEqual(['10:00', '20:00']);
  });
  it('local is the wall clock in the timezone', () => expect(sit().now.local).toBe('2026-12-15 10:00'));
});

describe('calendar', () => {
  it('a meeting that covers now is in_meeting', () => {
    const s = sit({ events: [meet('m1', -10, 20, { title: 'Pipeline review' })] });
    expect(s.calendar.in_meeting).toMatchObject({ id: 'm1', title: 'Pipeline review' });
  });
  it('the start is inclusive and the end is exclusive', () => {
    expect(sit({ events: [meet('m1', 0, 30)] }).calendar.in_meeting?.id).toBe('m1');
    expect(sit({ events: [meet('m1', -30, 0)] }).calendar.in_meeting).toBeNull();
  });
  it('a declined event is never a meeting', () => {
    const declined = meet('m1', -10, 20, { attendees: [{ email: SELF, self: true, response: 'declined' }, { email: 'dana@lumengrid.com', response: 'accepted' }] });
    const s = sit({ events: [declined] });
    expect(s.calendar.in_meeting).toBeNull();
    expect(s.next_reachable.kind).toBe('now');
  });
  it('a tentative event is still a meeting', () => {
    const tentative = meet('m1', -10, 20, { attendees: [{ email: SELF, self: true, response: 'tentative' }, { email: 'dana@lumengrid.com', response: 'accepted' }] });
    expect(sit({ events: [tentative] }).calendar.in_meeting?.id).toBe('m1');
  });
  it('an event with only the principal is a reminder, not a meeting', () => {
    const s = sit({ events: [reminder('r1', T0 - 10 * MIN, T0 + 20 * MIN)] });
    expect(s.calendar.in_meeting).toBeNull();
    expect(isMeeting(reminder('r1', T0, T0 + MIN))).toBe(false);
    expect(s.next_reachable.kind).toBe('now');
  });
  it('an all-day event is a marker, not a meeting', () => {
    const s = sit({ events: [meet('a1', -600, 600, { all_day: true })] });
    expect(s.calendar.in_meeting).toBeNull();
  });
  it('a cancelled event and a personal entry are ignored', () => {
    expect(sit({ events: [meet('c1', -10, 20, { cancelled: true })] }).calendar.in_meeting).toBeNull();
    expect(sit({ events: [meet('p1', -10, 20, { personal: true })] }).calendar.in_meeting).toBeNull();
    expect(attending(meet('c1', 0, 1, { cancelled: true }))).toBe(false);
  });
  it('next is the first meeting that has not started, with the minutes to it', () => {
    const s = sit({ events: [meet('m2', 90, 120, { title: 'Later' }), meet('m1', 45, 60, { title: 'Sooner' })] });
    expect(s.calendar.next).toMatchObject({ id: 'm1', title: 'Sooner' });
    expect(s.calendar.minutes_to_next).toBe(45);
  });
  it('with nothing ahead, next and minutes_to_next are null', () => {
    const s = sit();
    expect(s.calendar.next).toBeNull();
    expect(s.calendar.minutes_to_next).toBeNull();
  });
  it('just_ended is a meeting that ended within 10 minutes', () => {
    expect(sit({ events: [meet('m1', -40, -10)] }).calendar.just_ended?.id).toBe('m1');
    expect(sit({ events: [meet('m1', -40, -11)] }).calendar.just_ended).toBeNull();
  });
  it('focus_block is true inside a focus event and the person is not "in a meeting"', () => {
    const s = sit({ events: [event('f1', T0 - 10 * MIN, T0 + 50 * MIN, { kind: 'focus', attendees: [{ email: SELF, self: true, response: 'accepted' }] })] });
    expect(s.calendar.focus_block).toBe(true);
    expect(s.calendar.in_meeting).toBeNull();
  });
  it('a focus event that has not started is not a focus block', () => {
    expect(sit({ events: [event('f1', T0 + 10 * MIN, T0 + 50 * MIN, { kind: 'focus' })] }).calendar.focus_block).toBe(false);
  });
  it('sterile is true for a board meeting in progress and false for an ordinary one', () => {
    expect(sit({ events: [meet('m1', -10, 50, { title: 'Board meeting' })] }).calendar.sterile).toBe(true);
    expect(sit({ events: [meet('m1', -10, 50, { title: 'Investor pitch to Northfield' })] }).calendar.sterile).toBe(true);
    expect(sit({ events: [meet('m1', -10, 50, { title: 'Team lunch' })] }).calendar.sterile).toBe(false);
  });
  it('sterile is false for a board meeting that has not started', () => {
    expect(sit({ events: [meet('m1', 30, 90, { title: 'Board meeting' })] }).calendar.sterile).toBe(false);
  });
  it('back_to_back means the next meeting starts within 5 minutes of the current one ending', () => {
    expect(sit({ events: [meet('m1', -10, 20), meet('m2', 25, 50)] }).calendar.back_to_back).toBe(true);
    expect(sit({ events: [meet('m1', -10, 20), meet('m2', 26, 50)] }).calendar.back_to_back).toBe(false);
    expect(sit({ events: [meet('m2', 5, 50)] }).calendar.back_to_back).toBe(false);
  });
  it('week_kind reads the titles around now', () => {
    expect(sit().calendar.week_kind).toBe('normal');
    expect(sit({ events: [meet('b1', 24 * 60, 25 * 60, { title: 'Board meeting prep' })] }).calendar.week_kind).toBe('board_week');
    expect(sit({ events: [meet('o1', 24 * 60, 25 * 60, { title: 'Team offsite' })] }).calendar.week_kind).toBe('offsite');
    expect(sit({ events: [meet('l1', 24 * 60, 25 * 60, { title: 'Launch day' })] }).calendar.week_kind).toBe('launch');
  });
  it('an event is external when someone outside the principal domain is in it', () => {
    const ext = meet('x1', 10, 20, { attendees: [{ email: SELF, self: true, response: 'accepted' }, { email: 'rachel@redwood.com', response: 'accepted' }] });
    expect(isExternal(ext, SELF)).toBe(true);
    expect(isExternal(meet('i1', 10, 20), SELF)).toBe(false);
    expect(sit({ events: [ext] }).calendar.next?.external).toBe(true);
  });
});

describe('attention', () => {
  it('minutes_since_last_seen is counted from the last time they were at the board', () => {
    expect(sit({ attention: away(25) }).attention.minutes_since_last_seen).toBe(25);
  });
  it('a meeting that just ended is a breakpoint', () => {
    expect(sit({ events: [meet('m1', -40, -5)] }).attention.breakpoint).toBe(true);
  });
  it('coming back to the tab after 15 minutes away is a breakpoint', () => {
    const s = sit({ attention: attention({ tab_in_front: true, last_seen_at: T0 - 20 * MIN }) });
    expect(s.attention.breakpoint).toBe(true);
  });
  it('a tab that was in front 10 minutes ago is not a breakpoint', () => {
    expect(sit({ attention: away(10) }).attention.breakpoint).toBe(false);
  });
  it('a tab that just came to the front after a long absence is a breakpoint', () => {
    const s = sit({ attention: attention({ tab_in_front: true, last_seen_at: T0 - 60 * MIN, front_since: T0 - MIN }) });
    expect(s.attention.breakpoint).toBe(true);
  });
  it('no breakpoint while in a meeting, even after a long absence', () => {
    const s = sit({ events: [meet('m1', -10, 20)], attention: away(40) });
    expect(s.attention.breakpoint).toBe(false);
  });
  it('no breakpoint during a focus block', () => {
    const s = sit({ events: [event('f1', T0 - 10 * MIN, T0 + 50 * MIN, { kind: 'focus' })], attention: away(40) });
    expect(s.attention.breakpoint).toBe(false);
  });
  it('looking_at lists the items in view only while the tab is in front', () => {
    const b = board([item('a', { x: 100, y: 100 }), item('far', { x: 5000, y: 5000 })]);
    expect(sit({ board: b }).attention.looking_at).toEqual(['a']);
    expect(sit({ board: b, attention: attention({ tab_in_front: false }) }).attention.looking_at).toEqual([]);
  });
});

describe('next_reachable', () => {
  it('is "now" when they are working, not in a meeting, and not in a focus block', () => {
    expect(sit().next_reachable).toEqual({ at: T0, kind: 'now' });
  });
  it('is "now" in a meeting only if they have declined it', () => {
    const declined = meet('m1', -10, 20, { attendees: [{ email: SELF, self: true, response: 'declined' }, { email: 'dana@lumengrid.com', response: 'accepted' }] });
    expect(sit({ events: [declined] }).next_reachable.kind).toBe('now');
  });
  it('is a breakpoint at the end of the meeting they are in', () => {
    expect(sit({ events: [meet('m1', -10, 35)] }).next_reachable).toEqual({ at: T0 + 35 * MIN, kind: 'breakpoint' });
  });
  it('is a breakpoint at the end of the focus block', () => {
    const f = event('f1', T0 - 10 * MIN, T0 + 70 * MIN, { kind: 'focus' });
    expect(sit({ events: [f] }).next_reachable).toEqual({ at: T0 + 70 * MIN, kind: 'breakpoint' });
  });
  it('is a breakpoint when a meeting tab is in front, one minute out', () => {
    const s = sit({ attention: attention({ meeting_tab_in_front: true }) });
    expect(s.next_reachable.kind).toBe('breakpoint');
    expect(s.next_reachable.at).toBeGreaterThan(T0);
  });
  it('is the next brief when they are off hours', () => {
    const s = sit({ now: la(2026, 12, 15, 21, 0) });
    expect(s.next_reachable).toEqual({ at: la(2026, 12, 16, 7, 30), kind: 'brief' });
  });
  it('is the next brief on a weekend, even with the tab in front', () => {
    const s = sit({ now: la(2026, 12, 19, 10, 0) });
    expect(s.next_reachable.kind).toBe('brief');
    expect(s.next_reachable.at).toBe(la(2026, 12, 21, 7, 30));
  });
});

describe('next_brief_at', () => {
  it('is today when it is before the brief hour', () => {
    expect(sit({ now: la(2026, 12, 15, 6, 0) }).next_brief_at).toBe(la(2026, 12, 15, 7, 30));
  });
  it('is tomorrow once the brief hour has passed', () => {
    expect(sit({ now: la(2026, 12, 15, 10, 0) }).next_brief_at).toBe(la(2026, 12, 16, 7, 30));
  });
  it('skips the weekend on a Friday evening', () => {
    expect(sit({ now: la(2026, 12, 18, 19, 0) }).next_brief_at).toBe(la(2026, 12, 21, 7, 30));
  });
  it('skips a weekend day on a Saturday morning', () => {
    expect(sit({ now: la(2026, 12, 19, 6, 0) }).next_brief_at).toBe(la(2026, 12, 21, 7, 30));
  });
  it('skips a holiday as well as the weekend', () => {
    // Thursday evening before a Friday holiday: the next brief is Monday.
    const s = sit({ now: la(2026, 12, 24, 19, 0), holidays: ['2026-12-25'] });
    expect(s.next_brief_at).toBe(la(2026, 12, 28, 7, 30));
  });
  it('skips a midweek holiday', () => {
    const s = sit({ now: la(2026, 12, 15, 19, 0), holidays: ['2026-12-16'] });
    expect(s.next_brief_at).toBe(la(2026, 12, 17, 7, 30));
  });
  it('follows the brief time the person chose', () => {
    const s = sit({ principal: { name: 'Alex Rivera', role: 'COO', email: SELF, brief_at: '06:45' } });
    expect(s.next_brief_at).toBe(la(2026, 12, 16, 6, 45));
  });
});

describe('board, budgets and the rest', () => {
  it('counts Jody items in view and what waits on them', () => {
    const b = board([
      jodyItem('j1', { data: { text: 'one' } }),
      jodyItem('j2', { type: 'section', data: { stage: 'needs', title: 'Draft' } }),
      jodyItem('j3', { type: 'sticker', data: { kind: 'question', question: { text: 'Hold it?', options: ['Yes', 'No'], answered: null } } }),
      jodyItem('j4', { type: 'sticker', data: { kind: 'question', question: { text: 'Done?', options: ['Yes', 'No'], answered: 0 } } }),
      jodyItem('j5', { type: 'section', data: { stage: 'review', faded: true } }),
      item('u1'),
    ]);
    const s = sit({ board: b });
    expect(s.board.jody_items_in_view).toBe(5);
    expect(s.board.open_questions).toBe(1);
    // One needs-stage section plus one open question. A faded item is not counted.
    expect(s.board.needs_you).toBe(2);
  });
  it('boardReading ignores hidden items and reports ids in view', () => {
    const r = boardReading(board([item('a'), item('h', { hidden: true }), item('far', { x: 9000, y: 9000 })]));
    expect(r.in_view).toEqual(['a']);
  });
  it('minutes_since_nudge is null with no nudge and counted when there was one', () => {
    expect(sit().budgets.minutes_since_nudge).toBeNull();
    const s = sit({ counters: { nudges_today: 1, last_nudge_at: T0 - 35 * MIN, questions_today: 2, reactions_today: 1 } });
    expect(s.budgets).toEqual({ nudges_today: 1, minutes_since_nudge: 35, questions_today: 2, reactions_today: 1 });
  });
  it('keeps only the last five outputs', () => {
    const outs = Array.from({ length: 8 }, (_, i) => ({ kind: 'note', at: T0 + i, skeleton: `note:1:${i}` }));
    expect(sit({ last_outputs: outs }).board.last_outputs.map((o) => o.skeleton)).toEqual(outs.slice(3).map((o) => o.skeleton));
  });
  it('gives a default style when the principal has none', () => {
    expect(sit().principal.style).toEqual({ preferred_length: 0.3, list_tolerance: 0.3, explanation_appetite: 0.5 });
  });
  it('is a pure function of its input', () => {
    expect(sit()).toEqual(sit());
  });
  it('describeSituation is stable, short and names what is not connected', () => {
    const text = describeSituation(sit({ access: { connected: ['google'], missing: ['slack'] }, events: [meet('m1', -10, 20, { title: 'Board meeting' })] }));
    expect(text).toMatch(/Now: Tuesday 2026-12-15 10:00/);
    expect(text).toMatch(/In a meeting: Board meeting \(do not interrupt\)/);
    expect(text).toMatch(/Not connected: slack/);
    expect(text.split('\n').length).toBeLessThanOrEqual(8);
  });
});
