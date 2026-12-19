import { describe, expect, it } from 'vitest';
import { namedIn, watchItem, whenIn, type Case, type CalEvent, type Item, type Person, type WatchInput } from '../src/index.js';
import { DAY, HOUR, MIN, PEOPLE, SELF, T0, TZ, board, event, item, jodyItem, la } from './helpers.js';

const people: Person[] = [...PEOPLE, { id: 'yusuf1', name: 'Yusuf Aziz', email: 'yusuf@lumengrid.com', role: 'peer' }];

describe('namedIn', () => {
  it('finds a person by first name, case blind', () => {
    expect(namedIn('email rachel about terms', people, SELF).map((p) => p.id)).toEqual(['rachel']);
  });
  it('finds a person by full name too', () => expect(namedIn('Call Dana Ortiz', people, SELF).map((p) => p.id)).toEqual(['dana']));
  it('finds several, in the order of the org map', () => {
    expect(namedIn('Dana and Marcus to sync', people, SELF).map((p) => p.id)).toEqual(['dana', 'marcus']);
  });
  it('never names the principal', () => {
    expect(namedIn('Alex to review, Dana too', people, SELF).map((p) => p.id)).toEqual(['dana']);
  });
  it('a first name inside another word is not a mention', () => {
    expect(namedIn('Danaher contract, Marcusson file', people, SELF)).toEqual([]);
  });
  it('is not fooled by punctuation or accents', () => {
    expect(namedIn('Ask Rachel, then Dana.', people, SELF).map((p) => p.id)).toEqual(['rachel', 'dana']);
    expect(namedIn('Ask Rächel', [{ id: 'r', name: 'Rachel Kim', role: 'peer' }], SELF).map((p) => p.id)).toEqual(['r']);
    expect(namedIn('Ask Zoë', [{ id: 'z', name: 'Zoë Hart', role: 'peer' }], SELF).map((p) => p.id)).toEqual(['z']);
  });
  it('nobody in the map means nobody named', () => expect(namedIn('Ask Rachel', [], SELF)).toEqual([]));
});

describe('whenIn: a day and a time, as a timestamp', () => {
  const when = (t: string, now = T0) => whenIn(t, now, TZ);
  it('needs both a day and a time', () => {
    expect(when('Review pricing')).toBeNull();
    expect(when('Thursday')).toBeNull();
    expect(when('3pm')).toBeNull();
    expect(when('Review pricing at 3')).toBeNull();
  });
  it('a weekday and a time is the next such day', () => {
    expect(when('Review pricing Thursday 3pm')).toBe(la(2026, 12, 17, 15));
    expect(when('Thu 3:30 pm')).toBe(la(2026, 12, 17, 15, 30));
    expect(when('sync fri 9am')).toBe(la(2026, 12, 18, 9));
  });
  it('the weekday is said on the same day: later today is today, earlier is next week', () => {
    expect(when('Tuesday 3pm')).toBe(la(2026, 12, 15, 15));
    expect(when('Tuesday 9am')).toBe(la(2026, 12, 22, 9));
  });
  it('"today" with a time still ahead is today, and with a time gone is nothing', () => {
    expect(when('call today 3pm')).toBe(la(2026, 12, 15, 15));
    expect(when('call today 9am')).toBeNull();
  });
  it('"tomorrow" is the next local day', () => expect(when('call tomorrow 9am')).toBe(la(2026, 12, 16, 9)));
  it('"tomorrow" late at night is still the next local day', () => {
    expect(when('call tomorrow 9am', la(2026, 12, 15, 23, 30))).toBe(la(2026, 12, 16, 9));
  });
  it('understands am, pm, 12 and a 24 hour clock', () => {
    expect(when('Thu 12pm')).toBe(la(2026, 12, 17, 12));
    expect(when('Thu 12am')).toBe(la(2026, 12, 17, 0));
    expect(when('Thu 15:00')).toBe(la(2026, 12, 17, 15));
    expect(when('Thu 8:00')).toBe(la(2026, 12, 17, 8));
  });
  it('without am or pm, an hour from 1 to 7 is the afternoon', () => {
    expect(when('Thu 3:00')).toBe(la(2026, 12, 17, 15));
    expect(when('Thu 7:00')).toBe(la(2026, 12, 17, 19));
    expect(when('Thu 9:00')).toBe(la(2026, 12, 17, 9));
  });
  it('an impossible clock time is nothing', () => {
    expect(when('Thu 25:00')).toBeNull();
    expect(when('Thu 10:75')).toBeNull();
  });
  it('a day word inside another word is not a day', () => {
    expect(when('money at 3pm')).toBeNull();
    expect(when('a sundae at 3pm')).toBeNull();
  });
});

