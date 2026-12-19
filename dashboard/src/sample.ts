/** Builds real Situations for the judgment explorer and the request preview, with the library's own function. */
import { buildSituation, HOUR, MIN, nextLocalTime } from '../../src/index.js';
import type { CalEvent, Situation, Stakes } from '../../src/index.js';

export const TZ = 'America/Los_Angeles';
export const SELF = 'alex@lumengrid.com';
/** Tuesday 15 December 2026, 10:00 in Los Angeles. */
export const TUE_10 = Date.UTC(2026, 11, 15, 18, 0);

export type Moment = 'desk' | 'meeting' | 'board' | 'focus' | 'evening' | 'weekend';
export const MOMENTS: { value: Moment; text: string }[] = [
  { value: 'desk', text: 'At the desk' }, { value: 'meeting', text: 'In a meeting' }, { value: 'board', text: 'In a board meeting' },
  { value: 'focus', text: 'In a focus block' }, { value: 'evening', text: 'Evening' }, { value: 'weekend', text: 'Weekend' },
];
export type Deadline = 'none' | '30min' | 'today5' | 'week';
export const DEADLINES: { value: Deadline; text: string }[] = [
  { value: 'none', text: 'None' }, { value: '30min', text: 'In 30 minutes' }, { value: 'today5', text: 'Today 5 pm' }, { value: 'week', text: 'This week' },
];

export const nowFor = (m: Moment): number => {
  switch (m) {
    case 'evening': return Date.UTC(2026, 11, 16, 3, 30); // Tue 19:30 PT
    case 'weekend': return Date.UTC(2026, 11, 19, 19, 0); // Sat 11:00 PT
    case 'meeting': return TUE_10 + 15 * MIN;
    case 'board': return TUE_10 + 15 * MIN;
    default: return TUE_10;
  }
};

const att = (email: string, self = false): CalEvent['attendees'][number] => ({ email, response: 'accepted', ...(self ? { self: true } : {}) });

export function eventsFor(m: Moment, now: number): CalEvent[] {
  const mk = (id: string, title: string, start: number, end: number, others: string[], extra: Partial<CalEvent> = {}): CalEvent =>
    ({ id, title, start, end, attendees: [att(SELF, true), ...others.map((o) => att(o))], ...extra });
  switch (m) {
    case 'meeting': return [mk('ev-m', 'Staff sync', TUE_10, TUE_10 + HOUR, ['marcus@lumengrid.com', 'priya@lumengrid.com'])];
    case 'board': return [mk('ev-b', 'Board meeting', TUE_10, TUE_10 + HOUR, ['elena@vossadvisory.com'])];
    case 'focus': return [mk('ev-f', 'Focus block', now - 10 * MIN, now + 50 * MIN, [], { kind: 'focus' })];
    default: return [];
  }
}

export interface SituationParams { moment: Moment; nudges: number; needsYou?: number }

export function situationFor(p: SituationParams): Situation {
  const now = nowFor(p.moment);
  return buildSituation({
    now, tz: TZ, events: eventsFor(p.moment, now),
    attention: { tab_in_front: p.moment === 'desk' || p.moment === 'focus' || p.moment === 'evening', last_seen_at: now, typing_to_jody: false, meeting_tab_in_front: false },
    board: { items: {}, order: [], view: { x: 0, y: 0, w: 1320, h: 840 } },
    principal: { name: 'Alex Rivera', role: 'COO', email: SELF, working_hours: ['08:00', '18:00'], brief_at: '07:30' },
    counters: { nudges_today: p.nudges, last_nudge_at: p.nudges > 0 ? now - 90 * MIN : null, questions_today: 0, reactions_today: 0 },
    last_outputs: [], access: { connected: ['mail', 'calendar'], missing: [] },
  });
}

export function deadlineAt(d: Deadline, now: number): number | null {
  switch (d) {
    case 'none': return null;
    case '30min': return now + 30 * MIN;
    case 'today5': return nextLocalTime(now - MIN, TZ, '17:00');
    case 'week': return now + 3 * 24 * HOUR;
  }
}

export const STAKES: { value: Stakes; text: string }[] = [
  { value: 'trivial', text: 'Trivial' }, { value: 'routine', text: 'Routine' }, { value: 'matters', text: 'Matters' }, { value: 'serious', text: 'Serious' }, { value: 'critical', text: 'Critical' },
];
export const NEEDS = [
  { value: 'no', text: 'Not at all' }, { value: 'fyi', text: 'Just to know' }, { value: 'their_call', text: 'Their decision' }, { value: 'only_they_can', text: 'Only they can' },
] as const;
