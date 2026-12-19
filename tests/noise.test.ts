import { describe, expect, it } from 'vitest';
import { PRIORS, askedDirectly, mailNoise, priorsFor, signalNoise, type Person, type Signal } from '../src/index.js';
import { PEOPLE, SELF, T0, calSignal, event, mail, mailSignal } from './helpers.js';

const rachel = PEOPLE.find((p) => p.name === 'Rachel Kim')!;
const vera = PEOPLE.find((p) => p.name === 'Vera Holt')!;
const prior = (m: Parameters<typeof mail>[0], sender?: Person) => mailNoise(mail(m), SELF, sender)?.prior ?? null;

describe('mail priors', () => {
  it('a real message from a customer is not noise', () => expect(prior({}, rachel)).toBeNull());
  it('a real message from a stranger is not noise', () => expect(prior({})).toBeNull());

  it('mail.own_message: a message they sent', () => {
    expect(prior({ labels: ['SENT'] })).toBe('mail.own_message');
    expect(prior({ from: { email: 'ALEX@LumenGrid.com' } })).toBe('mail.own_message');
  });
  it('mail.auto_reply_is_not_an_answer: the flag or the subject', () => {
    expect(prior({ auto_reply: true })).toBe('mail.auto_reply_is_not_an_answer');
    for (const subject of ['Out of office until Monday', 'Automatic reply: renewal', 'Autoreply', 'Auto-reply from Rachel', 'I am away from my desk'])
      expect(prior({ subject }), subject).toBe('mail.auto_reply_is_not_an_answer');
  });
  it('mail.calendar_notice: invitations, responses, updates, cancellations and reminders', () => {
    for (const subject of ['Invitation: Sync @ Tue 3pm', 'Accepted: Sync', 'Declined: Sync', 'Tentatively accepted: Sync', 'Updated invitation: Sync', 'Canceled event: Sync', 'Cancelled event: Sync', 'Reminder: Sync'])
      expect(prior({ subject }), subject).toBe('mail.calendar_notice');
  });
  it('a calendar notice is noise even from a known person', () => {
    expect(prior({ subject: 'Invitation: Sync' }, rachel)).toBe('mail.calendar_notice');
  });
  it('an auto reply is noise even from a known person', () => {
    expect(prior({ auto_reply: true }, rachel)).toBe('mail.auto_reply_is_not_an_answer');
  });
  it('mail.newsletter: an unsubscribe header or a bulk category from someone unknown', () => {
    expect(prior({ list_unsubscribe: true })).toBe('mail.newsletter');
    for (const l of ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS']) expect(prior({ labels: ['UNREAD', l] }), l).toBe('mail.newsletter');
  });
  it('CATEGORY_PERSONAL is not bulk', () => expect(prior({ labels: ['CATEGORY_PERSONAL'] })).toBeNull());
  it('mail.no_reply_sender: no-reply style addresses', () => {
    for (const email of ['noreply@acme.com', 'no-reply@acme.com', 'do-not-reply@acme.com', 'donotreply@acme.com', 'notifications@acme.com', 'news@substack.com', 'newsletter@acme.com', 'digest@acme.com', 'billing@acme.com', 'updates@acme.com', 'mailer-daemon@acme.com', 'jira.notifications@acme.com'])
      expect(prior({ from: { email } }), email).toBe('mail.no_reply_sender');
  });
  it('an address that merely contains one of those words is not a no-reply sender', () => {
    for (const email of ['renewals@acme.com', 'dana.newsome@acme.com', 'bill@acme.com', 'upupdates@acme.com'])
      expect(prior({ from: { email } }), email).toBeNull();
  });
  it('mail.receipt: receipts, invoices and statements from someone unknown', () => {
    for (const subject of ['Your receipt from Acme', 'Invoice 4411', 'Payment received', 'Payment confirmation', 'Order confirmation #77', 'Your statement is ready'])
      expect(prior({ subject }), subject).toBe('mail.receipt');
  });
});

describe('a known person is never noise because of their address or their subject', () => {
  it('a customer with a billing address is not a no-reply sender', () => {
    expect(prior({ from: { email: 'billing@redwood.com' } }, { ...rachel, email: 'billing@redwood.com' })).toBeNull();
  });
  it('a customer who writes through an unsubscribe-header relay is not a newsletter', () => {
    expect(prior({ list_unsubscribe: true, labels: ['CATEGORY_UPDATES'] }, rachel)).toBeNull();
  });
  it('a customer who forwards an invoice is not a receipt', () => {
    expect(prior({ subject: 'Invoice 4411 looks wrong' }, rachel)).toBeNull();
  });
  it('a report, a peer, an investor and a board member are all known', () => {
    for (const role of ['report', 'peer', 'investor', 'board', 'customer', 'self'] as const)
      expect(prior({ from: { email: 'noreply@x.com' }, subject: 'Invoice' }, { id: 'p', name: 'Pat', role }), role).toBeNull();
  });
  it('a vendor or an unknown person is not given that pass', () => {
    expect(prior({ from: { email: 'noreply@acmevendor.com' } }, vera)).toBe('mail.no_reply_sender');
    expect(prior({ from: { email: 'noreply@x.com' } }, { id: 'p', name: 'Pat', role: 'unknown' })).toBe('mail.no_reply_sender');
  });
});

describe('askedDirectly: being on CC is for information', () => {
  it('is true when they are in To', () => expect(askedDirectly(mail({ to: [SELF] }), SELF)).toBe(true));
  it('is case blind', () => expect(askedDirectly(mail({ to: ['ALEX@lumengrid.com'] }), SELF)).toBe(true));
  it('is false when they are only on CC', () => expect(askedDirectly(mail({ to: ['dana@lumengrid.com'], cc: [SELF] }), SELF)).toBe(false));
  it('is false when they are not on it at all', () => expect(askedDirectly(mail({ to: ['dana@lumengrid.com'] }), SELF)).toBe(false));
});

describe('signalNoise', () => {
  it('hands mail to the mail priors', () => {
    expect(signalNoise(mailSignal({ list_unsubscribe: true }), SELF)).toMatchObject({ noise: true, prior: 'mail.newsletter' });
    expect(signalNoise(mailSignal(), SELF, rachel)).toBeNull();
  });
  it('cal.personal_is_skipped: a personal entry is never read', () => {
    expect(signalNoise(calSignal(event('e1', T0, T0 + 1, { personal: true })), SELF)).toMatchObject({ prior: 'cal.personal_is_skipped' });
  });
  it('cal.all_day_is_a_marker: an all-day entry is a marker, except a cancellation', () => {
    const e = event('e1', T0, T0 + 1, { all_day: true });
    expect(signalNoise(calSignal(e, 'created'), SELF)).toMatchObject({ prior: 'cal.all_day_is_a_marker' });
    expect(signalNoise(calSignal(e, 'cancelled'), SELF)).toBeNull();
  });
  it('cal.working_location: a working location entry', () => {
    expect(signalNoise(calSignal(event('e1', T0, T0 + 1, { kind: 'working_location' })), SELF)).toMatchObject({ prior: 'cal.working_location' });
  });
  it('an ordinary meeting is not noise', () => expect(signalNoise(calSignal(event('e1', T0, T0 + 1)), SELF)).toBeNull());
  const chat = (over: { dm?: boolean; mentions_self?: boolean }): Signal => ({
    kind: 'chat', id: 'c1', at: T0, source: 'slack', message: { id: 'x', channel: 'general', at: T0, from: { id: 'u9', name: 'Pat' }, text: 'hello', ...over },
  });
  it('chat.not_addressed: a channel message that does not mention them', () => {
    expect(signalNoise(chat({}), SELF)).toMatchObject({ prior: 'chat.not_addressed' });
  });
  it('a direct message or a mention is not noise', () => {
    expect(signalNoise(chat({ dm: true }), SELF)).toBeNull();
    expect(signalNoise(chat({ mentions_self: true }), SELF)).toBeNull();
  });
  it('board gestures, questions to Jody and detector findings are never noise', () => {
    const board: Signal = { kind: 'board', id: 'b1', at: T0, signal: { kind: 'created', at: T0, item: 'n1', jodys: false } };
    const ask: Signal = { kind: 'ask', id: 'a1', at: T0, text: 'what is on my plate?' };
    const insight: Signal = { kind: 'insight', id: 'i1', at: T0, insight: { detector: 'x', key: 'k', line: 'A line.', sources: [], sure: 'sure', model: 'none' } };
    for (const s of [board, ask, insight]) expect(signalNoise(s, SELF)).toBeNull();
  });
  it('every verdict carries a plain reason', () => {
    const v = signalNoise(mailSignal({ list_unsubscribe: true }), SELF)!;
    expect(v.reason.length).toBeGreaterThan(0);
    expect(v.reason).not.toMatch(/[!]|—|–/);
  });
});

describe('the priors file', () => {
  it('has unique ids', () => expect(new Set(PRIORS.map((p) => p.id)).size).toBe(PRIORS.length));
  it('names where code enforces each code prior', () => {
    for (const p of PRIORS.filter((x) => x.enforced_by === 'code')) expect(p.where, p.id).toBeTruthy();
  });
  it('gives every judge prior a trigger', () => {
    for (const p of PRIORS.filter((x) => x.enforced_by === 'judge')) expect(p.triggers?.length, p.id).toBeGreaterThan(0);
  });
  it('covers the eight groups of the spec', () => {
    expect(new Set(PRIORS.map((p) => p.group))).toEqual(new Set(['time', 'calendar', 'mail', 'people', 'self', 'actions', 'numbers', 'not_knowing']));
  });
  it('priorsFor returns the judge priors whose trigger is in the text', () => {
    expect(priorsFor('Can you send this by Friday? URGENT').map((p) => p.id)).toEqual(expect.arrayContaining(['people.sender_earns_importance']));
    expect(priorsFor('urgent').every((p) => p.enforced_by === 'judge')).toBe(true);
  });
  it('priorsFor finds nothing in text with no trigger', () => expect(priorsFor('hello there')).toEqual([]));
  it('priorsFor is case blind and capped at five', () => {
    expect(priorsFor('URGENT').length).toBeGreaterThan(0);
    const all = priorsFor('urgent asap tomorrow by friday which who owner mistake thanks reply draft book move send slack sick family', 99);
    expect(all.length).toBeGreaterThan(5);
    expect(priorsFor('urgent asap tomorrow by friday which who owner mistake thanks reply draft book move send slack sick family')).toHaveLength(5);
  });
  it('never returns a prior that code already enforces', () => {
    expect(priorsFor('newsletter receipt declined cc').filter((p) => p.enforced_by === 'code')).toEqual([]);
  });
});
