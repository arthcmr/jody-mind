import { describe, expect, it } from 'vitest';
import { alreadyKnows, type KnowsInput, type Person, type Signal, type ThreadState } from '../src/index.js';
import { HOUR, MIN, SELF, T0, attention, board, calSignal, event, item, mailSignal, sit } from './helpers.js';

const thread = (over: Partial<ThreadState> = {}): ThreadState => ({
  thread_id: 't1', read: false, last_from_self: false, last_at: T0, self_replied_at: null,
  others_replied_after: () => false, participants: ['rachel@redwood.com', SELF], ...over,
});

const input = (signal: Signal, over: Partial<KnowsInput> = {}): KnowsInput => ({
  signal, situation: sit(), board: board(), thread: null, said: [], asked_directly: true, ...over,
});

const mailIn = mailSignal({ at: T0 });
const knows = (i: KnowsInput) => alreadyKnows(i);

describe('they_replied', () => {
  it('a reply from them after the message closes the case', () => {
    const k = knows(input(mailIn, { thread: thread({ self_replied_at: T0 + 5 * MIN }) }));
    expect(k).toMatchObject({ knows: true, reason: 'they_replied', then: 'close' });
  });
  it('a reply at the very same time counts', () => {
    expect(knows(input(mailIn, { thread: thread({ self_replied_at: T0 })})).knows).toBe(true);
  });
  it('a reply from before the message does not', () => {
    expect(knows(input(mailIn, { thread: thread({ self_replied_at: T0 - MIN }) })).knows).toBe(false);
  });
  it('no reply and no thread state means they do not know', () => {
    expect(knows(input(mailIn, { thread: thread() }))).toEqual({ knows: false });
    expect(knows(input(mailIn, { thread: null }))).toEqual({ knows: false });
  });
  it('even when they were asked directly, their own reply settles it', () => {
    expect(knows(input(mailIn, { asked_directly: true, thread: thread({ self_replied_at: T0 + 1 }) })).knows).toBe(true);
  });
});

describe('someone_answered', () => {
  const answered = thread({ others_replied_after: (since) => since <= T0 });
  it('someone else answering a thread they were only copied on is handled', () => {
    expect(knows(input(mailIn, { asked_directly: false, thread: answered }))).toMatchObject({ knows: true, reason: 'someone_answered', then: 'none' });
  });
  it('it must not fire when they were asked directly', () => {
    expect(knows(input(mailIn, { asked_directly: true, thread: answered }))).toEqual({ knows: false });
  });
  it('it does not fire when the reply came before the signal', () => {
    const early = thread({ others_replied_after: (since) => since < T0 - HOUR });
    expect(knows(input(mailIn, { asked_directly: false, thread: early }))).toEqual({ knows: false });
  });
});

describe('they_made_it and they_responded', () => {
  it('an event they created themselves is known', () => {
    const e = event('e1', T0 + HOUR, T0 + 2 * HOUR, { by_self: true });
    expect(knows(input(calSignal(e, 'created')))).toMatchObject({ knows: true, reason: 'they_made_it', then: 'none' });
    expect(knows(input(calSignal(e, 'updated'))).knows).toBe(true);
  });
  it('an event someone else made is not known', () => {
    const e = event('e1', T0 + HOUR, T0 + 2 * HOUR, { attendees: [{ email: SELF, self: true, response: 'needsAction' }, { email: 'dana@lumengrid.com', response: 'accepted' }] });
    expect(knows(input(calSignal(e, 'created')))).toEqual({ knows: false });
  });
  it('their own cancelled event is not hidden as "they made it"', () => {
    const e = event('e1', T0 + HOUR, T0 + 2 * HOUR, { by_self: true, attendees: [{ email: SELF, self: true, response: 'needsAction' }] });
    expect(knows(input(calSignal(e, 'cancelled'))).knows).toBe(false);
  });
  it.each(['accepted', 'declined', 'tentative'] as const)('an invite they already %s is known', (response) => {
    const e = event('e1', T0 + HOUR, T0 + 2 * HOUR, { attendees: [{ email: SELF, self: true, response }] });
    expect(knows(input(calSignal(e, 'updated')))).toMatchObject({ knows: true, reason: 'they_responded' });
  });
  it('an invite that still needs an answer is news', () => {
    const e = event('e1', T0 + HOUR, T0 + 2 * HOUR, { attendees: [{ email: SELF, self: true, response: 'needsAction' }] });
    expect(knows(input(calSignal(e, 'created')))).toEqual({ knows: false });
  });
  it('a meeting starting is not hidden because they accepted it', () => {
    const e = event('e1', T0, T0 + HOUR, { attendees: [{ email: SELF, self: true, response: 'accepted' }] });
    expect(knows(input(calSignal(e, 'starting'))).knows).toBe(false);
  });
});

