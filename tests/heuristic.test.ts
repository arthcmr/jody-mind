import { describe, expect, it } from 'vitest';
import { deadlineIn, heuristicVerdict, rule, type Insight, type Person, type Signal } from '../src/index.js';
import { FRIDAY, HOUR, PEOPLE, SELF, T0, calSignal, event, la, mailSignal, sit } from './helpers.js';

const by = (name: string) => PEOPLE.find((p) => p.name === name)!;
const rachel = by('Rachel Kim');   // customer
const dana = by('Dana Ortiz');     // report
const marcus = by('Marcus Webb');  // board
const vera = by('Vera Holt');      // vendor
const stranger: Person = { id: 'x', name: 'Pat Doe', role: 'unknown', email: 'pat@unknown.io' };
const investor: Person = { id: 'inv', name: 'Ines Park', role: 'investor', email: 'ines@northfield.vc' };
const peer: Person = { id: 'pr', name: 'Sam Lowe', role: 'peer', email: 'sam@lumengrid.com' };

const verdictFor = (sender: Person | undefined, over: Parameters<typeof mailSignal>[0] = {}, s = sit()) =>
  heuristicVerdict(mailSignal({ ...(sender?.email ? { from: { email: sender.email } } : {}), ...over }), s, SELF, sender);

const ask = { subject: 'Question', snippet: 'Can you confirm the terms?' };
const info = { subject: 'Heads up', snippet: 'The deck is final.' };

describe('mail: the sender and their role set the stakes', () => {
  it('a customer who asks something needs them in person, at matters', () => {
    expect(verdictFor(rachel, ask)).toMatchObject({ stakes: 'matters', needs_them: 'only_they_can', action: 'stage', intent: { kind: 'prepare', anchor: 'new' } });
  });
  it('a board member who asks is serious', () => expect(verdictFor(marcus, ask)).toMatchObject({ stakes: 'serious', needs_them: 'only_they_can' }));
  it('an investor who asks is matters and only they can answer', () => expect(verdictFor(investor, ask)).toMatchObject({ stakes: 'matters', needs_them: 'only_they_can' }));
  it('a report who asks is routine and their call', () => expect(verdictFor(dana, ask)).toMatchObject({ stakes: 'routine', needs_them: 'their_call' }));
  it('a peer who asks is routine and their call', () => expect(verdictFor(peer, ask)).toMatchObject({ stakes: 'routine', needs_them: 'their_call' }));
  it('a vendor is trivial, even when asking', () => expect(verdictFor(vera, ask)).toMatchObject({ stakes: 'trivial', needs_them: 'their_call' }));
  it('a stranger is trivial', () => expect(verdictFor(stranger, ask).stakes).toBe('trivial'));
  it('an unknown sender (not in the org map) is trivial', () => expect(verdictFor(undefined, ask).stakes).toBe('trivial'));
  it('a note with no request is for information', () => {
    expect(verdictFor(rachel, info)).toMatchObject({ stakes: 'matters', needs_them: 'fyi', action: 'tell', intent: { kind: 'place' } });
  });
  it('recognises a request without a question mark', () => {
    for (const snippet of ['Please confirm the numbers.', 'I need your sign-off.', 'Waiting on you for this.', 'Let me know.', 'Your decision please.', 'Could you review it.'])
      expect(verdictFor(rachel, { snippet, subject: 'x' }).needs_them, snippet).toBe('only_they_can');
  });
  it('a stranger who writes with nothing to do is dropped: action none', () => {
    expect(verdictFor(stranger, info).action).toBe('none');
  });
  it('the judge says who wrote and why', () => {
    const v = verdictFor(rachel, ask);
    expect(v.situation).toBe('A customer wrote.');
    expect(v.reason).toMatch(/Asked directly/);
    expect(verdictFor(stranger, info).situation).toBe('Someone wrote.');
  });
  it('is always a likely reading, never a sure one', () => expect(verdictFor(rachel, ask).sure).toBe('likely'));
});

