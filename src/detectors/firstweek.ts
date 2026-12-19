/**
 * First week detectors: a sketch of who the person meets, the people missing from the map, and
 * the queue of what each unconnected source would add. FIRST_WEEK_PLAN.md. Counts are counted,
 * never estimated.
 */
import type { CalEvent, Insight, Person } from '../types/world.js';
import type { Detector, DetectorContext } from './types.js';
import { isMeeting } from '../situation/build.js';
import { DAY } from '../util/time.js';
import { tidyLine } from './calendar.js';

/** Meetings bigger than this are all-hands, not working relationships. */
const MAX_GUESTS = 8;

interface Seen { email: string; name: string; meetings: number }

/** Everyone but the principal who sat in a real meeting in the 14 days either side of now. */
function meetingPeople(ctx: DetectorContext): Seen[] {
  const seen = new Map<string, Seen>();
  const meetings = ctx.events.filter((e: CalEvent) => isMeeting(e) && e.start >= ctx.now - 14 * DAY && e.start <= ctx.now + 14 * DAY && e.attendees.length <= MAX_GUESTS);
  for (const e of meetings) {
    const once = new Set<string>();
    for (const a of e.attendees) {
      const email = a.email.toLowerCase();
      if (a.self || email === ctx.self.toLowerCase() || a.response === 'declined' || once.has(email)) continue;
      once.add(email);
      const known = ctx.people.find((p) => p.email?.toLowerCase() === email);
      const name = known?.name ?? a.name ?? (email.split('@')[0] ?? email).split(/[._-]+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');
      const cur = seen.get(email);
      if (cur) cur.meetings++; else seen.set(email, { email, name, meetings: 1 });
    }
  }
  return [...seen.values()].sort((a, b) => b.meetings - a.meetings || a.name.localeCompare(b.name));
}

const first = (name: string) => name.split(/\s+/)[0] ?? name;
const joinNames = (names: string[]) => names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

export const orgSketch: Detector = {
  id: 'org_sketch',
  about: 'Names the people you meet most across the last and next two weeks.',
  run(ctx) {
    const top = meetingPeople(ctx).filter((p) => p.meetings >= 2).slice(0, 3);
    if (!top.length) return [];
    return [{
      detector: 'org_sketch', key: 'org_sketch',
      line: tidyLine(`You meet ${joinNames(top.map((p) => first(p.name)))} most these two weeks.`),
      sources: top.map((p) => ({ kind: 'org_map' as const, id: p.email, label: `${p.name}, ${p.meetings} meetings` })),
      sure: 'likely', stakes: 'routine', needs_them: 'fyi', deadline: null, model: 'none',
    } satisfies Insight];
  },
};

export const mapGaps: Detector = {
  id: 'map_gaps',
  about: 'Finds people in three or more of your meetings who are not placed on your map.',
  run(ctx) {
    const gaps = meetingPeople(ctx).filter((p) => {
      if (p.meetings < 3) return false;
      const known: Person | undefined = ctx.people.find((x) => x.email?.toLowerCase() === p.email);
      return !known || known.role === 'unknown';
    });
    if (!gaps.length) return [];
    const names = gaps.slice(0, 3).map((p) => first(p.name));
    const count = gaps.length;
    return [{
      detector: 'map_gaps', key: 'map_gaps',
      line: tidyLine(`${count} ${count === 1 ? 'person' : 'people'} in your meetings ${count === 1 ? 'is' : 'are'} not on your map yet: ${joinNames(names)}.`),
      sources: gaps.slice(0, 3).map((p) => ({ kind: 'org_map' as const, id: p.email, label: `${p.name}, ${p.meetings} meetings` })),
      sure: 'sure', stakes: 'routine', needs_them: 'their_call', deadline: null, action: { label: 'Place them', kind: 'confirm' }, model: 'none',
    } satisfies Insight];
  },
};

const UNLOCKS: { source: string; unlocks: string }[] = [
  { source: 'mail', unlocks: 'Replies you owe and threads gone quiet.' },
  { source: 'slack', unlocks: 'Mentions and direct messages that need you.' },
  { source: 'drive', unlocks: 'The documents behind your meetings, for prep.' },
];

/** What each source not yet connected would add. Shown by the host, never pushed. */
export function unlockQueue(connected: string[]): { source: string; unlocks: string }[] {
  const have = new Set(connected.map((c) => c.toLowerCase()));
  return UNLOCKS.filter((u) => !have.has(u.source)).map((u) => ({ ...u }));
}

export const unlockQueueDetector: Detector = {
  id: 'unlock_queue',
  about: 'Keeps the list of what each unconnected source would add. It never pushes anything.',
  run: () => [],
};
