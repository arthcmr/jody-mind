/**
 * Suggestions about the widget library, from the widget ledger. docs/PHASE_I_BOARD_FLUENCY.md
 * sections 6.6 and 11 (row 6). Four kinds: stop offering a key, drop a tag from a card, add a tag
 * to a card, and report a tag that never comes up. Nothing is applied and nothing is stored: the
 * owner reviews what is returned. No model, no clock but `now`.
 */
import type { WidgetEvent } from '../catalog/events.js';
import type { WidgetCard } from '../types/catalog.js';
import { WIDGET_TAGS } from '../types/catalog.js';
import { DAY } from '../util/time.js';

export type WidgetSuggestion =
  | { kind: 'stop_offering'; key: string; why: string; n: number }
  | { kind: 'drop_tag'; key: string; tag: string; why: string; n: number }
  | { kind: 'add_tag'; key: string; tag: string; why: string; n: number }
  | { kind: 'unused_tag'; tag: string; why: string; n: number };

/** Only events newer than this count. */
export const WIDGET_WINDOW_MS = 30 * DAY;
/** A widget Jody added that is still there after this long counts as kept. Before that it is too early to say. */
export const UNANSWERED_AFTER_MS = 7 * DAY;
/** Proposals a key needs before it can be suggested for stopping. */
export const MIN_PROPOSALS = 4;
/** Stop offering when the share accepted is at or under this. */
export const STOP_AT = 0.25;
/** Proposals carrying a tag, none accepted, before the tag is suggested for dropping. */
export const MIN_TAG_PROPOSALS = 3;
/** Times the person added a widget by hand under a tag it lacks, before the tag is suggested. */
export const MIN_WANTED = 2;
/** Context tags seen in total before unused tags are reported, so a new install reports nothing. */
export const MIN_CONTEXTS = 50;

interface Counted { tags: string[]; accepted: boolean }

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/**
 * The widgets Jody added unasked for one key (ledger event `proposed`), each kept or not. Kept means it was not
 * removed, undone or marked wrong, and either an old `accepted` says so or it has stayed a week. A widget left on
 * the board is a yes: since 2026-12-19 there is no accept to wait for.
 */
function countedProposals(events: WidgetEvent[], key: string, now: number): Counted[] {
  const outcome = new Map<string, { accepted: boolean; removed: boolean; declined: boolean }>();
  for (const e of events) {
    if (e.key !== key || !e.move_id) continue;
    if (e.event !== 'accepted' && e.event !== 'declined' && e.event !== 'removed') continue;
    const o = outcome.get(e.move_id) ?? { accepted: false, removed: false, declined: false };
    if (e.event === 'accepted') o.accepted = true;
    if (e.event === 'removed') o.removed = true;
    if (e.event === 'declined') o.declined = true;
    outcome.set(e.move_id, o);
  }
  const out: Counted[] = [];
  for (const e of events) {
    if (e.key !== key || e.event !== 'proposed') continue;
    const o = e.move_id ? outcome.get(e.move_id) : undefined;
    if (!o) {
      if (now - e.at > UNANSWERED_AFTER_MS) out.push({ tags: e.tags ?? [], accepted: true });
      continue;
    }
    out.push({ tags: e.tags ?? [], accepted: !o.removed && !o.declined });
  }
  return out;
}

/** Suggestions for the owner to review, in a fixed order. Pure. */
export function proposeWidgetShifts(input: {
  events: WidgetEvent[];
  catalog: WidgetCard[];
  tagCounts: Record<string, number>;
  now: number;
}): WidgetSuggestion[] {
  const { catalog, tagCounts, now } = input;
  const cards = new Map(catalog.map((c) => [c.key, c] as const));
  const events = input.events.filter((e) => e.at > now - WIDGET_WINDOW_MS && e.at <= now && cards.has(e.key));

  const stops: WidgetSuggestion[] = [];
  const drops: WidgetSuggestion[] = [];
  const adds: WidgetSuggestion[] = [];

  for (const key of [...cards.keys()].sort(cmp)) {
    const card = cards.get(key)!;
    const rows = countedProposals(events, key, now);
    const accepted = rows.filter((r) => r.accepted).length;
    if (rows.length >= MIN_PROPOSALS && accepted / rows.length <= STOP_AT) {
      const how = accepted === 0 ? 'never kept' : `kept ${times(accepted)}`;
      stops.push({ kind: 'stop_offering', key, n: rows.length, why: `Added ${rows.length} times in 30 days and ${how}.` });
    }
    if (accepted > 0) {
      const seen = new Set(rows.flatMap((r) => r.tags));
      for (const tag of [...seen].sort(cmp)) {
        if (!card.tags.includes(tag)) continue;
        const withTag = rows.filter((r) => r.tags.includes(tag));
        if (withTag.length < MIN_TAG_PROPOSALS || withTag.some((r) => r.accepted)) continue;
        if (!rows.some((r) => r.accepted && !r.tags.includes(tag))) continue;
        drops.push({ kind: 'drop_tag', key, tag, n: withTag.length, why: `Added ${withTag.length} times under ${tag} and never kept, though it was kept otherwise.` });
      }
    }
    const wanted = new Map<string, number>();
    for (const e of events) {
      if (e.key !== key || e.event !== 'wanted') continue;
      for (const tag of new Set(e.tags ?? [])) {
        if (WIDGET_TAGS.includes(tag) && !card.tags.includes(tag)) wanted.set(tag, (wanted.get(tag) ?? 0) + 1);
      }
    }
    for (const tag of [...wanted.keys()].sort(cmp)) {
      const n = wanted.get(tag)!;
      if (n >= MIN_WANTED) adds.push({ kind: 'add_tag', key, tag, n, why: `You added it yourself ${times(n)} when ${tag} held.` });
    }
  }

  const unused: WidgetSuggestion[] = [];
  const total = Object.values(tagCounts).reduce((a, b) => a + b, 0);
  if (total >= MIN_CONTEXTS) {
    const carried = new Map<string, number>();
    for (const c of catalog) for (const tag of new Set(c.tags)) carried.set(tag, (carried.get(tag) ?? 0) + 1);
    for (const tag of [...carried.keys()].sort(cmp)) {
      if ((tagCounts[tag] ?? 0) > 0) continue;
      const n = carried.get(tag)!;
      unused.push({ kind: 'unused_tag', tag, n, why: `Nothing matched ${tag} in 30 days, and ${n === 1 ? '1 card carries' : `${n} cards carry`} it.` });
    }
  }
  return [...stops, ...drops, ...adds, ...unused];
}
