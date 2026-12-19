/**
 * Reading the widget catalog. The host owns it; the mind checks each card once per catalog
 * version and skips the ones that do not pass, so one bad record cannot stop the mind.
 * docs/PHASE_I_BOARD_FLUENCY.md sections 5.1 and 7.
 */
import type { CatalogPort } from '../ports.js';
import type { BoardSnapshot, Item } from '../types/board.js';
import { WIDGET_TAGS, type WidgetCard, type WidgetDigest } from '../types/catalog.js';
import { DAY, MIN } from '../util/time.js';
import { wordCount } from '../util/text.js';

/** Starting values from the spec, in one place. */
export const WIDGET_LIMITS = {
  /** Cards the Judge sees at most. */
  candidates: 5,
  name_chars: 60, use_when_words: 20, shows_words: 12,
  digest_words: 20, digest_rows: 8,
  /** A digest older than this is not used to drop a move. */
  digest_stale_ms: 30 * MIN,
  /** Board lines in the prompt, and their rough token budget (four characters a token). */
  board_lines: 4, board_tokens: 120,
  /** How long a removal or a decline keeps a key from being offered again. */
  memory_ms: 30 * DAY,
} as const;

const KEY = /^[a-z0-9_]{1,40}$/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** One card, checked and normalized. Unknown tags are dropped; anything else wrong skips the card. */
export function checkCard(raw: unknown): { card: WidgetCard | null; problems: string[] } {
  const problems: string[] = [];
  if (!isObj(raw)) return { card: null, problems: ['not an object'] };
  const bad = (what: string) => { problems.push(what); };
  if (typeof raw.key !== 'string' || !KEY.test(raw.key)) bad('key');
  if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > WIDGET_LIMITS.name_chars) bad('name');
  if (typeof raw.use_when !== 'string' || wordCount(raw.use_when) > WIDGET_LIMITS.use_when_words) bad('use_when');
  if (typeof raw.shows !== 'string' || wordCount(raw.shows) > WIDGET_LIMITS.shows_words) bad('shows');
  if (!strings(raw.needs)) bad('needs');
  if (!strings(raw.tags)) bad('tags');
  const size = raw.size;
  if (!isObj(size) || typeof size.w !== 'number' || typeof size.h !== 'number' || !(size.w > 0) || !(size.h > 0)) bad('size');
  if (raw.singleton !== undefined && typeof raw.singleton !== 'boolean') bad('singleton');
  if (raw.uses_model !== undefined && typeof raw.uses_model !== 'boolean') bad('uses_model');
  if (raw.accepts !== undefined && !isObj(raw.accepts)) bad('accepts');
  if (raw.params !== undefined && !isObj(raw.params)) bad('params');
  if (problems.length) return { card: null, problems };
  const s = size as { w: number; h: number };
  const card: WidgetCard = {
    key: raw.key as string, name: (raw.name as string).trim(), use_when: (raw.use_when as string).trim(), shows: (raw.shows as string).trim(),
    needs: [...(raw.needs as string[])], tags: (raw.tags as string[]).filter((t) => WIDGET_TAGS.includes(t)),
    size: { w: s.w, h: s.h }, singleton: raw.singleton !== false, uses_model: raw.uses_model === true,
    ...(isObj(raw.accepts) ? { accepts: raw.accepts } : {}), ...(isObj(raw.params) ? { params: raw.params } : {}),
  };
  return { card, problems };
}

export interface Catalog {
  /** Every card that passed its check, in catalog order. Empty when the host has no catalog. */
  cards(): WidgetCard[];
  card(key: string): WidgetCard | undefined;
  /** False when the host supplied no catalog port: the mind then behaves as it did before Phase I. */
  readonly present: boolean;
}

/** Wraps the port with a cache keyed on `version()`. A failing port reads as an empty catalog. */
export function createCatalog(port: CatalogPort | undefined, trace?: (step: string, detail: Record<string, unknown>) => void): Catalog {
  let version: string | null = null;
  let list: WidgetCard[] = [];
  let index = new Map<string, WidgetCard>();
  const load = (): void => {
    if (!port) return;
    let v: string;
    try { v = port.version(); } catch { trace?.('catalog_failed', { part: 'version' }); return; }
    if (v === version) return;
    let raw: unknown;
    try { raw = port.widgets(); } catch { trace?.('catalog_failed', { part: 'widgets' }); return; }
    const next: WidgetCard[] = [];
    const seen = new Map<string, WidgetCard>();
    for (const r of Array.isArray(raw) ? raw : []) {
      const { card, problems } = checkCard(r);
      const key = isObj(r) && typeof r.key === 'string' ? r.key.slice(0, 40) : '';
      if (!card) { trace?.('catalog_card_skipped', { key, problems }); continue; }
      if (seen.has(card.key)) { trace?.('catalog_card_skipped', { key, problems: ['duplicate key'] }); continue; }
      seen.set(card.key, card); next.push(card);
    }
    version = v; list = next; index = seen;
  };
  return {
    present: !!port,
    cards() { load(); return list; },
    card(key) { load(); return index.get(key); },
  };
}

/** Names a host may use for one connection. The app says 'calendar' and 'mail'; recipes say 'gcal' and 'gmail'. */
const ALIASES: Record<string, string[]> = {
  gcal: ['gcal', 'calendar', 'google'], gmail: ['gmail', 'mail', 'google'], gdrive: ['gdrive', 'drive', 'google'],
};
export const needMet = (need: string, connected: readonly string[]): boolean =>
  (ALIASES[need] ?? [need]).some((n) => connected.includes(n));
/** What a card needs that is not connected. */
export const missingNeeds = (card: Pick<WidgetCard, 'needs'>, connected: readonly string[]): string[] =>
  card.needs.filter((n) => !needMet(n, connected));

/** The recipe key a widget item carries: `data.recipe` as a key, or as a recipe object with one. */
export function recipeKeyOf(item: Item | undefined): string | undefined {
  if (!item) return undefined;
  const r = (item.data as { recipe?: unknown }).recipe;
  if (typeof r === 'string') return r;
  if (isObj(r) && typeof r.key === 'string') return r.key;
  return undefined;
}

/** Recipe keys of every widget on the board, including a second copy of a non-singleton. */
export function widgetKeysOn(board: BoardSnapshot): string[] {
  const keys = new Set<string>(Object.keys(board.widgets ?? {}).filter((k) => !!board.items[board.widgets![k]!]));
  for (const it of Object.values(board.items)) if (it.type === 'widget') { const k = recipeKeyOf(it); if (k) keys.add(k); }
  return [...keys];
}

/** A digest that can be trusted to say what is on screen: loaded, and fetched recently enough. */
export const digestFresh = (d: WidgetDigest | undefined, now: number): d is WidgetDigest =>
  !!d && d.state === 'ok' && d.fresh_at != null && now - d.fresh_at <= WIDGET_LIMITS.digest_stale_ms;
