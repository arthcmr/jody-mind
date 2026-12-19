import { describe, expect, it } from 'vitest';
import {
  CASE_TAGS, CONTENT_TAGS, RHYTHM_TAGS, WIDGET_LIMITS, WIDGET_TAGS, checkCard, contextTags, createCatalog,
  createWidgetLedger, describeShortlist, digestFresh, fit, missingNeeds, needMet, recipeKeyOf, shortlistWidgets, widgetAsked, widgetKeysOn,
  type CatalogPort, type WidgetCard, type WidgetDigest,
} from '../src/index.js';
import { SIM_CATALOG, SIM_EXTRA_CARDS, syntheticCatalog } from '../src/sim/catalog.js';
import { DAY, HOUR, MIN, T0, board, freshStore, item, la, sit, widget, withSit } from './helpers.js';

const card = (key: string, over: Partial<WidgetCard> = {}): WidgetCard => ({
  key, name: key.replace(/_/g, ' '), use_when: 'when it helps', shows: 'some rows', needs: [], tags: ['deal'], size: { w: 300, h: 200 }, singleton: true, uses_model: false, ...over,
});
const keys = (cards: WidgetCard[]) => cards.map((c) => c.key);

/* ----------------------------------------------------------------- fit */

describe('fit: type', () => {
  it('accepts each basic type', () => {
    expect(fit('a', { type: 'string' }).ok).toBe(true);
    expect(fit(true, { type: 'boolean' }).ok).toBe(true);
    expect(fit(null, { type: 'null' }).ok).toBe(true);
    expect(fit([], { type: 'array' }).ok).toBe(true);
    expect(fit({}, { type: 'object' }).ok).toBe(true);
  });
  it('refuses a value of the wrong type and says where', () => {
    const f = fit(5, { type: 'string' });
    expect(f.ok).toBe(false);
    expect(f.errors).toHaveLength(1);
    expect(f.errors[0]).toMatch(/string/);
  });
  it('an array is not an object and null is not an object', () => {
    expect(fit([], { type: 'object' }).ok).toBe(false);
    expect(fit(null, { type: 'object' }).ok).toBe(false);
  });
  it('an integer is a number', () => {
    expect(fit(2, { type: 'number' }).ok).toBe(true);
    expect(fit(2, { type: 'integer' }).ok).toBe(true);
  });
  it('a fraction is a number but not an integer', () => {
    expect(fit(1.5, { type: 'number' }).ok).toBe(true);
    expect(fit(1.5, { type: 'integer' }).ok).toBe(false);
  });
  it('an array of types accepts any of them', () => {
    const s = { type: ['string', 'null'] };
    expect(fit('a', s).ok).toBe(true);
    expect(fit(null, s).ok).toBe(true);
    const f = fit(3, s);
    expect(f.ok).toBe(false);
    expect(f.errors[0]).toMatch(/string or null/);
  });
});

describe('fit: a schema that is not an object', () => {
  it.each([null, undefined, 'string', 5, [], true])('passes anything (%s)', (schema) => {
    const f = fit({ any: ['thing'] }, schema);
    expect(f.ok).toBe(true);
    expect(f.value).toEqual({ any: ['thing'] });
    expect(f.dropped).toEqual([]);
  });
});

describe('fit: properties', () => {
  const schema = { type: 'object', properties: { headline: { type: 'string' }, count: { type: 'integer' } } };
  it('keeps the keys the schema lists', () => {
    const f = fit({ headline: 'Hi', count: 2 }, schema);
    expect(f).toMatchObject({ ok: true, value: { headline: 'Hi', count: 2 }, dropped: [] });
  });
  it('drops unknown keys and reports each path in `dropped`', () => {
    const f = fit({ headline: 'Hi', bogus: 1, other: 2 }, schema);
    expect(f.ok).toBe(true);
    expect(f.value).toEqual({ headline: 'Hi' });
    expect(f.dropped).toEqual(['bogus', 'other']);
  });
  it('a listed key with the wrong type fails and names the path', () => {
    const f = fit({ count: 'two' }, schema);
    expect(f.ok).toBe(false);
    expect(f.errors[0]).toMatch(/^count:/);
  });
  it('a schema without `properties` drops nothing', () => {
    const f = fit({ a: 1 }, { type: 'object' });
    expect(f).toMatchObject({ ok: true, value: { a: 1 }, dropped: [] });
  });
  it('does not change the value it was given', () => {
    const input = { headline: 'Hi', bogus: 1 };
    fit(input, schema);
    expect(input).toEqual({ headline: 'Hi', bogus: 1 });
  });
});

describe('fit: required', () => {
  const schema = { type: 'object', required: ['title'], properties: { title: { type: 'string' }, note: { type: 'string' } } };
  it('fails when a required key is missing', () => {
    const f = fit({ note: 'x' }, schema);
    expect(f.ok).toBe(false);
    expect(f.errors[0]).toMatch(/title/);
  });
  it('passes when it is there', () => { expect(fit({ title: 'x' }, schema).ok).toBe(true); });
});

describe('fit: enum', () => {
  const schema = { type: 'string', enum: ['now', 'later'] };
  it('accepts a listed value', () => { expect(fit('now', schema).ok).toBe(true); });
  it('refuses another', () => { expect(fit('never', schema).ok).toBe(false); });
  it('works for numbers too', () => {
    expect(fit(2, { enum: [1, 2] }).ok).toBe(true);
    expect(fit(3, { enum: [1, 2] }).ok).toBe(false);
  });
});