describe('mail: CC is for information', () => {
  const cc = { to: ['dana@lumengrid.com'], cc: [SELF] };
  it('a customer on CC with a question to someone else needs nothing from them', () => {
    expect(verdictFor(rachel, { ...ask, ...cc })).toMatchObject({ needs_them: 'fyi', action: 'tell' });
  });
  it('even a board member on CC is fyi', () => expect(verdictFor(marcus, { ...ask, ...cc }).needs_them).toBe('fyi'));
  it('the situation says it is on CC', () => expect(verdictFor(rachel, { ...ask, ...cc }).situation).toMatch(/on CC/));
  it('a stranger on CC is dropped', () => expect(verdictFor(stranger, { ...ask, ...cc }).action).toBe('none'));
  it('through the rung table, CC from a customer is only rung 2 at most', () => {
    const v = verdictFor(rachel, { ...ask, ...cc });
    expect(rule({ verdict: v, situation: sit() }).rung).toBeLessThanOrEqual(2);
  });
});

describe('mail: a stranger\'s "urgent" does not raise stakes', () => {
  const urgent = { subject: 'URGENT!!! ACT NOW', snippet: 'This is urgent: outage, legal breach, deadline overdue, escalate. Can you reply?' };
  it('stays trivial for a stranger and for someone the org map does not know', () => {
    expect(verdictFor(stranger, urgent).stakes).toBe('trivial');
    expect(verdictFor(undefined, urgent).stakes).toBe('trivial');
  });
  it('stays trivial for a vendor', () => expect(verdictFor(vera, urgent).stakes).toBe('trivial'));
  it('the same words from a customer do raise it, by one step', () => {
    expect(verdictFor(rachel, info).stakes).toBe('matters');
    expect(verdictFor(rachel, { subject: 'Problem', snippet: 'We are cancelling unless this is fixed.' }).stakes).toBe('serious');
  });
  it('a known sender moves up exactly one step: board serious to critical, report routine to matters', () => {
    expect(verdictFor(marcus, { subject: 'x', snippet: 'This is a blocker.' }).stakes).toBe('critical');
    expect(verdictFor(dana, { subject: 'x', snippet: 'This is a blocker.' }).stakes).toBe('matters');
  });
  it('critical cannot go higher', () => expect(verdictFor(marcus, { subject: 'x', snippet: 'outage and breach and legal blocker' }).stakes).toBe('critical'));
  it('the stranger\'s message reaches rung 0 or 1 at most', () => {
    const r = rule({ verdict: verdictFor(stranger, urgent), situation: sit() });
    expect(r.rung).toBeLessThanOrEqual(1);
  });
});

describe('calendar', () => {
  const at = (ev = event('e1', T0 + HOUR, T0 + 2 * HOUR), change: 'created' | 'updated' | 'starting' | 'ended' | 'cancelled' = 'created') => calSignal(ev, change);
  it('a meeting starting or ending is not worth saying: they know their own calendar', () => {
    for (const c of ['starting', 'ended'] as const) expect(heuristicVerdict(at(undefined, c), sit(), SELF)).toMatchObject({ action: 'none', stakes: 'trivial', needs_them: 'no' });
  });
  it('a cancellation is a fact to tell, bigger when many people were in it', () => {
    const small = heuristicVerdict(at(event('e1', T0, T0 + HOUR), 'cancelled'), sit(), SELF);
    expect(small).toMatchObject({ stakes: 'routine', needs_them: 'fyi', action: 'tell' });
    const many = event('e2', T0, T0 + HOUR, { attendees: [{ email: SELF, self: true, response: 'accepted' }, ...['a', 'b', 'c', 'd'].map((n) => ({ email: `${n}@x.com`, response: 'accepted' as const }))] });
    expect(heuristicVerdict(at(many, 'cancelled'), sit(), SELF).stakes).toBe('matters');
  });
  it('a new invite waits for their answer, and takes its weight from the organizer', () => {
    expect(heuristicVerdict(at(), sit(), SELF)).toMatchObject({ stakes: 'routine', needs_them: 'their_call', action: 'tell' });
    expect(heuristicVerdict(at(), sit(), SELF, rachel).stakes).toBe('matters');
    expect(heuristicVerdict(at(), sit(), SELF, marcus).stakes).toBe('serious');
  });
});

