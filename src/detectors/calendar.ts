/**
 * Calendar detectors: collisions, unanswered invites, meetings with outside guests and no agenda,
 * and days packed with meetings. No model. Personal, cancelled, declined and all-day entries are
 * never read. An event only the principal is in is a reminder, so it never gets an insight.
 */
import type { CalEvent, Insight, Person, Response } from '../types/world.js';
import type { SourceRef } from '../types/board.js';
import type { Detector, DetectorContext } from './types.js';
import { attending, isMeeting } from '../situation/build.js';
import { DAY, HOUR, MIN, clock12, dayLabel, hm, local, overlaps } from '../util/time.js';
import { truncateWords } from '../util/text.js';

/** Keep a line inside the 25 word cap and free of dashes the style forbids. */
export const tidyLine = (s: string): string => truncateWords(s.replace(/[–—]/g, '-'), 25);
/** An event title short enough to sit inside a line. */
export const shortTitle = (t: string): string => truncateWords(t.replace(/[–—]/g, '-'), 6).replace(/\.$/, '');
/** "tomorrow 2:00 pm", "Mon 9:00 am". */
export const whenLabel = (at: number, now: number, tz: string): string => `${dayLabel(at, now, tz)} ${clock12(at, tz)}`;

const selfOf = (e: CalEvent) => e.attendees.find((a) => a.self);
const response = (e: CalEvent): Response | undefined => selfOf(e)?.response;
const domain = (email: string) => email.split('@')[1]?.toLowerCase() ?? '';

const calSource = (e: CalEvent, now: number, tz: string): SourceRef =>
  ({ kind: 'calendar', id: e.id, label: `${shortTitle(e.title)}, ${whenLabel(e.start, now, tz)}`, at: e.start });

/** Timed, not cancelled, not personal, not declined, and a meeting or a focus block. */
const collidable = (e: CalEvent) =>
  attending(e) && !e.all_day && (e.kind === 'focus' ? true : isMeeting(e));

const byStart = (a: CalEvent, b: CalEvent) => a.start - b.start || a.id.localeCompare(b.id);

export const collisions: Detector = {
  id: 'collisions',
  about: 'Finds two events you are attending that overlap in the next 7 days.',
  run(ctx) {
    const { now, tz } = ctx;
    const live = ctx.events.filter((e) => collidable(e) && e.end > now && e.start < now + 7 * DAY).sort(byStart);
    const out: Insight[] = [];
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const a = live[i]!, b = live[j]!;
        if (b.start >= a.end) break;
        if (!overlaps(a, b)) continue;
        const aFocus = a.kind === 'focus', bFocus = b.kind === 'focus';
        if (aFocus && bFocus) continue;
        const [first, second] = a.start <= b.start ? [a, b] : [b, a];
        const at = whenLabel(second.start, now, tz);
        const ids = [a.id, b.id].sort();
        const base = { detector: 'collisions', key: `collision:${ids[0]}:${ids[1]}`, deadline: first.start, model: 'none' as const,
          sources: [calSource(first, now, tz), calSource(second, now, tz)] };
        if (aFocus || bFocus) {
          const meeting = aFocus ? b : a;
          out.push({ ...base, line: tidyLine(`${shortTitle(meeting.title)} lands on your focus block ${at}.`), sure: 'sure', stakes: 'routine', needs_them: 'fyi' });
          continue;
        }
        const soft = (e: CalEvent) => { const r = response(e); return r === 'tentative' || r === 'needsAction'; };
        if (soft(a) || soft(b)) {
          out.push({ ...base, line: tidyLine(`${shortTitle(first.title)} overlaps ${shortTitle(second.title)} ${at}. One of them is not confirmed.`), sure: 'likely', stakes: 'routine', needs_them: 'fyi' });
          continue;
        }
        out.push({ ...base, line: tidyLine(`${shortTitle(first.title)} and ${shortTitle(second.title)} overlap ${at}.`), sure: 'sure', stakes: 'matters', needs_them: 'their_call' });
      }
    }
    return out;
  },
};