describe('fit: items, maxItems, maxLength', () => {
  it('checks every item against `items`', () => {
    const f = fit(['a', 3], { type: 'array', items: { type: 'string' } });
    expect(f.ok).toBe(false);
    expect(f.errors[0]).toMatch(/^1:/);
  });
  it('maxItems refuses a longer array and accepts an equal one', () => {
    expect(fit([1, 2, 3], { type: 'array', maxItems: 3 }).ok).toBe(true);
    expect(fit([1, 2, 3, 4], { type: 'array', maxItems: 3 }).ok).toBe(false);
  });
  it('maxLength refuses a longer string and accepts an equal one', () => {
    expect(fit('abcd', { type: 'string', maxLength: 4 }).ok).toBe(true);
    expect(fit('abcde', { type: 'string', maxLength: 4 }).ok).toBe(false);
  });
});

describe('fit: nested objects and arrays', () => {
  const schema = {
    type: 'object',
    properties: { rows: { type: 'array', maxItems: 2, items: { type: 'object', required: ['label'], properties: { label: { type: 'string', maxLength: 5 }, id: { type: 'string' } } } } },
  };
  it('passes a nested value and keeps it whole', () => {
    const v = { rows: [{ label: 'one', id: 'a' }, { label: 'two' }] };
    expect(fit(v, schema)).toMatchObject({ ok: true, value: v, dropped: [] });
  });
  it('drops an unknown key deep inside with its full path', () => {
    const f = fit({ rows: [{ label: 'one' }, { label: 'two', extra: 1 }], top: 1 }, schema);
    expect(f.ok).toBe(true);
    expect(f.dropped).toEqual(['rows/1/extra', 'top']);
    expect(f.value).toEqual({ rows: [{ label: 'one' }, { label: 'two' }] });
  });
  it('a failure deep inside fails the whole value and names the path', () => {
    const f = fit({ rows: [{ label: 'much too long' }] }, schema);
    expect(f.ok).toBe(false);
    expect(f.errors[0]).toMatch(/^rows\/0\/label:/);
  });
  it('a missing required key deep inside fails', () => {
    expect(fit({ rows: [{ id: 'x' }] }, schema).ok).toBe(false);
  });
  it('too many rows fails', () => {
    expect(fit({ rows: [{ label: 'a' }, { label: 'b' }, { label: 'c' }] }, schema).ok).toBe(false);
  });
});

/* ------------------------------------------------------------ checkCard */

describe('checkCard', () => {
  const good = () => ({ ...card('pipeline'), tags: ['deal', 'metrics'] });
  it('passes a good card unchanged', () => {
    const { card: c, problems } = checkCard(good());
    expect(problems).toEqual([]);
    expect(c).toEqual(good());
  });
  it('singleton defaults to true and uses_model to false', () => {
    const { singleton: _s, uses_model: _u, ...rest } = good();
    const { card: c } = checkCard(rest);
    expect(c?.singleton).toBe(true);
    expect(c?.uses_model).toBe(false);
  });
  it('keeps an explicit singleton false and uses_model true', () => {
    const { card: c } = checkCard({ ...good(), singleton: false, uses_model: true });
    expect(c).toMatchObject({ singleton: false, uses_model: true });
  });
  it('keeps accepts and params when they are objects', () => {
    const { card: c } = checkCard({ ...good(), accepts: { type: 'object' }, params: { type: 'object' } });
    expect(c?.accepts).toEqual({ type: 'object' });
    expect(c?.params).toEqual({ type: 'object' });
  });
  it('unknown tags are dropped but the card is kept', () => {
    const { card: c, problems } = checkCard({ ...good(), tags: ['deal', 'sparkly', 'mail'] });
    expect(problems).toEqual([]);
    expect(c?.tags).toEqual(['deal', 'mail']);
  });
  it('trims the text fields', () => {
    const { card: c } = checkCard({ ...good(), name: '  Pipeline  ' });
    expect(c?.name).toBe('Pipeline');
  });
  it('does not share arrays with the input', () => {
    const raw = good();
    const { card: c } = checkCard(raw);
    c!.needs.push('x');
    expect(raw.needs).toEqual([]);
  });

  const bad: [string, Record<string, unknown>][] = [
    ['key with capitals', { key: 'Pipeline' }],
    ['key with a space', { key: 'my widget' }],
    ['empty key', { key: '' }],
    ['key over 40 characters', { key: 'a'.repeat(41) }],
    ['key that is not a string', { key: 7 }],
    ['empty name', { name: '   ' }],
    ['name over 60 characters', { name: 'n'.repeat(61) }],
    ['use_when over 20 words', { use_when: Array.from({ length: 21 }, () => 'w').join(' ') }],
    ['use_when that is not a string', { use_when: 5 }],
    ['shows over 12 words', { shows: Array.from({ length: 13 }, () => 'w').join(' ') }],
    ['needs that is not a list of strings', { needs: ['gmail', 3] }],
    ['tags that is not a list', { tags: 'deal' }],
    ['size with a zero width', { size: { w: 0, h: 100 } }],
    ['size with a missing height', { size: { w: 100 } }],
    ['size that is not an object', { size: 300 }],
    ['singleton that is not a boolean', { singleton: 'yes' }],
    ['uses_model that is not a boolean', { uses_model: 1 }],
    ['accepts that is not an object', { accepts: 'any' }],
    ['params that is an array', { params: [] }],
  ];
  it.each(bad)('skips the card for %s', (_n, over) => {
    const { card: c, problems } = checkCard({ ...good(), ...over });
    expect(c).toBeNull();
    expect(problems.length).toBeGreaterThan(0);
  });
  it('accepts a name of exactly 60 characters and a use_when of exactly 20 words', () => {
    const { card: c } = checkCard({ ...good(), name: 'n'.repeat(60), use_when: Array.from({ length: 20 }, () => 'w').join(' ') });
    expect(c).not.toBeNull();
  });
  it.each([null, undefined, 'card', 5, []])('refuses %s as not an object', (raw) => {
    expect(checkCard(raw)).toEqual({ card: null, problems: ['not an object'] });
  });
});