const mkCase = (over: Partial<Case>): Case => ({
  id: 'c1', title: 'Renewal terms for Redwood', keys: ['thread:t9'], people: [], opened_at: T0 - DAY, last_at: T0 - HOUR, signals: 2,
  said: [], item_id: null, status: 'open', quiet_until: null, kind: 'mail.customer', ...over,
});

function watch(text: string, over: Partial<WatchInput> = {}, it: Item = item('n1', { text })) {
  return watchItem({ item: it, board: board([it]), people, events: [], cases: [], now: T0, tz: TZ, self: SELF, ...over });
}
const ev = (id: string, start: number, over: Partial<CalEvent> = {}) => event(id, start, start + HOUR, { title: 'Pipeline review', ...over });

describe('watchItem: null is the common answer', () => {
  it('an ordinary note needs nothing', () => {
    for (const t of ['Buy milk and eggs', 'Review pricing', 'Q4 ideas', 'Think about the offsite']) expect(watch(t), t).toBeNull();
  });
  it('one word is never read', () => expect(watch('Thursday')).toBeNull());
  it('Jody\'s own items are never read', () => {
    const j = jodyItem('j1', { text: 'Review pricing Thursday 3pm' });
    expect(watch('x', {}, j)).toBeNull();
  });
  it('only a sticky is read: a section, a doc or a widget is not', () => {
    for (const type of ['section', 'doc', 'widget', 'sticker', 'frame']) expect(watch('x', {}, item('n1', { type, text: 'Review pricing Thursday 3pm' })), type).toBeNull();
  });
  it('knows where its finding belongs and that no model made it', () => {
    const r = watch('Review pricing Thursday 3pm')!;
    expect(r).toMatchObject({ key: 'board:n1', anchor: { item: 'n1' }, model: 'none', stakes: 'routine', needs_them: 'fyi', deadline: null });
  });
});

describe('watchItem: a day and a time are checked against the calendar', () => {
  it('a free slot is said to be free, with a hold offered', () => {
    const r = watch('Review pricing Thursday 3pm')!;
    expect(r).toMatchObject({ detector: 'board.time_is_free', sure: 'sure', line: 'Thursday 3:00 pm is free.', action: { label: 'Hold it', kind: 'hold' } });
    expect(r.sources.map((s) => s.kind)).toEqual(['board', 'calendar']);
    expect(r.sources[0]).toMatchObject({ kind: 'board', id: 'n1', quote: 'Review pricing Thursday 3pm' });
  });
  it('a clash is named, with its source', () => {
    const e = ev('e9', la(2026, 12, 17, 15));
    const r = watch('Review pricing Thursday 3pm', { events: [e] })!;
    expect(r).toMatchObject({ detector: 'board.time_is_taken', line: 'Thursday 3:00 pm overlaps Pipeline review.' });
    expect(r.action).toBeUndefined();
    expect(r.sources[1]).toMatchObject({ kind: 'calendar', id: 'e9', at: e.start });
  });
  it('an overlap by even a part of the half hour is a clash, and an event that ends at the start is not', () => {
    expect(watch('Review pricing Thursday 3pm', { events: [ev('e1', la(2026, 12, 17, 15, 20))] })!.detector).toBe('board.time_is_taken');
    expect(watch('Review pricing Thursday 3pm', { events: [event('e2', la(2026, 12, 17, 14), la(2026, 12, 17, 15))] })!.detector).toBe('board.time_is_free');
    expect(watch('Review pricing Thursday 3pm', { events: [ev('e3', la(2026, 12, 17, 15, 30))] })!.detector).toBe('board.time_is_free');
  });
  it('a declined event, a cancelled one and an all-day marker are not in the way', () => {
    const declined = ev('d', la(2026, 12, 17, 15), { attendees: [{ email: SELF, self: true, response: 'declined' }] });
    const cancelled = ev('c', la(2026, 12, 17, 15), { cancelled: true });
    const allDay = ev('a', la(2026, 12, 17, 0), { all_day: true, end: la(2026, 12, 18) });
    for (const e of [declined, cancelled, allDay]) expect(watch('Review pricing Thursday 3pm', { events: [e] })!.detector, e.id).toBe('board.time_is_free');
  });
  it('a personal entry is never read, so it is not a clash', () => {
    expect(watch('Review pricing Thursday 3pm', { events: [ev('p', la(2026, 12, 17, 15), { personal: true })] })!.detector).toBe('board.time_is_free');
  });
  it('"today" and "tomorrow" are named as such, and other days by weekday', () => {
    expect(watch('Call vendor tomorrow 9am')!.line).toBe('Tomorrow 9:00 am is free.');
    expect(watch('Call vendor today 3pm')!.line).toBe('Today 3:00 pm is free.');
    expect(watch('Call vendor Friday 9am')!.line).toBe('Friday 9:00 am is free.');
  });
  it('a long event title is cut to six words', () => {
    const r = watch('Review pricing Thursday 3pm', { events: [ev('e', la(2026, 12, 17, 15), { title: 'Quarterly pipeline review with the whole revenue team' })] })!;
    expect(r.line).toBe('Thursday 3:00 pm overlaps Quarterly pipeline review with the whole.');
  });
  it('a time that has gone is not checked', () => expect(watch('Call vendor today 9am')).toBeNull());
  it('the time beats naming a person', () => {
    expect(watch('Call Rachel Thursday 3pm')!.detector).toBe('board.time_is_free');
  });
});

