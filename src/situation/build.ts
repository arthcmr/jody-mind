/**
 * The situation: the present moment, built by code before any model runs.
 * COMMON_SENSE_SPEC section 2. A pure function of its input.
 */
import { isJodys, type BoardSnapshot, type Item, type Rect } from '../types/board.js';
import type { DayKind, DayPart, EventRef, Situation, SituationInput } from '../types/judge.js';
import type { CalEvent } from '../types/world.js';
import { DAY, MIN, hm, local, nextLocalTime } from '../util/time.js';

const STERILE = /\b(board meeting|board of directors|investor pitch|pitch to|all[- ]hands|offsite)\b/i;
const BOARD_WEEK = /\bboard (meeting|prep|deck)\b/i;

const self = (e: CalEvent) => e.attendees.find((a) => a.self);
export const attending = (e: CalEvent): boolean =>
  !e.cancelled && !e.personal && self(e)?.response !== 'declined';
/** A real meeting: timed, with someone else in it. All-day entries are markers, one-person entries are reminders. */
export const isMeeting = (e: CalEvent): boolean =>
  attending(e) && !e.all_day && e.kind !== 'focus' && e.kind !== 'out_of_office' && e.kind !== 'working_location'
  && e.attendees.filter((a) => !a.self).length > 0;

const domain = (email: string) => email.split('@')[1] ?? '';
export const isExternal = (e: CalEvent, selfEmail: string): boolean =>
  e.attendees.some((a) => !a.self && domain(a.email) !== domain(selfEmail));

const ref = (e: CalEvent, selfEmail: string): EventRef =>
  ({ id: e.id, title: e.title, start: e.start, end: e.end, external: isExternal(e, selfEmail) });

const inRect = (i: Item, v: Rect) => i.x < v.x + v.w && i.x + i.w > v.x && i.y < v.y + v.h && i.y + i.h > v.y;

export function boardReading(board: BoardSnapshot): { in_view: string[]; jody_in_view: number; needs_you: number; open_questions: number } {
  const items = Object.values(board.items).filter((i) => !i.hidden);
  const view = board.view;
  const inView = view ? items.filter((i) => inRect(i, view)) : [];
  const live = items.filter((i) => isJodys(i) && !(i.data as { faded?: boolean }).faded);
  const openQ = live.filter((i) => {
    const q = (i.data as { question?: { answered?: unknown } }).question;
    return i.type === 'sticker' && q && q.answered == null;
  }).length;
  const needs = live.filter((i) => (i.data as { stage?: string }).stage === 'needs' || (i.data as { stage?: string }).stage === 'review').length + openQ;
  return { in_view: inView.map((i) => i.id), jody_in_view: inView.filter(isJodys).length, needs_you: needs, open_questions: openQ };
}