/* -------------------------------------------------------- createCatalog */

function port(initial: unknown[], version = 'v1') {
  const state = { list: initial, version, widgetsCalls: 0, versionCalls: 0, failWidgets: false, failVersion: false };
  const p: CatalogPort = {
    widgets: () => { state.widgetsCalls++; if (state.failWidgets) throw new Error('down'); return state.list as WidgetCard[]; },
    version: () => { state.versionCalls++; if (state.failVersion) throw new Error('down'); return state.version; },
  };
  return { p, state };
}
const traceLog = () => { const log: { step: string; detail: Record<string, unknown> }[] = []; return { log, trace: (step: string, detail: Record<string, unknown>) => { log.push({ step, detail }); } }; };

describe('createCatalog', () => {
  it('reads the cards in catalog order and finds one by key', () => {
    const { p } = port([card('a'), card('b')]);
    const c = createCatalog(p);
    expect(c.present).toBe(true);
    expect(keys(c.cards())).toEqual(['a', 'b']);
    expect(c.card('b')?.key).toBe('b');
    expect(c.card('zzz')).toBeUndefined();
  });
  it('with no port it is not present and empty', () => {
    const c = createCatalog(undefined);
    expect(c.present).toBe(false);
    expect(c.cards()).toEqual([]);
    expect(c.card('a')).toBeUndefined();
  });
  it('a bad card in a list is skipped with a catalog_card_skipped trace and the rest are kept', () => {
    const { p } = port([card('a'), { ...card('bad'), size: { w: 0, h: 0 } }, card('c')]);
    const { log, trace } = traceLog();
    const c = createCatalog(p, trace);
    expect(keys(c.cards())).toEqual(['a', 'c']);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ step: 'catalog_card_skipped', detail: { key: 'bad', problems: ['size'] } });
  });
  it('a record that is not even an object is skipped, not fatal', () => {
    const { p } = port([card('a'), null, 'oops', card('c')]);
    const { log, trace } = traceLog();
    expect(keys(createCatalog(p, trace).cards())).toEqual(['a', 'c']);
    expect(log.filter((l) => l.step === 'catalog_card_skipped')).toHaveLength(2);
  });
  it('a list that is not a list reads as empty', () => {
    const { p } = port([]);
    (p as unknown as { widgets: () => unknown }).widgets = () => ({ not: 'a list' });
    expect(createCatalog(p).cards()).toEqual([]);
  });
  it('a duplicate key keeps the first card and skips the second with a trace', () => {
    const { p } = port([card('a', { name: 'First' }), card('a', { name: 'Second' })]);
    const { log, trace } = traceLog();
    const c = createCatalog(p, trace);
    expect(c.cards()).toHaveLength(1);
    expect(c.card('a')?.name).toBe('First');
    expect(log[0]).toMatchObject({ step: 'catalog_card_skipped', detail: { problems: ['duplicate key'] } });
  });
  it('caches on version(): widgets() is not called again until the version changes', () => {
    const { p, state } = port([card('a')]);
    const c = createCatalog(p);
    c.cards(); c.cards(); c.card('a'); c.card('b');
    expect(state.widgetsCalls).toBe(1);
    state.list = [card('a'), card('b')];
    c.cards();
    expect(state.widgetsCalls).toBe(1);
    state.version = 'v2';
    expect(keys(c.cards())).toEqual(['a', 'b']);
    expect(state.widgetsCalls).toBe(2);
    c.cards(); c.card('a');
    expect(state.widgetsCalls).toBe(2);
  });
  it('checks each card once per version, not once per read', () => {
    const { p } = port([{ ...card('bad'), size: 1 }]);
    const { log, trace } = traceLog();
    const c = createCatalog(p, trace);
    c.cards(); c.cards(); c.card('bad');
    expect(log).toHaveLength(1);
  });
  it('a port whose widgets() throws reads as empty and traces it', () => {
    const { p, state } = port([card('a')]);
    state.failWidgets = true;
    const { log, trace } = traceLog();
    const c = createCatalog(p, trace);
    expect(c.cards()).toEqual([]);
    expect(c.card('a')).toBeUndefined();
    expect(log[0]).toMatchObject({ step: 'catalog_failed', detail: { part: 'widgets' } });
  });
  it('a port whose version() throws reads as empty and traces it', () => {
    const { p, state } = port([card('a')]);
    state.failVersion = true;
    const { log, trace } = traceLog();
    const c = createCatalog(p, trace);
    expect(c.cards()).toEqual([]);
    expect(log[0]).toMatchObject({ step: 'catalog_failed', detail: { part: 'version' } });
  });
  it('recovers when the port works again', () => {
    const { p, state } = port([card('a')]);
    state.failWidgets = true;
    const c = createCatalog(p);
    expect(c.cards()).toEqual([]);
    state.failWidgets = false;
    expect(keys(c.cards())).toEqual(['a']);
  });
});

/* ------------------------------------------- needs, keys and digests */

describe('needMet and missingNeeds', () => {
  it('maps the recipe names onto the access names the app uses', () => {
    expect(needMet('gcal', ['calendar'])).toBe(true);
    expect(needMet('gmail', ['mail'])).toBe(true);
    expect(needMet('gdrive', ['drive'])).toBe(true);
  });
  it('accepts the recipe name itself', () => {
    expect(needMet('gcal', ['gcal'])).toBe(true);
    expect(needMet('gmail', ['gmail'])).toBe(true);
    expect(needMet('gdrive', ['gdrive'])).toBe(true);
  });
  it('google covers calendar, mail and drive', () => {
    for (const n of ['gcal', 'gmail', 'gdrive']) expect(needMet(n, ['google'])).toBe(true);
  });
  it('is not met by another connection', () => {
    expect(needMet('gcal', ['mail', 'drive'])).toBe(false);
    expect(needMet('gmail', [])).toBe(false);
    expect(needMet('gdrive', ['calendar'])).toBe(false);
  });
  it('a need the table does not know must match by its own name', () => {
    expect(needMet('slack', ['slack'])).toBe(true);
    expect(needMet('slack', ['google'])).toBe(false);
    expect(needMet('page', ['page'])).toBe(true);
    expect(needMet('page', ['google'])).toBe(false);
  });
  it('missingNeeds lists what is not connected, in the card order', () => {
    expect(missingNeeds({ needs: ['gcal', 'gmail', 'gdrive'] }, ['calendar'])).toEqual(['gmail', 'gdrive']);
    expect(missingNeeds({ needs: ['gcal'] }, ['calendar'])).toEqual([]);
    expect(missingNeeds({ needs: [] }, [])).toEqual([]);
  });
});