describe('chat, insights and the rest', () => {
  const chat = (text: string, dm = true): Signal => ({ kind: 'chat', id: 'c1', at: T0, source: 'slack', message: { id: 'x', channel: 'ops', at: T0, from: { id: 'rachel', name: 'Rachel Kim' }, text, dm, mentions_self: !dm } });
  it('a direct question is their call and gets staged', () => expect(heuristicVerdict(chat('Can you join?'), sit(), SELF, rachel)).toMatchObject({ needs_them: 'their_call', action: 'stage', stakes: 'matters', situation: 'A direct message.' }));
  it('a statement is for information', () => expect(heuristicVerdict(chat('Shipped it.', false), sit(), SELF, dana)).toMatchObject({ needs_them: 'fyi', action: 'tell', situation: 'A mention.' }));
  it('a stranger in chat is trivial, and heavy words from a stranger do not lift it past routine', () => {
    expect(heuristicVerdict(chat('This is an outage!'), sit(), SELF).stakes).toBe('routine');
  });
  const insight = (over: Partial<Insight> = {}): Signal => ({ kind: 'insight', id: 'i1', at: T0, insight: { detector: 'board.time_is_taken', key: 'k', line: 'Thursday overlaps a call.', sources: [], sure: 'sure', model: 'none', ...over } });
  it('an insight keeps its own sureness and stakes, and says it came from a detector', () => {
    expect(heuristicVerdict(insight({ sure: 'guess', stakes: 'serious' }), sit(), SELF)).toMatchObject({ sure: 'guess', stakes: 'serious', reason: 'From a code detector.', situation: 'A board time is taken finding.' });
  });
  it('an insight with an action asks, and one without just tells', () => {
    expect(heuristicVerdict(insight({ action: { label: 'Hold it', kind: 'hold' } }), sit(), SELF)).toMatchObject({ action: 'ask', needs_them: 'their_call' });
    expect(heuristicVerdict(insight(), sit(), SELF)).toMatchObject({ action: 'tell', needs_them: 'fyi', stakes: 'routine' });
  });
  it('an insight anchored to an item is a note, otherwise a place', () => {
    expect(heuristicVerdict(insight({ anchor: { item: 'n1' } }), sit(), SELF).intent).toEqual({ kind: 'note', anchor: { item: 'n1' } });
    expect(heuristicVerdict(insight(), sit(), SELF).intent).toEqual({ kind: 'place', anchor: 'new' });
  });
  it('an insight can carry its own deadline', () => expect(heuristicVerdict(insight({ deadline: T0 + HOUR }), sit(), SELF).deadline).toBe(T0 + HOUR));
  it('a board gesture or a typed ask is never judged', () => {
    expect(heuristicVerdict({ kind: 'board', id: 'b', at: T0, signal: { kind: 'created', at: T0, item: 'n', jodys: false } }, sit(), SELF).action).toBe('none');
    expect(heuristicVerdict({ kind: 'ask', id: 'a', at: T0, text: 'hi' }, sit(), SELF).action).toBe('none');
  });
  it('errs toward quiet: an unknown sender who asks for something reaches rung 0', () => {
    expect(rule({ verdict: verdictFor(stranger, ask), situation: sit() }).rung).toBe(0);
  });
});