export const needsResponse: Detector = {
  id: 'needs_response',
  about: 'Finds invites you have not answered that start within 48 hours.',
  run(ctx) {
    const { now, tz } = ctx;
    return ctx.events
      .filter((e) => isMeeting(e) && response(e) === 'needsAction' && e.start > now && e.start <= now + 48 * HOUR)
      .sort(byStart)
      .map((e): Insight => ({
        detector: 'needs_response', key: `needs_response:${e.id}`, line: tidyLine(`${shortTitle(e.title)} ${whenLabel(e.start, now, tz)} still needs your answer.`),
        sources: [calSource(e, now, tz)], sure: 'sure', stakes: 'routine', needs_them: 'their_call', deadline: e.start, model: 'none',
      }));
  },
};

const OUTSIDE_STAKES: Person['role'][] = ['board', 'customer', 'investor'];

export const unpreparedMeeting: Detector = {
  id: 'unprepared_meeting',
  about: 'Finds meetings with outside guests in the next 24 hours that have no agenda or attachments.',
  run(ctx) {
    const { now, tz, self } = ctx;
    const mine = domain(self);
    return ctx.events
      .filter((e) => isMeeting(e) && e.start > now && e.start <= now + DAY
        && e.attendees.some((a) => !a.self && domain(a.email) !== mine)
        && !(e.description ?? '').trim() && !(e.attachments?.length))
      .sort(byStart)
      .map((e): Insight => {
        const important = e.attendees.some((a) => !a.self && domain(a.email) !== mine
          && OUTSIDE_STAKES.includes(ctx.people.find((p) => p.email?.toLowerCase() === a.email.toLowerCase())?.role ?? 'unknown'));
        return {
          detector: 'unprepared_meeting', key: `unprepared:${e.id}`,
          line: tidyLine(`${shortTitle(e.title)} ${whenLabel(e.start, now, tz)} has outside guests and no agenda.`),
          sources: [calSource(e, now, tz)], sure: 'sure', stakes: important ? 'matters' : 'routine', needs_them: 'fyi', deadline: e.start,
          action: { label: 'Draft agenda', kind: 'draft' }, model: 'none',
        };
      });
  },
};

export const heavyDay: Detector = {
  id: 'heavy_day',
  about: 'Finds a day with six or more hours of meetings, or four or more back to back.',
  run(ctx: DetectorContext) {
    const { now, tz } = ctx;
    const l = local(now, tz);
    const weekday = l.weekday !== 'Saturday' && l.weekday !== 'Sunday';
    const target = weekday && l.minutes < hm(ctx.working_hours[0]) ? l.date : local(now + DAY, tz).date;
    const day = ctx.events.filter((e) => isMeeting(e) && local(e.start, tz).date === target && e.end > now).sort(byStart);
    if (!day.length) return [];
    const tl = local(day[0]!.start, tz);
    if (tl.weekday === 'Saturday' || tl.weekday === 'Sunday') return [];
    // Merge overlaps so a double booking is not counted twice.
    let covered = 0, runEnd = -Infinity, runStart = 0;
    for (const e of day) {
      if (e.start > runEnd) { covered += runEnd - runStart > 0 ? runEnd - runStart : 0; runStart = e.start; runEnd = e.end; }
      else runEnd = Math.max(runEnd, e.end);
    }
    covered += runEnd - runStart;
    let chain = 1, best = 1, chainStart = day[0]!;
    let bestStart = chainStart, end = day[0]!.end;
    for (const e of day.slice(1)) {
      if (e.start - end <= 5 * MIN) { chain++; end = Math.max(end, e.end); } else { chain = 1; chainStart = e; end = e.end; }
      if (chain > best) { best = chain; bestStart = chainStart; }
    }
    const heavy = covered >= 6 * HOUR;
    if (!heavy && best < 4) return [];
    const when = dayLabel(day[0]!.start, now, tz);
    const Day = when[0]!.toUpperCase() + when.slice(1);
    const last = day.reduce((m, e) => Math.max(m, e.end), 0);
    const line = best >= 4 && !heavy
      ? `${Day} has ${best} meetings back to back from ${clock12(bestStart.start, tz)}.`
      : `${Day} has ${day.length} meetings, from ${clock12(day[0]!.start, tz)} to ${clock12(last, tz)}.`;
    return [{
      detector: 'heavy_day', key: `heavy_day:${target}`, line: tidyLine(line),
      sources: day.slice(0, 4).map((e) => calSource(e, now, tz)), sure: 'sure', stakes: 'routine', needs_them: 'fyi', deadline: day[0]!.start, model: 'none',
    }];
  },
};
