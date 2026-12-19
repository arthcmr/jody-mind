import { describe, expect, it } from 'vitest';
import { collisions, needsResponse, unpreparedMeeting, heavyDay, waitingOnYou, waitingOnThem, orgSketch, mapGaps, unlockQueue, unlockQueueDetector, DEFAULT_DETECTORS, type DetectorContext } from '../src/detectors/index.js';
import { createMind, type CalEvent, type Insight, type Person, type ThreadSummary } from '../src/index.js';
import { createSimHost, type SimThread } from '../src/sim/host.js';
import { wordCount } from '../src/util/text.js';

const TZ = 'America/Los_Angeles';
const SELF = 'alex@lumengrid.com';
/** Los Angeles wall clock in December (UTC-8). */
const la = (day: number, h: number, m = 0) => Date.UTC(2026, 11, day, h + 8, m);
const NOW = la(15, 10); // Tuesday 10:00
const H = 3_600_000;

const me = (response: 'accepted' | 'tentative' | 'declined' | 'needsAction' = 'accepted') => ({ email: SELF, self: true, response });
const other = (email = 'priya@lumengrid.com', name = 'Priya Nair') => ({ email, name, response: 'accepted' as const });
function ev(id: string, title: string, start: number, end: number, o: Partial<CalEvent> = {}): CalEvent {
  return { id, title, start, end, attendees: [me(), other()], ...o };
}
const thread = (id: string, o: Partial<ThreadSummary> = {}): ThreadSummary => ({
  thread_id: id, subject: 'Renewal terms', participants: [SELF, 'rachel@redwood.com'], last_from: 'rachel@redwood.com', last_from_self: false,
  last_at: la(11, 9), first_at: la(11, 9), unread: true, message_count: 1, to_self: true, ...o,
});
function ctx(o: Partial<DetectorContext> = {}): DetectorContext {
  return { now: NOW, tz: TZ, self: SELF, working_hours: ['08:00', '18:00'], events: [], threads: [], people: [], board: { items: {}, order: [] } as never, ...o };
}
const people: Person[] = [
  { id: 'p1', name: 'Rachel Kim', email: 'rachel@redwood.com', role: 'customer' },
  { id: 'p2', name: 'Sam Okoye', email: 'sam@lumengrid.com', role: 'peer' },
];
const sane = (list: Insight[]) => {
  for (const i of list) {
    expect(wordCount(i.line)).toBeLessThanOrEqual(25);
    expect(i.model).toBe('none');
    expect(i.line).not.toMatch(/[–—!]/);
    expect(i.sources.length).toBeGreaterThan(0);
  }
};

describe('collisions', () => {
  const a = ev('a', 'Board prep', la(16, 14), la(16, 15));
  const b = ev('b', 'Pricing review', la(16, 14, 30), la(16, 15, 30));
  it('flags two accepted meetings as mattering, their call', () => {
    const r = collisions.run(ctx({ events: [b, a] }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ stakes: 'matters', needs_them: 'their_call', sure: 'sure', deadline: a.start, key: 'collision:a:b' });
    expect(r[0]!.line).toBe('Board prep and Pricing review overlap tomorrow 2:30 pm.');
    expect(r[0]!.sources[0]!.label).toBe('Board prep, tomorrow 2:00 pm');
    sane(r);
  });
  it('key is stable and the same whatever the order', () => {
    const k1 = collisions.run(ctx({ events: [a, b] }))[0]!.key;
    const k2 = collisions.run(ctx({ events: [b, a], now: NOW + H }))[0]!.key;
    expect(k1).toBe(k2);
  });
  it('mentions a tentative overlap calmly', () => {
    const r = collisions.run(ctx({ events: [a, { ...b, attendees: [me('tentative'), other()] }] }));
    expect(r[0]).toMatchObject({ sure: 'likely', stakes: 'routine', needs_them: 'fyi' });
  });
  it('never counts a declined event', () => {
    expect(collisions.run(ctx({ events: [a, { ...b, attendees: [me('declined'), other()] }] }))).toEqual([]);
  });
  it('skips all-day, cancelled, personal, out of office, working location', () => {
    for (const patch of [{ all_day: true }, { cancelled: true }, { personal: true }, { kind: 'out_of_office' as const }, { kind: 'working_location' as const }])
      expect(collisions.run(ctx({ events: [a, { ...b, ...patch }] }))).toEqual([]);
  });
  it('treats an event with only you as a reminder', () => {
    expect(collisions.run(ctx({ events: [a, { ...b, attendees: [me()] }] }))).toEqual([]);
  });
  it('tells a focus block it was overlapped, as an fyi', () => {
    const focus = ev('f', 'Deep work', la(16, 14), la(16, 16), { kind: 'focus', attendees: [me()] });
    const r = collisions.run(ctx({ events: [focus, b] }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ needs_them: 'fyi', stakes: 'routine' });
  });
  it('ignores overlaps beyond 7 days and back to back events', () => {
    expect(collisions.run(ctx({ events: [ev('x', 'Late one', la(30, 9), la(30, 10)), ev('y', 'Late two', la(30, 9), la(30, 10))] }))).toEqual([]);
    expect(collisions.run(ctx({ events: [a, ev('c', 'Next', la(16, 15), la(16, 16))] }))).toEqual([]);
  });
});