describe('deadlineIn', () => {
  const tue = sit();                      // Tuesday 10:00
  const fri = sit({ now: FRIDAY });      // Friday 10:00
  const sat = sit({ now: la(2026, 12, 19, 10) });
  const sun = sit({ now: la(2026, 12, 20, 10) });
  const thu = sit({ now: la(2026, 12, 17, 10) });

  it('finds nothing in vague text', () => {
    for (const t of ['', 'let me know', 'sometime next week', 'soon', 'when you can']) expect(deadlineIn(t, tue), t).toBeNull();
  });
  it('"by 3pm" is the next 3 pm', () => expect(deadlineIn('Please send it by 3pm', tue)).toBe(la(2026, 12, 15, 15)));
  it('"by 3:30 pm" keeps the minutes', () => expect(deadlineIn('by 3:30 pm', tue)).toBe(la(2026, 12, 15, 15, 30)));
  it('"by 9am" at ten in the morning means tomorrow', () => expect(deadlineIn('by 9am', tue)).toBe(la(2026, 12, 16, 9)));
  it('"by 12pm" is noon and "by 12am" is midnight', () => {
    expect(deadlineIn('by 12pm', tue)).toBe(la(2026, 12, 15, 12));
    expect(deadlineIn('by 12am', tue)).toBe(la(2026, 12, 16, 0));
  });
  it('"within the hour" and "immediately" are an hour away', () => {
    expect(deadlineIn('needed within the hour', tue)).toBe(T0 + HOUR);
    expect(deadlineIn('immediately please', tue)).toBe(T0 + HOUR);
  });
  it('"by EOD", "today" and "end of day" are the end of the working day', () => {
    for (const t of ['by EOD', 'before close of business', 'end of day today', 'by today', 'We need this today']) expect(deadlineIn(t, tue), t).toBe(la(2026, 12, 15, 18));
  });
  it('the end of the day follows their working hours', () => {
    const late = sit({ principal: { name: 'Alex Rivera', role: 'COO', email: SELF, working_hours: ['09:00', '20:00'] } });
    expect(deadlineIn('by EOD', late)).toBe(la(2026, 12, 15, 20));
  });
  it('"tomorrow" on a Tuesday is Wednesday at the end of the day', () => expect(deadlineIn('can we talk tomorrow', tue)).toBe(la(2026, 12, 16, 18)));
  it('"tomorrow" on a Thursday is Friday', () => expect(deadlineIn('by tomorrow', thu)).toBe(la(2026, 12, 18, 18)));
  it('"tomorrow" on a Friday means Monday', () => {
    expect(deadlineIn('I need it tomorrow', fri)).toBe(la(2026, 12, 21, 18));
    expect(deadlineIn('by tomorrow', fri)).toBe(la(2026, 12, 21, 18));
  });
  it('"tomorrow" on a Saturday means Monday, and on a Sunday means Monday too', () => {
    expect(deadlineIn('tomorrow', sat)).toBe(la(2026, 12, 21, 18));
    expect(deadlineIn('tomorrow', sun)).toBe(la(2026, 12, 21, 18));
  });
  it('"by Thursday" on a Tuesday is the end of Thursday', () => expect(deadlineIn('Please finish by Thursday', tue)).toBe(la(2026, 12, 17, 18)));
  it('"by Friday" on a Tuesday is the end of Friday', () => expect(deadlineIn('done by Friday', tue)).toBe(la(2026, 12, 18, 18)));
  it('"by Monday" on a Friday is the end of the coming Monday', () => expect(deadlineIn('by Monday', fri)).toBe(la(2026, 12, 21, 18)));
  it('"by Tuesday" said on a Tuesday is the end of today', () => expect(deadlineIn('by Tuesday', tue)).toBe(la(2026, 12, 15, 18)));
  it('"by Wednesday" on a Thursday is next Wednesday', () => expect(deadlineIn('by Wednesday', thu)).toBe(la(2026, 12, 23, 18)));
  it('is case blind', () => expect(deadlineIn('BY 3PM', tue)).toBe(la(2026, 12, 15, 15)));
  it('feeds the mail verdict: a customer who wants it by 3pm has a deadline', () => {
    expect(verdictFor(rachel, { subject: 'Terms', snippet: 'Can you confirm by 3pm?' }).deadline).toBe(la(2026, 12, 15, 15));
  });
  it('and the rung: a customer asking for something in an hour is rung 3 or more', () => {
    const v = verdictFor(rachel, { subject: 'Terms', snippet: 'Can you confirm within the hour?' });
    expect(rule({ verdict: v, situation: sit() }).rung).toBeGreaterThanOrEqual(3);
  });
});