describe('recipeKeyOf', () => {
  const w = (data: Record<string, unknown>) => ({ ...widget('w', 'x'), data });
  it('reads a string recipe', () => { expect(recipeKeyOf(w({ recipe: 'today' }))).toBe('today'); });
  it('reads a recipe object with a key', () => { expect(recipeKeyOf(w({ recipe: { key: 'today', name: 'Today' } }))).toBe('today'); });
  it('is undefined for no recipe, a recipe object with no key, or a recipe that is a number', () => {
    expect(recipeKeyOf(w({}))).toBeUndefined();
    expect(recipeKeyOf(w({ recipe: { name: 'Today' } }))).toBeUndefined();
    expect(recipeKeyOf(w({ recipe: 4 }))).toBeUndefined();
  });
  it('is undefined for no item', () => { expect(recipeKeyOf(undefined)).toBeUndefined(); });
});

describe('widgetKeysOn', () => {
  it('lists the widgets on the board', () => {
    expect(widgetKeysOn(board([widget('w1', 'today'), widget('w2', 'priorities')])).sort()).toEqual(['priorities', 'today']);
  });
  it('lists a key once even with a second copy', () => {
    expect(widgetKeysOn(board([widget('w1', 'today'), widget('w2', 'today')]))).toEqual(['today']);
  });
  it('finds a widget by its item even when the snapshot map does not list it', () => {
    expect(widgetKeysOn(board([widget('w1', 'today')], { widgets: {} }))).toEqual(['today']);
  });
  it('ignores a map entry whose item is gone', () => {
    expect(widgetKeysOn(board([], { widgets: { today: 'gone' } }))).toEqual([]);
  });
  it('ignores items that are not widgets', () => {
    expect(widgetKeysOn(board([item('s1')]))).toEqual([]);
  });
  it('is empty for a board with no widgets field', () => {
    const b = board([]);
    delete (b as { widgets?: unknown }).widgets;
    expect(widgetKeysOn(b)).toEqual([]);
  });
});

describe('digestFresh (30 minute staleness)', () => {
  const d = (over: Partial<WidgetDigest> = {}): WidgetDigest => ({ text: '3 meetings', state: 'ok', fresh_at: T0 - 5 * MIN, ...over });
  it('is true for a loaded digest fetched a few minutes ago', () => { expect(digestFresh(d(), T0)).toBe(true); });
  it('is true at exactly 30 minutes', () => { expect(digestFresh(d({ fresh_at: T0 - 30 * MIN }), T0)).toBe(true); });
  it('is false past 30 minutes', () => { expect(digestFresh(d({ fresh_at: T0 - 30 * MIN - 1 }), T0)).toBe(false); });
  it('the limit is thirty minutes', () => { expect(WIDGET_LIMITS.digest_stale_ms).toBe(30 * MIN); });
  it.each(['empty', 'disconnected', 'loading'] as const)('is false when the state is %s', (state) => {
    expect(digestFresh(d({ state }), T0)).toBe(false);
  });
  it('is false when it was never fetched', () => { expect(digestFresh(d({ fresh_at: null }), T0)).toBe(false); });
  it('is false for no digest', () => { expect(digestFresh(undefined, T0)).toBe(false); });
});

/* ------------------------------------------------------- shortlist */

describe('shortlistWidgets: the four filters', () => {
  const ctx = (over: Partial<Parameters<typeof shortlistWidgets>[1]> = {}) => ({ tags: ['deal'], on_board: [] as string[], connected: ['google'], blocked: [] as string[], ...over });
  const cat = [card('a'), card('b')];

  it('1. a singleton already on the board is left out', () => {
    expect(keys(shortlistWidgets(cat, ctx({ on_board: ['a'] })))).toEqual(['b']);
  });
  it('1. a card that is not a singleton stays when one is on the board', () => {
    expect(keys(shortlistWidgets([card('a', { singleton: false }), card('b')], ctx({ on_board: ['a', 'b'] })))).toEqual(['a']);
  });
  it('2. a card whose connection is missing is left out', () => {
    expect(keys(shortlistWidgets([card('a', { needs: ['gdrive'] }), card('b')], ctx({ connected: ['mail'] })))).toEqual(['b']);
  });
  it('2. a card whose connections are all there stays, under the app\'s names', () => {
    const c = card('a', { needs: ['gmail', 'gcal'] });
    expect(keys(shortlistWidgets([c], ctx({ connected: ['mail', 'calendar'] })))).toEqual(['a']);
    expect(shortlistWidgets([c], ctx({ connected: ['mail'] }))).toEqual([]);
  });
  it('3. a blocked key is left out', () => {
    expect(keys(shortlistWidgets(cat, ctx({ blocked: ['b'] })))).toEqual(['a']);
  });
  it('4. a card with no tag matching the context is left out', () => {
    expect(keys(shortlistWidgets([card('a', { tags: ['hiring'] }), card('b')], ctx()))).toEqual(['b']);
  });
  it('4. a card with no tags at all is never shortlisted', () => {
    expect(shortlistWidgets([card('a', { tags: [] })], ctx())).toEqual([]);
  });
  it('4. a context with no tags shortlists nothing', () => {
    expect(shortlistWidgets(cat, ctx({ tags: [] }))).toEqual([]);
  });
  it('4. a context tag outside the vocabulary matches nothing', () => {
    expect(shortlistWidgets([card('a', { tags: ['sparkly'] })], ctx({ tags: ['sparkly'] }))).toEqual([]);
  });
  it('all four together', () => {
    const all = [
      card('on_board'), card('needs_drive', { needs: ['gdrive'] }), card('blocked'), card('off_topic', { tags: ['hiring'] }), card('ok'),
    ];
    expect(keys(shortlistWidgets(all, ctx({ on_board: ['on_board'], connected: ['mail'], blocked: ['blocked'] })))).toEqual(['ok']);
  });
  it('an empty catalog gives an empty list', () => { expect(shortlistWidgets([], ctx())).toEqual([]); });
});

