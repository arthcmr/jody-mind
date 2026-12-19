/**
 * The shortlist: choosing a few widgets from dozens without a model and without the library ever
 * sitting in a prompt. Pure code, a fixed order, so prompts stay reproducible.
 * docs/PHASE_I_BOARD_FLUENCY.md section 6.2.
 */
import { CASE_TAGS, CONTENT_TAGS, RHYTHM_TAGS, WIDGET_TAGS, type WidgetCard } from '../types/catalog.js';
import type { Situation } from '../types/judge.js';
import type { Role } from '../types/world.js';
import { norm } from '../util/text.js';
import { WIDGET_LIMITS, missingNeeds } from './catalog.js';

export interface ShortlistContext {
  /** Tags of the present moment, from `contextTags`. */
  tags: readonly string[];
  /** Recipe keys already on the board. */
  on_board: readonly string[];
  /** Connections the person has: `Situation.access.connected`. */
  connected: readonly string[];
  /** Keys the person removed, declined or added themselves, from the widget ledger. */
  blocked: readonly string[];
  /** Five by default. */
  max?: number;
}

const group = (tags: readonly string[], of: readonly string[]): number => tags.filter((t) => of.includes(t)).length;

/** At most five cards, best first: most matching tags, then case kind over rhythm over content, then catalog order. */
export function shortlistWidgets(catalog: readonly WidgetCard[], ctx: ShortlistContext): WidgetCard[] {
  const want = new Set(ctx.tags.filter((t) => WIDGET_TAGS.includes(t)));
  const scored: { card: WidgetCard; n: number; c: number; r: number; k: number; i: number }[] = [];
  catalog.forEach((card, i) => {
    if (card.singleton && ctx.on_board.includes(card.key)) return;
    if (missingNeeds(card, ctx.connected).length) return;
    if (ctx.blocked.includes(card.key)) return;
    const hit = [...new Set(card.tags)].filter((t) => want.has(t));
    if (!hit.length) return;
    scored.push({ card, n: hit.length, c: group(hit, CASE_TAGS), r: group(hit, RHYTHM_TAGS), k: group(hit, CONTENT_TAGS), i });
  });
  scored.sort((a, b) => b.n - a.n || b.c - a.c || b.r - a.r || b.k - a.k || a.i - b.i);
  return scored.slice(0, ctx.max ?? WIDGET_LIMITS.candidates).map((s) => s.card);
}

export interface TagInput {
  situation: Situation;
  /** Where the signal came from. */
  source?: 'mail' | 'calendar' | 'chat' | 'board' | 'ask' | 'insight';
  /** What the sender is to the principal. */
  role?: Role;
  /** The open case's title and the signal's own text. Read for a few plain words, never stored. */
  text?: string;
  /** The move would be about a person. */
  private?: boolean;
  /** The person is in their first week with Jody. */
  first_week?: boolean;
}

const WORDS: [string, RegExp][] = [
  ['deal', /\b(renewals?|deals?|contracts?|pricing|quotes?|proposals?|pipeline|procurement|msa)\b/],
  ['hiring', /\b(hir(e|es|ing)|candidates?|interviews?|recruit\w*|offer letter|onsite loop)\b/],
  ['board_meeting', /\bboard (meeting|deck|prep|pack|update)\b/],
  ['fundraise', /\b(fundrais\w*|term sheet|series [a-e]\b|investors?|the round|data room)\b/],
  ['launch', /\b(launch\w*|go[- ]live|release date|rollout)\b/],
  ['incident', /\b(incident|outage|sev ?[0-3]|postmortem|is down|breach)\b/],
  ['people', /\b(1:1|one on one|performance review|promotion|feedback for|compensation)\b/],
  ['files', /\b(docs?|documents?|decks?|files?|spreadsheets?|attachments?)\b/],
  ['tasks', /\b(to ?dos?|tasks?|checklist|action items?)\b/],
  ['goals', /\b(goals?|okrs?|priorities|objectives)\b/],
  ['metrics', /\b(metrics?|kpis?|revenue|arr|mrr|churn|forecast|numbers)\b/],
  ['links', /\b(links?|urls?|bookmarks?)\b/],
];

/** The tags of the present moment. Code, from the case, the week, the source and the hour. */
export function contextTags(i: TagInput): string[] {
  const s = i.situation;
  const out = new Set<string>();
  const text = norm(i.text ?? '');
  if (i.role === 'customer') out.add('customer');
  if (i.role === 'board') out.add('board_meeting');
  if (i.role === 'investor') out.add('fundraise');
  if (s.calendar.week_kind === 'board_week') out.add('board_meeting');
  if (s.calendar.week_kind === 'launch') out.add('launch');
  if (i.private) out.add('people');
  for (const [tag, re] of WORDS) if (re.test(text)) out.add(tag);

  if (s.now.part === 'before_work' || s.now.part === 'morning') out.add('daily');
  if (s.now.weekday === 'Monday') out.add('weekly');
  if (s.calendar.minutes_to_next != null && s.calendar.minutes_to_next <= 60) out.add('meeting_prep');
  if (s.calendar.just_ended) out.add('follow_up');
  if (i.first_week) out.add('first_week');

  if (i.source === 'mail') out.add('mail');
  if (i.source === 'calendar') { out.add('calendar'); out.add('meeting_prep'); }
  if (i.source === 'board') out.add('tasks');
  // In vocabulary order, so the same moment always reads the same.
  return WIDGET_TAGS.filter((t) => out.has(t));
}

/** The lines the Judge sees. One per candidate, nothing when there is none. */
export function describeShortlist(cards: readonly WidgetCard[]): string {
  if (!cards.length) return '';
  return `Could add:\n${cards.map((c) => `- widget_new:${c.key} (${c.shows || c.name}, ${c.use_when})`).join('\n')}`;
}

const ASK = /\b(add|show|put|bring|open|give me|i want|can i (have|get)|set up)\b/;
const STOP = new Set(['add', 'show', 'put', 'bring', 'open', 'give', 'me', 'want', 'can', 'have', 'get', 'set', 'up', 'the', 'a', 'an', 'my', 'to', 'on', 'board', 'widget', 'widgets', 'card', 'please', 'for', 'of', 'and', 'in', 'back', 'here', 'now', 'i']);

/**
 * The card a typed instruction names: "add the hiring widget". Code, not a model, so an
 * instruction to add a widget works with no model connected. Null unless exactly one card fits best.
 */
export function widgetAsked(text: string, catalog: readonly WidgetCard[]): WidgetCard | null {
  const low = norm(text);
  if (!/\bwidgets?\b/.test(low) || !ASK.test(low)) return null;
  const said = low.split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));
  if (!said.length) return null;
  let best: { card: WidgetCard; n: number } | null = null;
  let tie = false;
  for (const card of catalog) {
    const own = new Set([...norm(card.name).split(/[^a-z0-9]+/), ...card.key.split('_')].filter(Boolean));
    const n = said.filter((t) => own.has(t)).length;
    if (!n) continue;
    if (!best || n > best.n) { best = { card, n }; tie = false; }
    else if (n === best.n) tie = true;
  }
  return best && !tie ? best.card : null;
}