describe('already_said and in_front_of_them', () => {
  const said = [{ fact: 'Rachel is waiting on the renewal terms', at: T0 - HOUR }];
  const insight: Signal = { kind: 'insight', id: 'i1', at: T0, insight: { detector: 'waiting_on_you', key: 'k', line: 'Rachel is waiting on the renewal terms.', sources: [], sure: 'sure', model: 'none' } };

  it('a fact Jody already said is known', () => {
    expect(knows(input(insight, { said, fact: 'Rachel is waiting on the renewal terms.' }))).toMatchObject({ knows: true, reason: 'already_said', then: 'none' });
  });
  it('a material change on a fact already said refreshes it in place', () => {
    expect(knows(input(insight, { said, fact: 'Rachel is waiting on the renewal terms.', changed: true }))).toMatchObject({ knows: true, reason: 'already_said', then: 'refresh' });
  });
  it('a different fact is not known', () => {
    expect(knows(input(insight, { said, fact: 'Marcus moved the board meeting to Thursday.' }))).toEqual({ knows: false });
  });
  // COMMON_SENSE_SPEC section 3: a fact that changed materially is not "already said". The word overlap drops one-character
  // tokens, so "Thursday 2:00 pm" and "Thursday 3:00 pm" compare as the same fact.
  it('a fact that differs only in a one-digit hour counts as already said', () => {
    const ins: Signal = { kind: 'insight', id: 'i9', at: T0, insight: { detector: 'x', key: 'k', line: 'Thursday 3:00 pm is free.', sources: [], sure: 'sure', model: 'none' } };
    expect(knows(input(ins, { said: [{ fact: 'Thursday 2:00 pm is free.', at: T0 - HOUR }], fact: 'Thursday 3:00 pm is free.' }))).toEqual({ knows: false });
  });
  it('without a fact there is nothing to compare', () => {
    expect(knows(input(insight, { said }))).toEqual({ knows: false });
  });
  it('a fact already on an item in view is known', () => {
    const b = board([item('n1', { x: 100, y: 100, text: 'Rachel is waiting on the renewal terms' })]);
    const s = sit({ board: b });
    expect(s.attention.looking_at).toContain('n1');
    expect(knows(input(insight, { situation: s, board: b, fact: 'Rachel is waiting on the renewal terms.' }))).toMatchObject({ knows: true, reason: 'in_front_of_them' });
  });
  it('the same item out of view does not count', () => {
    const b = board([item('n1', { x: 4000, y: 4000, text: 'Rachel is waiting on the renewal terms' })]);
    const s = sit({ board: b });
    expect(knows(input(insight, { situation: s, board: b, fact: 'Rachel is waiting on the renewal terms.' }))).toEqual({ knows: false });
  });
  it('the same item while the tab is behind does not count', () => {
    const b = board([item('n1', { x: 100, y: 100, text: 'Rachel is waiting on the renewal terms' })]);
    const s = sit({ board: b, attention: attention({ tab_in_front: false }) });
    expect(knows(input(insight, { situation: s, board: b, fact: 'Rachel is waiting on the renewal terms.' }))).toEqual({ knows: false });
  });
});

describe('owner_has_it', () => {
  const owner: Person = { id: 'dana', name: 'Dana Ortiz', email: 'dana@lumengrid.com', role: 'report', owns: ['security'] };
  const onThread = thread({ participants: ['rachel@redwood.com', SELF, 'dana@lumengrid.com'] });
  it('the owner on the thread has it, when the principal was only copied', () => {
    expect(knows(input(mailIn, { asked_directly: false, thread: onThread, owner }))).toMatchObject({ knows: true, reason: 'owner_has_it', then: 'none' });
  });
  it('it must not fire when they were asked directly', () => {
    expect(knows(input(mailIn, { asked_directly: true, thread: onThread, owner }))).toEqual({ knows: false });
  });
  it('an owner who is not on the thread does not have it', () => {
    expect(knows(input(mailIn, { asked_directly: false, thread: thread(), owner }))).toEqual({ knows: false });
  });
  it('an owner with no email cannot be matched', () => {
    const { email: _e, ...noEmail } = owner;
    expect(knows(input(mailIn, { asked_directly: false, thread: onThread, owner: noEmail })).knows).toBe(false);
  });
});

describe('they_read_it', () => {
  const read = thread({ read: true });
  it('a read thread they were only copied on is quiet', () => {
    expect(knows(input(mailIn, { asked_directly: false, thread: read }))).toMatchObject({ knows: true, reason: 'they_read_it', then: 'quiet' });
  });
  it('a read thread they were asked on directly is not news either: a quiet note at most (AK-02)', () => {
    expect(knows(input(mailIn, { asked_directly: true, thread: read }))).toMatchObject({ knows: true, reason: 'they_read_it', then: 'quiet' });
  });
  it('does not fire when they have been away for a day or more', () => {
    const s = sit({ attention: attention({ last_seen_at: T0 - 25 * HOUR }) });
    expect(knows(input(mailIn, { situation: s, asked_directly: false, thread: read }))).toEqual({ knows: false });
  });
  it('does not fire for an unread thread', () => {
    expect(knows(input(mailIn, { asked_directly: false, thread: thread({ read: false }) }))).toEqual({ knows: false });
  });
});

describe('what must not be hidden', () => {
  it('a material change after Jody said it is not treated as old news', () => {
    const insight: Signal = { kind: 'insight', id: 'i2', at: T0, insight: { detector: 'x', key: 'k', line: 'Renewal terms due 3 pm.', sources: [], sure: 'sure', model: 'none' } };
    const k = knows(input(insight, { said: [{ fact: 'Renewal terms due 3 pm.', at: T0 - HOUR }], fact: 'Renewal terms due 3 pm.', changed: true }));
    expect(k).toMatchObject({ knows: true, then: 'refresh' });
  });
  it('a signal that matches nothing goes to the judge', () => {
    expect(knows(input(mailIn))).toEqual({ knows: false });
  });
  it('a reply by them beats everything else, including an owner on the thread', () => {
    const owner: Person = { id: 'dana', name: 'Dana Ortiz', email: 'dana@lumengrid.com', role: 'report' };
    const k = knows(input(mailIn, { asked_directly: false, owner, thread: thread({ self_replied_at: T0 + 1, read: true, participants: ['dana@lumengrid.com'] }) }));
    expect(k).toMatchObject({ reason: 'they_replied' });
  });
});