describe('watchItem: a question the calendar answers', () => {
  const board1 = ev('b1', la(2026, 12, 16, 14), { title: 'Board meeting' });
  it('answers "when" with the next matching event', () => {
    const r = watch('When is the board meeting?', { events: [board1] })!;
    expect(r).toMatchObject({ detector: 'board.calendar_answers', sure: 'sure', line: 'Board meeting is tomorrow 2:00 pm.' });
    expect(r.sources[1]).toMatchObject({ kind: 'calendar', id: 'b1' });
  });
  it('answers "what time" and "what day"', () => {
    expect(watch('What time is the board meeting?', { events: [board1] })?.detector).toBe('board.calendar_answers');
    expect(watch('What day is the board meeting?', { events: [board1] })?.detector).toBe('board.calendar_answers');
  });
  it('names a weekday for an event further out', () => {
    const r = watch('When is the board meeting?', { events: [ev('b2', la(2026, 12, 18, 9), { title: 'Board meeting' })] })!;
    expect(r.line).toBe('Board meeting is Friday 9:00 am.');
  });
  it('is quiet without a question mark, or without "when"', () => {
    expect(watch('When is the board meeting', { events: [board1] })).toBeNull();
    expect(watch('Is the board meeting soon?', { events: [board1] })).toBeNull();
  });
  it('is quiet when nothing in the calendar matches, when it already happened, or when they declined it', () => {
    expect(watch('When is the offsite?', { events: [board1] })).toBeNull();
    expect(watch('When is the board meeting?', { events: [ev('old', T0 - DAY, { title: 'Board meeting' })] })).toBeNull();
    expect(watch('When is the board meeting?', { events: [ev('dec', la(2026, 12, 16, 14), { title: 'Board meeting', attendees: [{ email: SELF, self: true, response: 'declined' }] })] })).toBeNull();
  });
  it('picks the soonest of two matching events', () => {
    const later = ev('b3', la(2026, 12, 18, 9), { title: 'Board meeting' });
    expect(watch('When is the board meeting?', { events: [later, board1] })!.sources[1]!.id).toBe('b1');
  });
});