describe('shortlistWidgets: scoring', () => {
  const ctx = (tags: string[], over: Partial<Parameters<typeof shortlistWidgets>[1]> = {}) => ({ tags, on_board: [] as string[], connected: ['google'], blocked: [] as string[], ...over });

  it('more matching tags come first', () => {
    const cat = [card('one', { tags: ['deal'] }), card('three', { tags: ['deal', 'daily', 'mail'] }), card('two', { tags: ['deal', 'daily'] })];
    expect(keys(shortlistWidgets(cat, ctx(['deal', 'daily', 'mail'])))).toEqual(['three', 'two', 'one']);
  });
  it('at the same count, a case kind beats a rhythm tag beats a content tag, whatever the catalog order', () => {
    const cat = [card('content', { tags: ['calendar'] }), card('rhythm', { tags: ['daily'] }), card('case', { tags: ['deal'] })];
    expect(keys(shortlistWidgets(cat, ctx(['calendar', 'daily', 'deal'])))).toEqual(['case', 'rhythm', 'content']);
  });
  it('at the same count and kind, catalog order decides', () => {
    const cat = [card('first', { tags: ['deal'] }), card('second', { tags: ['hiring'] }), card('third', { tags: ['deal'] })];
    expect(keys(shortlistWidgets(cat, ctx(['deal', 'hiring'])))).toEqual(['first', 'second', 'third']);
  });
  it('count is the first key: two content tags beat one case tag', () => {
    const cat = [card('case', { tags: ['deal'] }), card('two_content', { tags: ['mail', 'calendar'] })];
    expect(keys(shortlistWidgets(cat, ctx(['deal', 'mail', 'calendar'])))).toEqual(['two_content', 'case']);
  });
  it('a repeated tag on a card counts once', () => {
    const cat = [card('twice', { tags: ['deal', 'deal'] }), card('mixed', { tags: ['deal', 'daily'] })];
    expect(keys(shortlistWidgets(cat, ctx(['deal', 'daily'])))).toEqual(['mixed', 'twice']);
  });
  it('returns five at most by default', () => {
    const cat = Array.from({ length: 12 }, (_, i) => card(`c${i}`));
    expect(shortlistWidgets(cat, ctx(['deal']))).toHaveLength(5);
    expect(keys(shortlistWidgets(cat, ctx(['deal'])))).toEqual(['c0', 'c1', 'c2', 'c3', 'c4']);
  });
  it('the limit is five in the shared constants', () => { expect(WIDGET_LIMITS.candidates).toBe(5); });
  it('`max` lowers the limit', () => {
    const cat = Array.from({ length: 6 }, (_, i) => card(`c${i}`));
    expect(shortlistWidgets(cat, ctx(['deal'], { max: 2 }))).toHaveLength(2);
  });
  it('does not change the catalog it is given', () => {
    const cat = [card('b', { tags: ['mail'] }), card('a', { tags: ['deal', 'mail'] })];
    shortlistWidgets(cat, ctx(['deal', 'mail']));
    expect(keys(cat)).toEqual(['b', 'a']);
  });
});

describe('shortlistWidgets: at size (spec section 7)', () => {
  const CTX = { tags: ['deal', 'board_meeting', 'daily', 'mail'], on_board: [] as string[], connected: ['gcal', 'gmail', 'gdrive'], blocked: [] as string[] };
  const catalog = syntheticCatalog(60);

  it('60 cards: five at most, the same five keys in the same order on a second run', () => {
    const first = shortlistWidgets(catalog, CTX);
    const second = shortlistWidgets(catalog, CTX);
    expect(first.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThanOrEqual(5);
    expect(keys(second)).toEqual(keys(first));
  });
  it('gives the same five when the same catalog is built again', () => {
    expect(keys(shortlistWidgets(syntheticCatalog(60), CTX))).toEqual(keys(shortlistWidgets(catalog, CTX)));
  });
  it('is reproducible: the synthetic catalog is 60 cards that all pass checkCard', () => {
    expect(catalog).toHaveLength(60);
    expect(catalog.every((c) => checkCard(c).card !== null)).toBe(true);
  });
  it('one call takes under one millisecond on average over 200 calls', () => {
    shortlistWidgets(catalog, CTX); // the first call may be slow; it is not what is measured
    const runs = 200;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) shortlistWidgets(catalog, CTX);
    const mean = (performance.now() - t0) / runs;
    expect(mean).toBeLessThan(1);
  });
});

/* ------------------------------------------------------- contextTags */

