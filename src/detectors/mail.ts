/**
 * Mail detectors: threads waiting on the principal and threads the principal is waiting on.
 * They see only subject, participants and times, never message text. Weekends do not count as waiting.
 */
import type { Insight, Person, ThreadSummary } from '../types/world.js';
import type { Detector, DetectorContext } from './types.js';
import { DAY, local } from '../util/time.js';
import { shortTitle, tidyLine, whenLabel } from './calendar.js';

/** Working days (Monday to Friday) that began after `from`, up to and including the day of `now`. */
export function workingDaysSince(from: number, now: number, tz: string): number {
  const last = local(now, tz).date;
  let n = 0;
  for (let k = 1; k < 60; k++) {
    const l = local(from + k * DAY, tz);
    if (l.date > last) break;
    if (l.weekday !== 'Saturday' && l.weekday !== 'Sunday') n++;
  }
  return n;
}

const lc = (s: string) => s.toLowerCase();
const personFor = (ctx: DetectorContext, email: string): Person | undefined => ctx.people.find((p) => p.email && lc(p.email) === lc(email));
const nameOf = (ctx: DetectorContext, email: string): string => {
  const p = personFor(ctx, email);
  if (p) return p.name;
  const user = email.split('@')[0] ?? email;
  return user.split(/[._-]+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ') || email;
};
const subjectOf = (t: ThreadSummary) => shortTitle(t.subject.replace(/^((re|fwd?):\s*)+/i, '').trim() || 'No subject');

export const waitingOnYou: Detector = {
  id: 'waiting_on_you',
  about: 'Finds threads where someone wrote to you and has waited two or more working days.',
  run(ctx) {
    const { now, tz } = ctx;
    const out: Insight[] = [];
    for (const t of [...ctx.threads].sort((a, b) => a.last_at - b.last_at)) {
      if (t.last_from_self || lc(t.last_from) === lc(ctx.self) || !t.to_self || t.bulk) continue;
      if (workingDaysSince(t.last_at, now, tz) < 2) continue;
      const role = personFor(ctx, t.last_from)?.role ?? 'unknown';
      if (role === 'self') continue;
      const who = nameOf(ctx, t.last_from);
      out.push({
        detector: 'waiting_on_you', key: `waiting_on_you:${t.thread_id}`,
        line: tidyLine(`${who} is waiting on you about ${subjectOf(t)}, since ${whenLabel(t.last_at, now, tz)}.`),
        sources: [{ kind: 'mail', id: t.thread_id, label: `${subjectOf(t)}, ${who}, ${whenLabel(t.last_at, now, tz)}`, at: t.last_at }],
        sure: 'likely', stakes: role === 'board' || role === 'customer' || role === 'investor' ? 'matters' : 'routine',
        needs_them: 'their_call', deadline: null, action: { label: 'Draft reply', kind: 'draft' }, model: 'none',
      });
    }
    return out;
  },
};

export const waitingOnThem: Detector = {
  id: 'waiting_on_them',
  about: 'Finds threads where you wrote last and have heard nothing for three or more working days.',
  run(ctx) {
    const { now, tz } = ctx;
    const out: Insight[] = [];
    for (const t of [...ctx.threads].sort((a, b) => a.last_at - b.last_at)) {
      if (!t.last_from_self || t.bulk) continue;
      const others = t.participants.filter((p) => lc(p) !== lc(ctx.self));
      if (!others.length) continue;
      if (workingDaysSince(t.last_at, now, tz) < 3) continue;
      const names = others.slice(0, 2).map((e) => nameOf(ctx, e));
      const who = names.join(' and ');
      out.push({
        detector: 'waiting_on_them', key: `waiting_on_them:${t.thread_id}`,
        line: tidyLine(`No reply from ${who} on ${subjectOf(t)}, which you sent ${whenLabel(t.last_at, now, tz)}.`),
        sources: [{ kind: 'mail', id: t.thread_id, label: `${subjectOf(t)}, ${who}, ${whenLabel(t.last_at, now, tz)}`, at: t.last_at }],
        sure: 'likely', stakes: 'routine', needs_them: 'fyi', deadline: null, action: { label: 'Draft nudge', kind: 'draft' }, model: 'none',
      });
    }
    return out;
  },
};
