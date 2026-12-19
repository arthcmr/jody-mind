/**
 * The board watcher. EXPRESSION_LAYER_SPEC section 8a. Jody reads what the person puts on the
 * board and, when it can save them a step, leaves one quiet note on that item. One reaction per
 * item, three a day, and only once the item has been still for a few seconds. No model.
 */
import { textOf, type BoardSnapshot, type Item } from '../types/board.js';
import type { CalEvent, Insight, Person } from '../types/world.js';
import type { Case } from '../cases/cases.js';
import { attending } from '../situation/build.js';
import { HOUR, MIN, clock12, dayLabel, local, nextLocalTime, overlaps } from '../util/time.js';
import { norm, overlap, truncateWords, wordCount } from '../util/text.js';

export interface WatchInput {
  item: Item;
  board: BoardSnapshot;
  people: Person[];
  events: CalEvent[];
  cases: Case[];
  now: number;
  tz: string;
  self: string;
}

const WRITE = /\b(e-?mail|reply to|respond to|write to|ask|ping|follow up with|message|tell|thank|nudge|update|send\b.*\bto|loop in|intro(duce)?)\b/i;
const MEET = /\b(meet|call|sync|catch up|1:1|one on one|coffee|lunch|chat) (with|w\/)\b|\b(schedule|book|set up)\b/i;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_RE = /\b(mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\b|\b(today|tomorrow)\b/i;
const TIME_RE = /\b(\d{1,2})(?::(\d{2}))?\s?(am|pm)\b|\b(\d{1,2}):(\d{2})\b/i;

const first = (name: string) => name.split(/\s+/)[0]!;

/** The people a note names, by first or full name. Never the principal. */
export function namedIn(text: string, people: Person[], self: string): Person[] {
  const low = ` ${norm(text).replace(/[^a-z0-9]+/g, ' ')} `;
  return people.filter((p) => p.role !== 'self' && p.email?.toLowerCase() !== self.toLowerCase() && low.includes(` ${norm(first(p.name))} `));
}

/** A day and time the note states, as a timestamp. Null when either is missing. */
export function whenIn(text: string, now: number, tz: string): number | null {
  const d = DAY_RE.exec(text), t = TIME_RE.exec(text);
  if (!d || !t) return null;
  let h = Number(t[1] ?? t[4]); const mm = Number(t[2] ?? t[5] ?? 0); const ap = (t[3] ?? '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12; else if (ap === 'am' && h === 12) h = 0;
  // No am or pm: an hour from 1 to 7 at work is the afternoon.
  else if (!ap && h >= 1 && h <= 7) h += 12;
  if (h > 23 || mm > 59) return null;
  const time = `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  const word = (d[2] ?? '').toLowerCase();
  if (word === 'today') { const at = nextLocalTime(now - MIN, tz, time); return local(at, tz).date === local(now, tz).date ? at : null; }
  if (word === 'tomorrow') { const midnight = nextLocalTime(now, tz, '00:00'); return nextLocalTime(midnight - MIN, tz, time); }
  const key = d[1]!.toLowerCase().slice(0, 3);
  const target = WEEKDAYS.find((w) => w.startsWith(key));
  if (!target) return null;
  return nextLocalTime(now, tz, time, (l) => l.weekday.toLowerCase() !== target);
}

/**
 * What Jody could add to an item the person just made or changed. Null is the common answer:
 * most notes need nothing.
 */
export function watchItem(i: WatchInput): Insight | null {
  const { item, now, tz } = i;
  if (item.by === 'jody' || item.type !== 'sticky') return null;
  const text = textOf(item).trim();
  if (wordCount(text) < 2) return null;
  const base = {
    key: `board:${item.id}`, anchor: { item: item.id }, model: 'none' as const,
    stakes: 'routine' as const, needs_them: 'fyi' as const, deadline: null,
  };
  const note = { kind: 'board' as const, id: item.id, label: 'Your note', quote: truncateWords(text, 20) };
  const named = namedIn(text, i.people, i.self);
  const at = whenIn(text, now, tz);

  // 1. A day and a time: check the calendar so they do not have to.
  if (at != null && at > now) {
    const slot = { start: at, end: at + 30 * MIN };
    const clash = i.events.find((e) => !e.all_day && !e.cancelled && attending(e) && overlaps(e, slot));
    const label = `${dayLabel(at, now, tz) === 'today' || dayLabel(at, now, tz) === 'tomorrow' ? dayLabel(at, now, tz) : local(at, tz).weekday} ${clock12(at, tz)}`;
    const Label = label[0]!.toUpperCase() + label.slice(1);
    if (clash) return {
      ...base, detector: 'board.time_is_taken', sure: 'sure',
      line: `${Label} overlaps ${truncateWords(clash.title, 6).replace(/\.$/, '')}.`,
      sources: [note, { kind: 'calendar', id: clash.id, label: `${clash.title}, ${label}`, at: clash.start }],
    };
    return {
      ...base, detector: 'board.time_is_free', sure: 'sure', line: `${Label} is free.`,
      action: { label: 'Hold it', kind: 'hold' }, sources: [note, { kind: 'calendar', id: 'free', label: `Your calendar, ${label}`, at }],
    };
  }

  // 2. A question the calendar answers.
  if (/\?\s*$/.test(text) && /^(when|what time|what day)\b/i.test(text)) {
    const hit = i.events.filter((e) => e.start > now && attending(e) && !e.cancelled).sort((a, b) => a.start - b.start)
      .find((e) => overlap(e.title, text) >= 0.5);
    if (hit) {
      const day = dayLabel(hit.start, now, tz);
      return {
        ...base, detector: 'board.calendar_answers', sure: 'sure',
        line: `${truncateWords(hit.title, 6).replace(/\.$/, '')} is ${day === 'today' || day === 'tomorrow' ? day : local(hit.start, tz).weekday} ${clock12(hit.start, tz)}.`,
        sources: [note, { kind: 'calendar', id: hit.id, label: hit.title, at: hit.start }],
      };
    }
  }

  // 3. It names one person and something to write to them: offer the draft.
  if (named.length === 1 && WRITE.test(text)) {
    const p = named[0]!;
    return {
      ...base, detector: 'board.note_names_person', sure: 'likely', line: `I can draft this to ${first(p.name)}.`,
      action: { label: 'Draft it', kind: 'draft' }, sources: [note, { kind: 'org_map', id: p.id, label: p.name }],
    };
  }

  // 4. It names one person and a meeting with no time: offer to find one.
  if (named.length === 1 && MEET.test(text) && at == null) {
    const p = named[0]!;
    return {
      ...base, detector: 'board.meeting_without_time', sure: 'likely', line: `I can find a time with ${first(p.name)}.`,
      action: { label: 'Find times', kind: 'confirm' }, sources: [note, { kind: 'org_map', id: p.id, label: p.name }],
    };
  }

  // 5. It is about a matter Jody is already following: connect them.
  const match = i.cases.filter((c) => c.status === 'open' && c.title && !c.keys.includes(`item:${item.id}`) && !c.keys.some((k) => k.startsWith('insight:board:')))
    .map((c) => ({ c, score: overlap(c.title, text) })).filter((x) => x.score >= 0.6 && now - x.c.last_at < 14 * 24 * HOUR)
    .sort((a, b) => b.score - a.score)[0];
  if (match) {
    const key = match.c.keys.find((k) => k.startsWith('thread:') || k.startsWith('event:'));
    return {
      ...base, detector: 'board.matches_open_matter', sure: 'likely',
      line: `There is an open thread on this: ${truncateWords(match.c.title, 7).replace(/\.$/, '')}.`,
      action: { label: 'Open it', kind: 'open' },
      sources: [note, key?.startsWith('event:') ? { kind: 'calendar', id: key.slice(6), label: match.c.title } : { kind: 'mail', id: key?.slice(7) ?? match.c.id, label: match.c.title }],
    };
  }
  return null;
}
