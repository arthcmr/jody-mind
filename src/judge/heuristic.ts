/**
 * The model-free judge. Rules of thumb that turn a signal into the same anchored words a model
 * would return. It runs when no model is connected, when a model call fails, and as the baseline
 * the model has to beat on the example bank. It errs toward quiet.
 */
import type { NeedsThem, Situation, Stakes, Verdict } from '../types/judge.js';
import type { Person, Signal } from '../types/world.js';
import { askedDirectly } from '../priors/noise.js';
import { DAY, HOUR, nextLocalTime } from '../util/time.js';
import { textOf } from './evidence.js';

const ROLE_STAKES: Record<Person['role'], Stakes> = {
  self: 'trivial', board: 'serious', customer: 'matters', investor: 'matters', report: 'routine', peer: 'routine', vendor: 'trivial', unknown: 'trivial',
};
const UP: Record<Stakes, Stakes> = { trivial: 'routine', routine: 'matters', matters: 'serious', serious: 'critical', critical: 'critical' };
const ASKS = /\?|\b(can you|could you|please (confirm|approve|review|send|advise|sign)|need(s)? your|waiting on you|your (call|decision|approval|sign-?off)|let me know)\b/i;
const HEAVY = /\b(churn|cancel(l)?ing|terminate|outage|breach|legal|lawsuit|resign|escalat|blocker|blocked|at risk|deadline|overdue|sign-?off)\b/i;

/** A deadline the text states in words code can resolve. Anything vaguer is null. */
export function deadlineIn(text: string, s: Situation): number | null {
  const now = s.now.at;
  const endOfDay = (from: number) => nextLocalTime(from, s.now.tz, s.now.working_hours[1]);
  const low = text.toLowerCase();
  const m = low.match(/\bby (\d{1,2})(?::(\d{2}))?\s?(am|pm)\b/);
  if (m) {
    let h = Number(m[1]); const mm = m[2] ?? '00';
    if (m[3] === 'pm' && h < 12) h += 12; if (m[3] === 'am' && h === 12) h = 0;
    return nextLocalTime(now, s.now.tz, `${String(h).padStart(2, '0')}:${mm}`);
  }
  if (/\b(within the hour|in the next hour|right now|immediately)\b/.test(low)) return now + HOUR;
  if (/\b(by|before) (eod|end of day|close of business|cob)\b|\b(eod|end of day) today\b|\bby today\b|\btoday\b/.test(low)) return endOfDay(now);
  const midnight = nextLocalTime(now, s.now.tz, '00:00');
  if (/\b(by|before) tomorrow\b|\btomorrow\b/.test(low)) {
    // "Tomorrow" on a Friday means Monday.
    const skip = s.now.weekday === 'Friday' ? 3 : s.now.weekday === 'Saturday' ? 2 : 1;
    return endOfDay(midnight + (skip - 1) * DAY);
  }
  const day = low.match(/\bby (monday|tuesday|wednesday|thursday|friday)\b/);
  if (day) {
    const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const delta = (names.indexOf(day[1]!) - names.indexOf(s.now.weekday.toLowerCase()) + 7) % 7;
    return delta === 0 ? endOfDay(now) : endOfDay(midnight + (delta - 1) * DAY);
  }
  return null;
}

export function heuristicVerdict(signal: Signal, s: Situation, self: string, sender?: Person): Verdict {
  const text = textOf(signal);
  const base = { situation: '', deadline: deadlineIn(text, s), sure: 'likely' as const, intent: { kind: 'place' as const, anchor: 'new' as const } };

  if (signal.kind === 'insight') {
    const i = signal.insight;
    const needs: NeedsThem = i.needs_them ?? (i.action ? 'their_call' : 'fyi');
    return {
      situation: `A ${i.detector.replace(/[._]/g, ' ')} finding.`, stakes: i.stakes ?? 'routine', needs_them: needs,
      deadline: i.deadline ?? null, sure: i.sure, action: i.action ? 'ask' : 'tell',
      intent: { kind: i.anchor && 'item' in i.anchor ? 'note' : 'place', anchor: i.anchor ?? 'new' },
      reason: 'From a code detector.',
    };
  }

  if (signal.kind === 'mail') {
    const role = sender?.role ?? 'unknown';
    const direct = askedDirectly(signal.message, self);
    let stakes = ROLE_STAKES[role];
    // A known sender can raise stakes with what they say. A stranger's "urgent" cannot.
    if (HEAVY.test(text) && role !== 'unknown' && role !== 'vendor') stakes = UP[stakes];
    const asks = ASKS.test(text);
    const needs: NeedsThem = !direct ? 'fyi' : asks ? (role === 'board' || role === 'customer' || role === 'investor' ? 'only_they_can' : 'their_call') : 'fyi';
    const none = stakes === 'trivial' && needs === 'fyi';
    return {
      ...base, situation: `${role === 'unknown' ? 'Someone' : `A ${role}`} wrote${direct ? '' : ', on CC'}.`, stakes, needs_them: needs,
      action: none ? 'none' : needs === 'fyi' ? 'tell' : 'stage',
      intent: { kind: needs === 'fyi' ? 'place' : 'prepare', anchor: 'new' },
      reason: direct ? (asks ? 'Asked directly, and it reads as a request.' : 'Addressed to them, no request found.') : 'On CC: for information.',
    };
  }

  if (signal.kind === 'calendar') {
    const e = signal.event;
    const others = e.attendees.filter((a) => !a.self).length;
    if (signal.change === 'starting' || signal.change === 'ended')
      return { ...base, situation: 'A meeting on their own calendar.', stakes: 'trivial', needs_them: 'no', action: 'none', reason: 'They know their own meeting.' };
    if (signal.change === 'cancelled')
      return { ...base, situation: 'A meeting was cancelled.', stakes: others > 3 ? 'matters' : 'routine', needs_them: 'fyi', action: 'tell', reason: 'Time came free.' };
    return {
      ...base, situation: 'A new or changed invite from someone else.', stakes: sender ? ROLE_STAKES[sender.role] : 'routine',
      needs_them: 'their_call', action: 'tell', reason: 'An invite waits for an answer.',
    };
  }

  if (signal.kind === 'chat') {
    const role = sender?.role ?? 'unknown';
    const asks = ASKS.test(text);
    return {
      ...base, situation: signal.message.dm ? 'A direct message.' : 'A mention.', stakes: HEAVY.test(text) ? UP[ROLE_STAKES[role]] : ROLE_STAKES[role],
      needs_them: asks ? 'their_call' : 'fyi', action: asks ? 'stage' : 'tell', intent: { kind: 'place', anchor: 'new' }, reason: asks ? 'A direct question.' : 'For information.',
    };
  }

  return { ...base, situation: 'Something they did or said.', stakes: 'routine', needs_them: 'no', action: 'none', reason: 'Not a matter to judge.' };
}