describe('needs_response', () => {
  const inv = ev('i', 'Roadmap sync', la(16, 9), la(16, 10), { attendees: [me('needsAction'), other()] });
  it('flags an unanswered invite inside 48 hours', () => {
    const r = needsResponse.run(ctx({ events: [inv] }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ needs_them: 'their_call', key: 'needs_response:i', deadline: inv.start });
    sane(r);
  });
  it('ignores invites further out, answered, declined or cancelled', () => {
    expect(needsResponse.run(ctx({ events: [{ ...inv, start: la(19, 9), end: la(19, 10) }] }))).toEqual([]);
    expect(needsResponse.run(ctx({ events: [{ ...inv, attendees: [me(), other()] }] }))).toEqual([]);
    expect(needsResponse.run(ctx({ events: [{ ...inv, cancelled: true }, { ...inv, id: 'p', personal: true }] }))).toEqual([]);
  });
});

describe('unprepared_meeting', () => {
  const ext = ev('u', 'Renewal call', la(16, 9), la(16, 10), { attendees: [me(), other('rachel@redwood.com', 'Rachel Kim')] });
  it('flags an outside meeting with no description or attachments', () => {
    const r = unpreparedMeeting.run(ctx({ events: [ext], people }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ needs_them: 'fyi', action: { label: 'Draft agenda', kind: 'draft' }, stakes: 'matters' });
    sane(r);
  });
  it('skips internal meetings, described ones, ones with files, and ones past 24 hours', () => {
    expect(unpreparedMeeting.run(ctx({ events: [ev('i', 'Standup', la(16, 9), la(16, 10))] }))).toEqual([]);
    expect(unpreparedMeeting.run(ctx({ events: [{ ...ext, description: 'Agenda: terms' }] }))).toEqual([]);
    expect(unpreparedMeeting.run(ctx({ events: [{ ...ext, attachments: ['deck.pdf'] }] }))).toEqual([]);
    expect(unpreparedMeeting.run(ctx({ events: [{ ...ext, start: la(17, 14), end: la(17, 15) }] }))).toEqual([]);
  });
  it('never reports an event you made and are alone in', () => {
    expect(unpreparedMeeting.run(ctx({ events: [{ ...ext, attendees: [me()], by_self: true }] }))).toEqual([]);
  });
});

describe('heavy_day', () => {
  const day = (n: number, start = 9, len = 1.5) => Array.from({ length: n }, (_, i) => ev(`h${i}`, `Meeting ${i + 1}`, la(16, start) + i * 2 * H, la(16, start) + i * 2 * H + len * H));
  it('flags tomorrow with six or more hours of meetings', () => {
    const r = heavyDay.run(ctx({ events: day(4, 9, 1.5) }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ stakes: 'routine', needs_them: 'fyi', key: 'heavy_day:2026-12-16' });
    sane(r);
  });
  it('flags four back to back meetings', () => {
    const b2b = Array.from({ length: 4 }, (_, i) => ev(`b${i}`, `Block ${i}`, la(16, 9) + i * H, la(16, 10) + i * H));
    const r = heavyDay.run(ctx({ events: b2b }));
    expect(r[0]!.line).toContain('4 meetings back to back');
  });
  it('is quiet on a light day, and uses today before work', () => {
    expect(heavyDay.run(ctx({ events: day(2) }))).toEqual([]);
    const early = la(16, 6);
    const r = heavyDay.run(ctx({ now: early, events: day(4, 9, 1.5) }));
    expect(r[0]!.line.startsWith('Today')).toBe(true);
  });
  it('is one per day and skips a weekend', () => {
    const fri = la(18, 12);
    const sat = Array.from({ length: 4 }, (_, i) => ev(`s${i}`, `Sat ${i}`, la(19, 9) + i * 2 * H, la(19, 9) + i * 2 * H + 1.5 * H));
    expect(heavyDay.run(ctx({ now: fri, events: sat }))).toEqual([]);
  });
});