export function buildSituation(input: SituationInput): Situation {
  const { now, tz, principal } = input;
  const l = local(now, tz);
  const hours = principal.working_hours ?? (['08:00', '18:00'] as [string, string]);
  const [startM, endM] = [hm(hours[0]), hm(hours[1])];
  const events = input.events.filter(attending).sort((a, b) => a.start - b.start);

  const ooo = events.some((e) => e.kind === 'out_of_office' && e.start <= now && now < e.end);
  const weekend = l.weekday === 'Saturday' || l.weekday === 'Sunday';
  const holiday = (input.holidays ?? []).includes(l.date);
  const day_kind: DayKind = ooo ? 'out_of_office' : holiday ? 'holiday' : weekend ? 'weekend' : 'workday';
  const part: DayPart =
    l.minutes < Math.min(startM, 5 * 60) ? 'night'
    : l.minutes < startM ? 'before_work'
    : l.minutes < 11 * 60 + 30 ? 'morning'
    : l.minutes < 13 * 60 + 30 ? 'midday'
    : l.minutes < endM ? 'afternoon'
    : l.minutes < 22 * 60 ? 'evening' : 'night';
  const working = day_kind === 'workday' && l.minutes >= startM && l.minutes < endM;

  const meetings = events.filter(isMeeting);
  const current = meetings.find((e) => e.start <= now && now < e.end) ?? null;
  const next = meetings.find((e) => e.start > now) ?? null;
  const ended = [...meetings].reverse().find((e) => e.end <= now && now - e.end <= 10 * MIN) ?? null;
  const focus = events.some((e) => e.kind === 'focus' && e.start <= now && now < e.end);
  const sterile = !!current && STERILE.test(current.title);
  const back_to_back = !!current && !!next && next.start - current.end <= 5 * MIN;
  const weekEvents = input.events.filter((e) => Math.abs(e.start - now) < 4 * DAY && attending(e));
  const week_kind = weekEvents.some((e) => BOARD_WEEK.test(e.title)) ? 'board_week'
    : weekEvents.some((e) => /\boffsite\b/i.test(e.title)) ? 'offsite'
    : weekEvents.some((e) => /\blaunch\b/i.test(e.title)) ? 'launch' : 'normal';

  const a = input.attention;
  const away = Math.max(0, Math.round((now - a.last_seen_at) / MIN));
  // A breakpoint: a meeting just ended, or the tab just came to the front after 15 minutes or more away.
  const justOpened = a.tab_in_front && a.front_since != null && now - a.front_since <= 2 * MIN && a.front_since - a.last_seen_at >= 15 * MIN;
  const breakpoint = !current && !focus && (!!ended || justOpened || (a.tab_in_front && away >= 15));

  const br = boardReading(input.board);
  const reachableNow = working && !current && !focus && !a.meeting_tab_in_front;
  const skipDay = (d: { weekday: string; date: string }) =>
    d.weekday === 'Saturday' || d.weekday === 'Sunday' || (input.holidays ?? []).includes(d.date);
  const next_brief_at = nextLocalTime(now, tz, principal.brief_at ?? '07:30', skipDay);
  let next_reachable: Situation['next_reachable'];
  if (reachableNow) next_reachable = { at: now, kind: 'now' };
  else if (working) {
    // In a meeting or a focus block during the day: the next breakpoint is when it ends.
    const busyUntil = Math.max(current?.end ?? 0, ...events.filter((e) => e.kind === 'focus' && e.start <= now && now < e.end).map((e) => e.end), now + MIN);
    next_reachable = { at: busyUntil, kind: 'breakpoint' };
  } else next_reachable = { at: next_brief_at, kind: 'brief' };

  return {
    now: { at: now, tz, local: `${l.date} ${String(l.hh).padStart(2, '0')}:${String(l.mm).padStart(2, '0')}`, weekday: l.weekday, day_kind, working_hours: hours, part, working },
    calendar: {
      in_meeting: current ? ref(current, principal.email) : null,
      next: next ? ref(next, principal.email) : null,
      minutes_to_next: next ? Math.round((next.start - now) / MIN) : null,
      just_ended: ended ? ref(ended, principal.email) : null,
      back_to_back, focus_block: focus, sterile, week_kind,
    },
    attention: {
      tab_in_front: a.tab_in_front, minutes_since_last_seen: away, typing_to_jody: a.typing_to_jody,
      meeting_tab_in_front: a.meeting_tab_in_front, breakpoint, looking_at: a.tab_in_front ? br.in_view : [],
    },
    board: { jody_items_in_view: br.jody_in_view, needs_you: br.needs_you, open_questions: br.open_questions, last_outputs: input.last_outputs.slice(-5) },
    budgets: {
      nudges_today: input.counters.nudges_today,
      minutes_since_nudge: input.counters.last_nudge_at == null ? null : Math.round((now - input.counters.last_nudge_at) / MIN),
      questions_today: input.counters.questions_today, reactions_today: input.counters.reactions_today,
    },
    principal: { name: principal.name, role: principal.role, style: principal.style ?? { preferred_length: 0.3, list_tolerance: 0.3, explanation_appetite: 0.5 } },
    access: input.access,
    next_reachable,
    next_brief_at,
  };
}

/** A few lines for the prompt. Stable wording so the prefix before it stays cached. */
export function describeSituation(s: Situation): string {
  const c = s.calendar;
  const lines = [
    `Now: ${s.now.weekday} ${s.now.local} (${s.now.tz}), ${s.now.part.replace('_', ' ')}, ${s.now.day_kind}${s.now.working ? '' : ', outside working hours'}.`,
    c.in_meeting ? `In a meeting: ${c.in_meeting.title}${c.sterile ? ' (do not interrupt)' : ''}.` : c.focus_block ? 'In a focus block.' : 'Not in a meeting.',
    c.next ? `Next: ${c.next.title} in ${c.minutes_to_next} minutes.` : 'Nothing else on the calendar today.',
    `Week: ${c.week_kind.replace('_', ' ')}.`,
    `Board: ${s.board.needs_you} waiting on them, ${s.board.open_questions} open questions.`,
    `Today so far: ${s.budgets.nudges_today} nudges, ${s.budgets.questions_today} questions.`,
    s.access.missing.length ? `Not connected: ${s.access.missing.join(', ')}. Say so rather than guess.` : '',
  ];
  return lines.filter(Boolean).join('\n');
}
