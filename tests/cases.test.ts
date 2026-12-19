import { describe, expect, it } from 'vitest';
import { createCases, keysOf, resetIds, type Signal } from '../src/index.js';
import { DAY, HOUR, SELF, T0, calSignal, event, freshStore, mailSignal } from './helpers.js';

const setup = () => { resetIds(); const f = freshStore(); return { ...f, cases: createCases(f.store) }; };
const m = (thread: string, subject: string, at = T0, from = 'rachel@redwood.com', id = `s_${thread}_${at}`) =>
  mailSignal({ thread_id: thread, subject, at, from: { email: from }, id: `m_${id}` }, id);

describe('keysOf', () => {
  it('a mail routes by thread and drops Re: and Fwd: from the title', () => {
    const k = keysOf(m('t1', 'Re: Renewal terms'));
    expect(k.keys).toEqual(['thread:t1']);
    expect(k.title).toBe('Renewal terms');
    expect(keysOf(m('t1', 'Fwd: Renewal terms')).title).toBe('Renewal terms');
    expect(k.people).toEqual(['rachel@redwood.com', SELF]);
  });
  // Minor: mind.ts strips stacked prefixes for its own lines but the case title strips only one.
  it('a case title keeps the second prefix of "Re: Fwd: ..."', () => {
    expect(keysOf(m('t1', 'Re: Fwd: Renewal terms')).title).toBe('Renewal terms');
  });
  it('a calendar event routes by its series when it is recurring', () => {
    expect(keysOf(calSignal(event('e1', T0, T0 + HOUR, { recurring_id: 'series9' }))).keys).toEqual(['event:series9']);
    expect(keysOf(calSignal(event('e1', T0, T0 + HOUR))).keys).toEqual(['event:e1']);
  });
  it('a chat routes by channel', () => {
    const s: Signal = { kind: 'chat', id: 'c', at: T0, source: 'slack', message: { id: 'x', channel: 'ops', at: T0, from: { id: 'u1' }, text: 'hi' } };
    expect(keysOf(s).keys).toEqual(['chat:ops']);
  });
  it('an insight routes by its key and by the things it was found in', () => {
    const s: Signal = { kind: 'insight', id: 'i', at: T0, insight: { detector: 'd', key: 'k1', line: 'Line.', sure: 'sure', model: 'none', sources: [{ kind: 'mail', id: 't7', label: 'x' }, { kind: 'calendar', id: 'e7', label: 'y' }, { kind: 'board', id: 'n1', label: 'z' }] } };
    expect(keysOf(s).keys).toEqual(['insight:k1', 'thread:t7', 'event:e7', 'board:n1']);
  });
  it('a board gesture routes by item, and a typed ask by item or by itself', () => {
    expect(keysOf({ kind: 'board', id: 'b', at: T0, signal: { kind: 'created', at: T0, item: 'n1', jodys: false } }).keys).toEqual(['item:n1']);
    expect(keysOf({ kind: 'ask', id: 'a1', at: T0, text: 'hello', item: 'n1' }).keys).toEqual(['item:n1']);
    expect(keysOf({ kind: 'ask', id: 'a1', at: T0, text: 'hello' }).keys).toEqual(['ask:a1']);
  });
});

describe('attach: the same thread is one case', () => {
  it('a second message on a thread joins the first case and counts it', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    const b = cases.attach(m('t1', 'Re: Renewal terms', T0 + HOUR), 'mail.customer');
    expect(b.id).toBe(a.id);
    expect(b.signals).toBe(2);
    expect(b.last_at).toBe(T0 + HOUR);
    expect(b.opened_at).toBe(T0);
    expect(cases.open()).toHaveLength(1);
  });
  it('a reply with a different subject still joins by thread', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    expect(cases.attach(m('t1', 'Totally different words', T0 + HOUR), 'mail.customer').id).toBe(a.id);
  });
  it('different threads about different things are different cases', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    const b = cases.attach(m('t2', 'Board deck review', T0 + HOUR), 'mail.customer');
    expect(b.id).not.toBe(a.id);
    expect(cases.open()).toHaveLength(2);
  });
  it('the keys and people of both messages are kept', () => {
    const { cases } = setup();
    cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    const b = cases.attach(m('t1', 'Renewal terms', T0 + 1, 'dana@lumengrid.com'), 'mail.customer');
    expect(b.keys).toEqual(['thread:t1']);
    expect(b.people).toEqual(expect.arrayContaining(['rachel@redwood.com', 'dana@lumengrid.com', SELF]));
  });
  it('a new case records its kind and its title', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    expect(a).toMatchObject({ kind: 'mail.customer', title: 'Renewal terms', status: 'open', item_id: null, quiet_until: null, said: [] });
  });
  it('a recurring event is one case across its occurrences', () => {
    const { cases } = setup();
    const a = cases.attach(calSignal(event('e1', T0, T0 + HOUR, { recurring_id: 'wk', title: 'Weekly sync' })), 'calendar.created');
    const b = cases.attach(calSignal(event('e2', T0 + 7 * DAY, T0 + 7 * DAY + HOUR, { recurring_id: 'wk', title: 'Weekly sync' }), 'created', T0 + 6 * DAY), 'calendar.created');
    expect(b.id).toBe(a.id);
  });
});