describe('waiting_on_you', () => {
  it('flags a direct thread that has waited two working days, with stakes from the sender', () => {
    const r = waitingOnYou.run(ctx({ threads: [thread('t1'), thread('t2', { last_from: 'sam@lumengrid.com' })], people }));
    expect(r).toHaveLength(2);
    const t1 = r.find((i) => i.key === 'waiting_on_you:t1')!;
    expect(t1).toMatchObject({ stakes: 'matters', needs_them: 'their_call', action: { label: 'Draft reply', kind: 'draft' } });
    expect(r.find((i) => i.key === 'waiting_on_you:t2')!.stakes).toBe('routine');
    sane(r);
  });
  it('skips bulk, not to you, from you, and too recent', () => {
    const list = [thread('b', { bulk: true }), thread('c', { to_self: false }), thread('d', { last_from_self: true, last_from: SELF }), thread('e', { last_at: la(15, 8) })];
    expect(waitingOnYou.run(ctx({ threads: list, people }))).toEqual([]);
  });
  it('does not count weekends', () => {
    // Friday 4pm; on Sunday and on Monday morning that is still under two working days.
    const t = thread('w', { last_at: la(11, 16) });
    expect(workingDays(t, la(13, 12))).toEqual([]);
    expect(workingDays(t, la(14, 9))).toEqual([]);
    expect(workingDays(t, la(15, 9))).toHaveLength(1);
  });
  it('key is stable across runs', () => {
    const t = thread('s');
    expect(waitingOnYou.run(ctx({ threads: [t] }))[0]!.key).toBe(waitingOnYou.run(ctx({ threads: [t], now: NOW + 5 * H }))[0]!.key);
  });
});
function workingDays(t: ThreadSummary, now: number) { return waitingOnYou.run(ctx({ now, threads: [t], people })); }

describe('waiting_on_them', () => {
  const mine = (id: string, o: Partial<ThreadSummary> = {}) => thread(id, { last_from: SELF, last_from_self: true, last_at: la(10, 9), ...o });
  it('flags a sent thread with no reply for three working days', () => {
    const r = waitingOnThem.run(ctx({ threads: [mine('n1')], people }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ needs_them: 'fyi', action: { label: 'Draft nudge', kind: 'draft' }, key: 'waiting_on_them:n1' });
    sane(r);
  });
  it('skips bulk, no other participant, too recent, and weekend days', () => {
    expect(waitingOnThem.run(ctx({ threads: [mine('b', { bulk: true })], people }))).toEqual([]);
    expect(waitingOnThem.run(ctx({ threads: [mine('c', { participants: [SELF] })], people }))).toEqual([]);
    expect(waitingOnThem.run(ctx({ threads: [mine('d', { last_at: la(14, 9) })], people }))).toEqual([]);
    // Thursday 9am to Sunday: Friday is the only working day.
    expect(waitingOnThem.run(ctx({ now: la(13, 12), threads: [mine('e', { last_at: la(10, 9) })], people }))).toEqual([]);
    expect(waitingOnThem.run(ctx({ now: la(14, 12), threads: [mine('f', { last_at: la(11, 9) })], people }))).toEqual([]);
  });
});

