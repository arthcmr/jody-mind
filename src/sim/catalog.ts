/**
 * A simulated widget library. Ten cards that mirror the app's ten recipes (keys, names, needs and
 * sizes as in the harness bundle), two more for matters the scenarios use, and a generator for
 * testing at size. The `use_when`, `shows` and `tags` here are invented starting copy.
 */
import type { WidgetCard } from '../types/catalog.js';
import { CASE_TAGS, CONTENT_TAGS, RHYTHM_TAGS } from '../types/catalog.js';

const card = (key: string, name: string, shows: string, use_when: string, needs: string[], tags: string[], w: number, h: number, extra: Partial<WidgetCard> = {}): WidgetCard =>
  ({ key, name, shows, use_when, needs, tags, size: { w, h }, singleton: true, uses_model: false, ...extra });

const LINES = { type: 'object', properties: { lines: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 200 } }, headline: { type: 'string', maxLength: 120 } } };

export const SIM_CATALOG: WidgetCard[] = [
  card('today', 'Today', 'Your calendar for today as a timeline', 'when the day has meetings worth seeing at a glance', ['gcal'], ['daily', 'calendar'], 360, 420),
  card('upcoming_meetings', 'Upcoming meetings', 'The next four meetings with a line of prep', 'when meetings are close and need preparing', ['gcal'], ['meeting_prep', 'calendar'], 380, 360, { uses_model: true }),
  card('morning_brief', 'Morning brief', 'What matters today, in a few lines', 'at the start of a working day', ['gcal', 'gmail', 'gdrive'], ['daily', 'calendar', 'mail'], 420, 340, { uses_model: true, accepts: LINES }),
  card('flagged_inbox', 'Flagged inbox', 'Unread mail that needs you', 'when mail is piling up and some of it needs a reply', ['gmail'], ['daily', 'mail'], 380, 360, { uses_model: true }),
  card('waiting_on', 'Waiting on', 'Threads where you are waiting for a reply', 'when you have asked for things and need to follow up', ['gmail', 'gcal'], ['follow_up', 'mail'], 360, 300, { uses_model: true }),
  card('relevant_files', 'Relevant files', 'Documents for today and its meetings', 'when meetings come with documents to read', ['gdrive', 'gcal'], ['meeting_prep', 'files'], 360, 320, { uses_model: true }),
  card('doc_in_focus', 'Doc in focus', 'A summary of the page you are reading', 'when you are working through one long document', ['page'], ['files'], 380, 300, { uses_model: true }),
  card('priorities', 'Priorities', 'Your open tasks as a checklist', 'when the day needs an order', [], ['daily', 'tasks'], 320, 300),
  card('weekly_focus', 'Weekly focus', 'The one thing this week is about', 'at the start of a week', [], ['weekly', 'goals'], 340, 220, { uses_model: true, accepts: { type: 'object', properties: { text: { type: 'string', maxLength: 240 } } } }),
  card('getting_started', 'Getting started', 'First steps with Jody as a checklist', 'in the first week with Jody', [], ['first_week', 'tasks'], 320, 300),
];

/** Two cards the app does not have yet, for the matters the scenario bank names. */
export const SIM_EXTRA_CARDS: WidgetCard[] = [
  card('pipeline', 'Pipeline', 'Deals by stage', 'when a deal or renewal is being worked', ['gmail'], ['deal', 'customer', 'metrics'], 360, 300),
  card('hiring_loop', 'Hiring loop', 'Candidates by stage', 'when a hire is in its final rounds', [], ['hiring', 'people'], 340, 280),
];

/** `n` invented cards with tags spread over the whole vocabulary. The same `n` always gives the same list. */
export function syntheticCatalog(n: number): WidgetCard[] {
  const out: WidgetCard[] = [];
  for (let i = 0; i < n; i++) {
    const tags = [CASE_TAGS[i % CASE_TAGS.length]!, RHYTHM_TAGS[(i * 3) % RHYTHM_TAGS.length]!, CONTENT_TAGS[(i * 5) % CONTENT_TAGS.length]!].slice(0, 1 + (i % 3));
    out.push(card(`synthetic_${i}`, `Synthetic ${i}`, `Sample rows for card ${i}`, `when testing the shortlist at size, card ${i}`, i % 7 === 0 ? ['gdrive'] : i % 2 ? ['gmail'] : [], tags, 320, 260));
  }
  return out;
}