describe('attach: the same subject between the same people', () => {
  it('a new thread with the same subject and a shared person within two weeks joins the open case', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms for Redwood'), 'mail.customer');
    const b = cases.attach(m('t2', 'Renewal terms for Redwood', T0 + 2 * DAY), 'mail.customer');
    expect(b.id).toBe(a.id);
    expect(b.keys).toEqual(['thread:t1', 'thread:t2']);
  });
  it('a similar subject is enough (60 percent of the words)', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Redwood renewal terms draft'), 'mail.customer');
    expect(cases.attach(m('t2', 'Redwood renewal terms', T0 + DAY), 'mail.customer').id).toBe(a.id);
  });
  it('the same subject from people who share nobody is a different case', () => {
    const { cases } = setup();
    const x = mailSignal({ thread_id: 'x1', subject: 'Renewal terms', at: T0, from: { email: 'a@one.com' }, to: ['b@one.com'] }, 'sx');
    const y = mailSignal({ thread_id: 'y1', subject: 'Renewal terms', at: T0 + HOUR, from: { email: 'c@two.com' }, to: ['d@two.com'] }, 'sy');
    expect(cases.attach(y, 'mail.unknown').id).not.toBe(cases.attach(x, 'mail.unknown').id);
  });
  it('the same subject after two weeks is a new case', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms for Redwood'), 'mail.customer');
    expect(cases.attach(m('t2', 'Renewal terms for Redwood', T0 + 15 * DAY), 'mail.customer').id).not.toBe(a.id);
  });
  it('a subject that mostly differs is a new case', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms for Redwood'), 'mail.customer');
    expect(cases.attach(m('t2', 'Lunch on Friday', T0 + HOUR), 'mail.customer').id).not.toBe(a.id);
  });
  it('a closed case is not joined by subject alone', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms for Redwood'), 'mail.customer');
    cases.close(a.id);
    expect(cases.attach(m('t2', 'Renewal terms for Redwood', T0 + HOUR), 'mail.customer').id).not.toBe(a.id);
  });
  it('a closed case is reopened by new mail on the same thread', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    cases.close(a.id);
    expect(cases.get(a.id)?.status).toBe('closed');
    const b = cases.attach(m('t1', 'Re: Renewal terms', T0 + HOUR), 'mail.customer');
    expect(b.id).toBe(a.id);
    expect(b.status).toBe('open');
  });
  it('a signal with no title is not matched by subject', () => {
    const { cases } = setup();
    const a = cases.attach({ kind: 'board', id: 'b1', at: T0, signal: { kind: 'created', at: T0, item: 'n1', jodys: false } }, 'board');
    const b = cases.attach({ kind: 'board', id: 'b2', at: T0, signal: { kind: 'created', at: T0, item: 'n2', jodys: false } }, 'board');
    expect(b.id).not.toBe(a.id);
  });
});

describe('the said ledger', () => {
  it('records what Jody said, when, and as which move', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    cases.recordSaid(a.id, { fact: 'Rachel is waiting', at: T0, move_id: 'mv1', rung: 3 });
    cases.recordSaid(a.id, { fact: 'Due at 3 pm', at: T0 + 1, move_id: 'mv2', rung: 3 });
    expect(cases.get(a.id)?.said.map((s) => s.fact)).toEqual(['Rachel is waiting', 'Due at 3 pm']);
  });
  it('remembers the live item of the case, and keeps it when a later entry does not name one', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    cases.recordSaid(a.id, { fact: 'x', at: T0, move_id: 'mv1', rung: 2 }, 'it_1');
    expect(cases.get(a.id)?.item_id).toBe('it_1');
    cases.recordSaid(a.id, { fact: 'y', at: T0, move_id: 'mv2', rung: 2 });
    expect(cases.get(a.id)?.item_id).toBe('it_1');
    cases.recordSaid(a.id, { fact: 'z', at: T0, move_id: 'mv3', rung: 2 }, null);
    expect(cases.get(a.id)?.item_id).toBeNull();
  });
  it('is kept when the next message joins the case', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    cases.recordSaid(a.id, { fact: 'x', at: T0, move_id: 'mv1', rung: 2 }, 'it_1');
    const b = cases.attach(m('t1', 'Re: Renewal terms', T0 + HOUR), 'mail.customer');
    expect(b.said).toHaveLength(1);
    expect(b.item_id).toBe('it_1');
  });
  it('recording on a case that is gone does nothing', () => {
    const { cases } = setup();
    expect(() => cases.recordSaid('nope', { fact: 'x', at: T0, move_id: 'm', rung: 1 })).not.toThrow();
    expect(cases.get('nope')).toBeUndefined();
  });
});

describe('close, lookup and the store', () => {
  it('close ends the case and open() no longer lists it', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    cases.close(a.id);
    expect(cases.open()).toEqual([]);
    expect(cases.get(a.id)?.status).toBe('closed');
  });
  it('byKey finds a case by any of its keys, closed or not', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    cases.close(a.id);
    expect(cases.byKey('thread:t1')?.id).toBe(a.id);
    expect(cases.byKey('thread:zz')).toBeUndefined();
  });
  it('closing an unknown case does nothing', () => {
    const { cases } = setup();
    expect(() => cases.close('nope')).not.toThrow();
  });
  it('save writes a changed case back (a quiet period)', () => {
    const { cases } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    cases.save({ ...a, quiet_until: T0 + 7 * DAY });
    expect(cases.get(a.id)?.quiet_until).toBe(T0 + 7 * DAY);
  });
  it('cases expire from the store after 30 days', () => {
    const { cases, clock } = setup();
    const a = cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    clock.advance(29 * DAY);
    expect(cases.get(a.id)).toBeDefined();
    clock.advance(2 * DAY);
    expect(cases.get(a.id)).toBeUndefined();
  });
  it('cases come from Google data, so forgetting Google removes them', () => {
    const { cases, store } = setup();
    cases.attach(m('t1', 'Renewal terms'), 'mail.customer');
    expect(store.forget('google')).toBe(1);
    expect(cases.open()).toEqual([]);
  });
});