describe('watchItem: a note that names a person', () => {
  it('writing to one person offers a draft', () => {
    const r = watch('email Rachel about the renewal')!;
    expect(r).toMatchObject({ detector: 'board.note_names_person', sure: 'likely', line: 'I can draft this to Rachel.', action: { label: 'Draft it', kind: 'draft' } });
    expect(r.sources).toEqual([{ kind: 'board', id: 'n1', label: 'Your note', quote: 'email Rachel about the renewal' }, { kind: 'org_map', id: 'rachel', label: 'Rachel Kim' }]);
  });
  it('all the writing words work', () => {
    for (const t of ['reply to Rachel', 'follow up with Rachel', 'ping Rachel today', 'thank Rachel', 'send the deck to Rachel', 'introduce Rachel now', 'loop in Rachel'])
      expect(watch(t)?.detector, t).toBe('board.note_names_person');
  });
  it('two people named is not one clear recipient', () => expect(watch('email Rachel and Dana about the renewal')).toBeNull());
  it('the principal named is not a recipient', () => expect(watch('email Alex about the renewal')).toBeNull());
  it('a name with nothing to write is left alone', () => expect(watch('Rachel renewal numbers')).toBeNull());
  it('a meeting with one person and no time offers to find one', () => {
    const r = watch('catch up with Dana')!;
    expect(r).toMatchObject({ detector: 'board.meeting_without_time', line: 'I can find a time with Dana.', action: { label: 'Find times', kind: 'confirm' } });
  });
  it('"schedule" and "book" count as a meeting', () => {
    expect(watch('schedule Dana soon')?.detector).toBe('board.meeting_without_time');
    expect(watch('book Marcus for next week')?.detector).toBe('board.meeting_without_time');
  });
  it('a meeting note that names nobody is left alone', () => expect(watch('schedule offsite planning')).toBeNull());
});

describe('watchItem: a note about a matter Jody already follows', () => {
  const thread = mkCase({});
  it('connects the note to the open thread', () => {
    const r = watch('Renewal terms for Redwood', { cases: [thread] })!;
    expect(r).toMatchObject({ detector: 'board.matches_open_matter', line: 'There is an open thread on this: Renewal terms for Redwood.', action: { label: 'Open it', kind: 'open' } });
    expect(r.sources[1]).toEqual({ kind: 'mail', id: 't9', label: 'Renewal terms for Redwood' });
  });
  it('points at a calendar event when the matter came from one', () => {
    const r = watch('Renewal terms for Redwood', { cases: [mkCase({ keys: ['event:e5'] })] })!;
    expect(r.sources[1]).toMatchObject({ kind: 'calendar', id: 'e5' });
  });
  it('cuts a long title to seven words', () => {
    const r = watch('Renewal terms for Redwood', { cases: [mkCase({ title: 'Renewal terms for Redwood and the extended support plan' })] });
    expect(r?.line).toBe('There is an open thread on this: Renewal terms for Redwood and the extended.');
  });
  it('ignores a closed case, an old one, a weak match, and one already on this item', () => {
    expect(watch('Renewal terms for Redwood', { cases: [mkCase({ status: 'closed' })] })).toBeNull();
    expect(watch('Renewal terms for Redwood', { cases: [mkCase({ last_at: T0 - 15 * DAY })] })).toBeNull();
    expect(watch('Renewal lunch plans', { cases: [thread] })).toBeNull();
    expect(watch('Renewal terms for Redwood', { cases: [mkCase({ keys: ['thread:t9', 'item:n1'] })] })).toBeNull();
    expect(watch('Renewal terms for Redwood', { cases: [mkCase({ keys: ['insight:board:n3'] })] })).toBeNull();
  });
  it('a case with no title cannot match', () => expect(watch('Renewal terms for Redwood', { cases: [mkCase({ title: '' })] })).toBeNull());
  it('picks the best of several', () => {
    const r = watch('Renewal terms for Redwood', { cases: [mkCase({ id: 'weak', title: 'Renewal lunch for Redwood team', keys: ['thread:weak'] }), mkCase({ id: 'best', keys: ['thread:best'] })] })!;
    expect(r.sources[1]!.id).toBe('best');
  });
  it('a note that names a time or a person is answered by those first', () => {
    expect(watch('Renewal terms for Redwood Thursday 3pm', { cases: [thread] })!.detector).toBe('board.time_is_free');
  });
});

describe('watchItem: no clock reads', () => {
  it('gives the same answer for the same input, and does not depend on the wall clock', () => {
    expect(watch('Review pricing Thursday 3pm')).toEqual(watch('Review pricing Thursday 3pm'));
    expect(watch('Review pricing Thursday 3pm', { now: T0 + 30 * MIN })).toBeTruthy();
  });
});