describe('first week', () => {
  const meet = (id: string, with_: [string, string][], day = 16) =>
    ev(id, `Sync ${id}`, la(day, 9), la(day, 10), { attendees: [me(), ...with_.map(([e, n]) => other(e, n))] });
  const P: [string, string] = ['priya@lumengrid.com', 'Priya Nair'];
  const M: [string, string] = ['marcus@lumengrid.com', 'Marcus Webb'];
  const D: [string, string] = ['dana@lumengrid.com', 'Dana Cole'];
  const events = [meet('1', [P, M]), meet('2', [P, D], 17), meet('3', [P, M, D], 18), meet('4', [P], 9), meet('5', [M], 8), meet('6', [D], 7)];

  it('org_sketch names the people met most, by first name', () => {
    const r = orgSketch.run(ctx({ events }));
    expect(r).toHaveLength(1);
    expect(r[0]!.line).toBe('You meet Priya, Dana and Marcus most these two weeks.');
    expect(r[0]!.sources[0]!.label).toBe('Priya Nair, 4 meetings');
    expect(r[0]).toMatchObject({ sure: 'likely', key: 'org_sketch' });
    sane(r);
  });
  it('org_sketch ignores declined, personal and solo events, and says nothing without data', () => {
    expect(orgSketch.run(ctx())).toEqual([]);
    expect(orgSketch.run(ctx({ events: events.map((e) => ({ ...e, personal: true })) }))).toEqual([]);
    expect(orgSketch.run(ctx({ events: events.map((e) => ({ ...e, attendees: [me()] })) }))).toEqual([]);
  });
  it('map_gaps counts people in 3 or more meetings who are unplaced or unknown', () => {
    const known: Person[] = [{ id: 'x', name: 'Priya Nair', email: P[0], role: 'report' }, { id: 'y', name: 'Dana Cole', email: D[0], role: 'unknown' }];
    const r = mapGaps.run(ctx({ events, people: known }));
    expect(r).toHaveLength(1);
    expect(r[0]!.line).toBe('2 people in your meetings are not on your map yet: Dana and Marcus.');
    expect(r[0]!.action).toEqual({ label: 'Place them', kind: 'confirm' });
    sane(r);
  });
  it('map_gaps is quiet when everyone is placed or seen fewer than 3 times', () => {
    const all: Person[] = [P, M, D].map(([email, name], i) => ({ id: `k${i}`, name, email, role: 'peer' as const }));
    expect(mapGaps.run(ctx({ events, people: all }))).toEqual([]);
    expect(mapGaps.run(ctx({ events: events.slice(0, 2) }))).toEqual([]);
  });
  it('unlockQueue lists what is not connected, and its detector pushes nothing', () => {
    expect(unlockQueue([]).map((u) => u.source)).toEqual(['mail', 'slack', 'drive']);
    expect(unlockQueue(['mail', 'drive']).map((u) => u.source)).toEqual(['slack']);
    expect(unlockQueue(['mail', 'slack', 'drive'])).toEqual([]);
    expect(unlockQueueDetector.run(ctx())).toEqual([]);
  });
});

describe('every detector', () => {
  it('has an id, one plain sentence, and is exported by default', () => {
    expect(DEFAULT_DETECTORS.length).toBe(9);
    for (const d of DEFAULT_DETECTORS) { expect(d.id).toMatch(/^[a-z_]+$/); expect(d.about.endsWith('.')).toBe(true); expect(d.about).not.toMatch(/[–—]/); }
  });
  it('caps a long title inside the line limit', () => {
    const long = 'Quarterly planning review for the whole of the northern region and partners';
    const r = collisions.run(ctx({ events: [ev('a', long, la(16, 14), la(16, 15)), ev('b', long + ' two', la(16, 14), la(16, 15))] }));
    sane(r);
  });
});

describe('integration with the mind', () => {
  it('says each finding once across two scans', async () => {
    const events = [
      ev('a', 'Board prep', la(16, 14), la(16, 15)),
      ev('b', 'Pricing review', la(16, 14, 30), la(16, 15, 30)),
      ev('i', 'Roadmap sync', la(16, 9), la(16, 10), { attendees: [me('needsAction'), other()] }),
    ];
    const threads: SimThread[] = [{ thread_id: 't1', subject: 'Renewal terms', participants: [SELF, 'rachel@redwood.com'], read: false, first_at: la(11, 9), last_at: la(11, 9), last_from: 'rachel@redwood.com', to_self: true, message_count: 1, self_replied_at: null, other_replies: [] }];
    const host = createSimHost({ now: NOW, self: SELF, people, events, threads });
    const mind = createMind(host.ports, { principal: { name: 'Alex Rivera', role: 'COO', email: SELF }, tz: TZ, detectors: DEFAULT_DETECTORS });
    const first = await mind.scan();
    expect(first.length).toBeGreaterThan(0);
    expect(Object.keys(host.board().items).length).toBeGreaterThan(0);
    const after = JSON.stringify(Object.keys(host.board().items).sort());
    const txns = host.txns.length;
    host.clock.advance(60_000);
    await mind.scan();
    expect(JSON.stringify(Object.keys(host.board().items).sort())).toBe(after);
    expect(host.txns.length).toBe(txns);
  });
});