describe('contextTags', () => {
  // Tuesday 10:00, nothing on the calendar: a quiet situation to add to.
  const base = () => withSit(sit(), { now: { part: 'afternoon', weekday: 'Tuesday' }, calendar: { week_kind: 'normal', minutes_to_next: null, just_ended: null, in_meeting: null } });
  const tags = (over: Partial<Parameters<typeof contextTags>[0]> = {}) => contextTags({ situation: base(), ...over });

  it('a quiet afternoon with nothing said has no tags', () => { expect(tags()).toEqual([]); });
  it('role: a customer, a board member and an investor', () => {
    expect(tags({ role: 'customer' })).toEqual(['customer']);
    expect(tags({ role: 'board' })).toEqual(['board_meeting']);
    expect(tags({ role: 'investor' })).toEqual(['fundraise']);
  });
  it('other roles add nothing', () => { expect(tags({ role: 'peer' })).toEqual([]); });
  it('week kind: board week and launch week', () => {
    expect(contextTags({ situation: withSit(base(), { calendar: { week_kind: 'board_week' } }) })).toEqual(['board_meeting']);
    expect(contextTags({ situation: withSit(base(), { calendar: { week_kind: 'launch' } }) })).toEqual(['launch']);
  });
  it('a private move is about people', () => { expect(tags({ private: true })).toEqual(['people']); });
  it.each<[string, string]>([
    ['Redwood renewal terms', 'deal'], ['We should hire a candidate', 'hiring'], ['Board deck for Friday', 'board_meeting'],
    ['The term sheet is in', 'fundraise'], ['Launch is on Thursday', 'launch'], ['Sev 1 outage this morning', 'incident'],
    ['Prep my 1:1 with Priya', 'people'], ['Which doc has the draft?', 'files'], ['Add it to my tasks', 'tasks'],
    ['Our okrs for Q1', 'goals'], ['Check the churn numbers', 'metrics'], ['Save this link', 'links'],
  ])('words: "%s" gives %s', (text, tag) => {
    expect(tags({ text })).toContain(tag);
  });
  it('words are read case-blind and only as whole words', () => {
    expect(tags({ text: 'RENEWAL' })).toContain('deal');
    expect(tags({ text: 'the landlord' })).toEqual([]);
  });
  it('a few words can give several tags', () => {
    expect(tags({ text: 'Renewal pricing doc for the board deck' })).toEqual(expect.arrayContaining(['deal', 'board_meeting', 'files']));
  });
  it('hour: before work and morning are daily; afternoon is not', () => {
    expect(contextTags({ situation: withSit(base(), { now: { part: 'before_work' } }) })).toEqual(['daily']);
    expect(contextTags({ situation: withSit(base(), { now: { part: 'morning' } }) })).toEqual(['daily']);
    expect(contextTags({ situation: withSit(base(), { now: { part: 'afternoon' } }) })).toEqual([]);
  });
  it('Monday is weekly', () => {
    expect(contextTags({ situation: withSit(base(), { now: { weekday: 'Monday' } }) })).toEqual(['weekly']);
  });
  it('a meeting within the hour is meeting prep; one far off is not', () => {
    expect(contextTags({ situation: withSit(base(), { calendar: { minutes_to_next: 45 } }) })).toEqual(['meeting_prep']);
    expect(contextTags({ situation: withSit(base(), { calendar: { minutes_to_next: 60 } }) })).toEqual(['meeting_prep']);
    expect(contextTags({ situation: withSit(base(), { calendar: { minutes_to_next: 61 } }) })).toEqual([]);
  });
  it('a meeting that just ended is follow up', () => {
    const ref = { id: 'e', title: 'Sync', start: T0 - HOUR, end: T0 - 5 * MIN, external: false };
    expect(contextTags({ situation: withSit(base(), { calendar: { just_ended: ref } }) })).toEqual(['follow_up']);
  });
  it('first week', () => { expect(tags({ first_week: true })).toEqual(['first_week']); });
  it('source: mail, calendar and board', () => {
    expect(tags({ source: 'mail' })).toEqual(['mail']);
    expect(tags({ source: 'calendar' })).toEqual(['meeting_prep', 'calendar']);
    expect(tags({ source: 'board' })).toEqual(['tasks']);
  });
  it('other sources add nothing', () => {
    for (const source of ['chat', 'ask', 'insight'] as const) expect(tags({ source })).toEqual([]);
  });
  it('output is in vocabulary order, whatever order the inputs arrive in', () => {
    const out = contextTags({
      situation: withSit(base(), { now: { part: 'morning', weekday: 'Monday' }, calendar: { week_kind: 'launch', minutes_to_next: 20 } }),
      source: 'mail', role: 'customer', text: 'renewal doc', first_week: true,
    });
    const order = out.map((t) => WIDGET_TAGS.indexOf(t));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(out).toEqual(['customer', 'deal', 'launch', 'daily', 'weekly', 'meeting_prep', 'first_week', 'mail', 'files'].filter((t) => out.includes(t)));
    expect(new Set(out).size).toBe(out.length);
  });
  it('every tag it returns is in the vocabulary', () => {
    const out = contextTags({ situation: withSit(base(), { now: { part: 'morning', weekday: 'Monday' } }), source: 'calendar', text: 'renewal hire launch incident 1:1 doc task goal metric link', first_week: true, private: true });
    expect(out.every((t) => WIDGET_TAGS.includes(t))).toBe(true);
  });
  it('the vocabulary groups hold the spec\'s names', () => {
    expect([...CASE_TAGS]).toEqual(['customer', 'deal', 'hiring', 'board_meeting', 'fundraise', 'launch', 'incident', 'people']);
    expect([...RHYTHM_TAGS]).toEqual(['daily', 'weekly', 'meeting_prep', 'follow_up', 'first_week']);
    expect([...CONTENT_TAGS]).toEqual(['calendar', 'mail', 'files', 'tasks', 'goals', 'metrics', 'links']);
  });
});

/* -------------------------------------------- describeShortlist, widgetAsked */

describe('describeShortlist', () => {
  it('is empty when there is no candidate', () => { expect(describeShortlist([])).toBe(''); });
  it('gives one widget_new line per candidate, under a heading', () => {
    const text = describeShortlist([...SIM_EXTRA_CARDS]);
    const lines = text.split('\n');
    expect(lines[0]).toBe('Could add:');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('- widget_new:pipeline (Deals by stage, when a deal or renewal is being worked)');
    expect(lines[2]).toMatch(/^- widget_new:hiring_loop \(Candidates by stage, /);
  });
  it('five candidates make six lines at most', () => {
    expect(describeShortlist(syntheticCatalog(5)).split('\n')).toHaveLength(6);
  });
});

describe('widgetAsked', () => {
  const all = [...SIM_CATALOG, ...SIM_EXTRA_CARDS];
  it('"add the hiring widget" finds hiring_loop', () => { expect(widgetAsked('add the hiring widget', all)?.key).toBe('hiring_loop'); });
  it('works with other asking words and punctuation', () => {
    expect(widgetAsked('Please show me the pipeline widget.', all)?.key).toBe('pipeline');
    expect(widgetAsked('Can I have the Waiting on widget?', all)?.key).toBe('waiting_on');
  });
  it('a longer name beats a shorter overlap', () => {
    expect(widgetAsked('add the morning brief widget', all)?.key).toBe('morning_brief');
  });
  it('a sentence without the word widget finds nothing', () => {
    expect(widgetAsked('add the hiring loop to my board', all)).toBeNull();
    expect(widgetAsked('the pipeline is slipping', all)).toBeNull();
  });
  it('the word widget without a request finds nothing', () => {
    expect(widgetAsked('the hiring widget looks odd', all)).toBeNull();
  });
  it('an ambiguous one finds nothing', () => {
    const two = [card('hiring_loop', { name: 'Hiring loop' }), card('hiring_plan', { name: 'Hiring plan' })];
    expect(widgetAsked('add the hiring widget', two)).toBeNull();
  });
  it('a name that matches no card finds nothing', () => { expect(widgetAsked('add the zebra widget', all)).toBeNull(); });
  it('only filler words after the verb finds nothing', () => { expect(widgetAsked('add the widget', all)).toBeNull(); });
  it('finds nothing in an empty catalog', () => { expect(widgetAsked('add the hiring widget', [])).toBeNull(); });
});

/* ----------------------------------------------------------- SIM_CATALOG */

describe('SIM_CATALOG', () => {
  it('has exactly ten cards', () => { expect(SIM_CATALOG).toHaveLength(10); });
  it('has the ten keys of the app\'s recipes, in order', () => {
    expect(keys(SIM_CATALOG)).toEqual(['today', 'upcoming_meetings', 'morning_brief', 'flagged_inbox', 'waiting_on', 'relevant_files', 'doc_in_focus', 'priorities', 'weekly_focus', 'getting_started']);
  });
  it.each(SIM_CATALOG.map((c) => [c.key, c] as const))('%s passes checkCard unchanged', (_k, c) => {
    const r = checkCard(c);
    expect(r.problems).toEqual([]);
    expect(r.card).toEqual(c);
  });
  it('the extra cards pass checkCard unchanged too', () => {
    for (const c of SIM_EXTRA_CARDS) expect(checkCard(c).card).toEqual(c);
    expect(keys(SIM_EXTRA_CARDS)).toEqual(['pipeline', 'hiring_loop']);
  });
  it('reads whole through createCatalog', () => {
    const c = createCatalog({ widgets: () => SIM_CATALOG, version: () => '1' });
    expect(c.cards()).toHaveLength(10);
  });
});

/* ------------------------------------------------------------- ledger */

describe('the widget ledger', () => {
  const TZ = 'America/Los_Angeles';
  const make = (start = T0) => { const { clock, store } = freshStore(start); return { clock, ledger: createWidgetLedger(store, TZ) }; };

  it('records an event and reads it back with an id', () => {
    const { ledger } = make();
    const e = ledger.record({ at: T0, key: 'pipeline', event: 'proposed', move_id: 'mv1', tags: ['deal'] });
    expect(e.id).toMatch(/^we/);
    expect(ledger.events()).toEqual([e]);
  });
  it('events come back in time order', () => {
    const { ledger } = make();
    ledger.record({ at: T0 + 2 * MIN, key: 'b', event: 'added' });
    ledger.record({ at: T0, key: 'a', event: 'added' });
    expect(ledger.events().map((e) => e.key)).toEqual(['a', 'b']);
  });
  it('keyOfMove finds the key a move proposed', () => {
    const { ledger } = make();
    ledger.record({ at: T0, key: 'pipeline', event: 'proposed', move_id: 'mv1' });
    ledger.record({ at: T0, key: 'hiring_loop', event: 'proposed', move_id: 'mv2' });
    expect(ledger.keyOfMove('mv2')).toBe('hiring_loop');
    expect(ledger.keyOfMove('nope')).toBeUndefined();
  });

  describe('proposedToday', () => {
    it('counts only proposals', () => {
      const { ledger } = make();
      ledger.record({ at: T0, key: 'a', event: 'proposed' });
      ledger.record({ at: T0, key: 'b', event: 'added' });
      ledger.record({ at: T0, key: 'c', event: 'accepted' });
      expect(ledger.proposedToday(T0)).toBe(1);
    });
    it('counts by the local day in the given timezone, not the UTC day', () => {
      // 23:30 and 00:30 Pacific are the same UTC day but two Pacific days.
      const lateMonday = la(2026, 12, 14, 23, 30);
      const earlyTuesday = la(2026, 12, 15, 0, 30);
      const { ledger } = make(earlyTuesday);
      ledger.record({ at: lateMonday, key: 'a', event: 'proposed' });
      expect(ledger.proposedToday(earlyTuesday)).toBe(0);
      expect(ledger.proposedToday(lateMonday)).toBe(1);
      ledger.record({ at: earlyTuesday, key: 'b', event: 'proposed' });
      expect(ledger.proposedToday(earlyTuesday)).toBe(1);
      expect(ledger.proposedToday(la(2026, 12, 15, 18, 0))).toBe(1);
    });
    it('yesterday\'s proposal is not today\'s', () => {
      const { ledger } = make();
      ledger.record({ at: T0 - DAY, key: 'a', event: 'proposed' });
      expect(ledger.proposedToday(T0)).toBe(0);
    });
    it('a different timezone gives a different day', () => {
      const { clock, store } = freshStore();
      const tokyo = createWidgetLedger(store, 'Asia/Tokyo');
      void clock;
      // 10:00 Pacific on the 15th is 03:00 on the 16th in Tokyo. 20:00 Pacific on the 14th is 13:00 on the 15th there.
      tokyo.record({ at: la(2026, 12, 14, 20, 0), key: 'a', event: 'proposed' });
      expect(tokyo.proposedToday(T0)).toBe(0);
      expect(tokyo.proposedToday(la(2026, 12, 14, 22, 0))).toBe(1);
    });
  });

  describe('blocked', () => {
    it('a removal blocks the key for 30 days', () => {
      const { ledger, clock } = make();
      ledger.record({ at: T0, key: 'pipeline', event: 'removed' });
      expect(ledger.blocked(T0)).toEqual(['pipeline']);
      clock.set(T0 + 29 * DAY);
      expect(ledger.blocked(T0 + 29 * DAY)).toEqual(['pipeline']);
    });
    it('a decline blocks the key for 30 days', () => {
      const { ledger } = make();
      ledger.record({ at: T0 - 9 * DAY, key: 'pipeline', event: 'declined' });
      expect(ledger.blocked(T0)).toEqual(['pipeline']);
    });
    it('and not after 30 days', () => {
      const { ledger, clock } = make();
      ledger.record({ at: T0, key: 'pipeline', event: 'removed' });
      clock.set(T0 + 31 * DAY);
      expect(ledger.blocked(T0 + 31 * DAY)).toEqual([]);
    });
    it('an event recorded with an old time is out of the window even when stored now', () => {
      const { ledger } = make();
      ledger.record({ at: T0 - 31 * DAY, key: 'pipeline', event: 'removed' });
      expect(ledger.blocked(T0)).toEqual([]);
    });
    it('what the person added themselves is always blocked, even after 40 days', () => {
      const { ledger, clock } = make();
      ledger.record({ at: T0, key: 'today', event: 'wanted' });
      clock.set(T0 + 40 * DAY);
      expect(ledger.blocked(T0 + 40 * DAY)).toEqual(['today']);
    });
    it('proposed, added, accepted and row_opened do not block', () => {
      const { ledger } = make();
      for (const event of ['proposed', 'added', 'accepted', 'row_opened'] as const) ledger.record({ at: T0, key: 'k', event });
      expect(ledger.blocked(T0)).toEqual([]);
    });
    it('lists a key once however many times it was removed', () => {
      const { ledger } = make();
      ledger.record({ at: T0, key: 'k', event: 'removed' });
      ledger.record({ at: T0 + MIN, key: 'k', event: 'declined' });
      expect(ledger.blocked(T0 + 2 * MIN)).toEqual(['k']);
    });
  });

  describe('pins', () => {
    it('pin and unpin', () => {
      const { ledger } = make();
      ledger.pin('w1', 'today', T0);
      ledger.pin('w2', 'priorities', T0 + MIN);
      expect(ledger.pinned()).toEqual(['w1', 'w2']);
      ledger.unpin('w1');
      expect(ledger.pinned()).toEqual(['w2']);
    });
    it('pinning twice keeps one pin', () => {
      const { ledger } = make();
      ledger.pin('w1', 'today', T0);
      ledger.pin('w1', 'today', T0 + MIN);
      expect(ledger.pinned()).toEqual(['w1']);
    });
    it('a pin survives 30 days and more, because it is the person\'s choice', () => {
      const { ledger, clock } = make();
      ledger.pin('w1', 'today', T0);
      clock.set(T0 + 31 * DAY);
      expect(ledger.pinned()).toEqual(['w1']);
      clock.set(T0 + 90 * DAY);
      expect(ledger.pinned()).toEqual(['w1']);
    });
    it('other events do not survive 30 days', () => {
      const { ledger, clock } = make();
      ledger.record({ at: T0, key: 'k', event: 'proposed' });
      clock.set(T0 + 31 * DAY);
      expect(ledger.events()).toEqual([]);
    });
  });

  describe('sawTags and tagCounts', () => {
    it('counts each tag each time it is seen', () => {
      const { ledger } = make();
      ledger.sawTags(['deal', 'mail'], T0);
      ledger.sawTags(['deal'], T0 + HOUR);
      expect(ledger.tagCounts()).toEqual({ deal: 2, mail: 1 });
    });
    it('adds up across days', () => {
      const { ledger } = make();
      ledger.sawTags(['deal'], T0);
      ledger.sawTags(['deal', 'daily'], T0 + DAY);
      expect(ledger.tagCounts()).toEqual({ deal: 2, daily: 1 });
    });
    it('seeing no tags records nothing', () => {
      const { ledger } = make();
      ledger.sawTags([], T0);
      expect(ledger.tagCounts()).toEqual({});
    });
    it('starts empty', () => { expect(make().ledger.tagCounts()).toEqual({}); });
    it('forgets a day after 30 days', () => {
      const { ledger, clock } = make();
      ledger.sawTags(['deal'], T0);
      clock.set(T0 + 31 * DAY);
      expect(ledger.tagCounts()).toEqual({});
    });
  });
});
