import { beforeEach, describe, expect, it } from 'vitest';
import {
  CAPS, DEFAULT_BUDGETS, applyOps, compile, inView, isJodys, metaOf, resetIds, resolveProposal, sameBoard, validate, widgetSpot, wordCount,
  type BoardSnapshot, type Item, type Move, type Op, type Rect, type ValidateContext, type WidgetCard,
} from '../src/index.js';
import { local } from '../src/util/time.js';
import { SIM_EXTRA_CARDS } from '../src/sim/catalog.js';
import { DAY, T0, TZ, ZONES, board, item, jodyItem, mv, sit, widget, words } from './helpers.js';

/* ------------------------------------------------------------------ fixtures */

const EVIDENCE = { evidence: ['Rachel Kim at Redwood, renewal terms, $420,000, due Thursday 3:00 pm', 'Your note'], computed: [] as string[], allow: ['Alex Rivera'] };
const FREE_LINE = 'Thursday 3:00 pm is free.';

const card = (key: string, over: Partial<WidgetCard> = {}): WidgetCard => ({
  key, name: key.replace(/_/g, ' '), use_when: 'when it helps', shows: 'some rows', needs: [], tags: ['deal'], size: { w: 300, h: 200 }, singleton: true, uses_model: false, ...over,
});
const LINES = { type: 'object', properties: { lines: { type: 'array', maxItems: 3, items: { type: 'string', maxLength: 80 } }, headline: { type: 'string' } } };
const CARDS: WidgetCard[] = [
  card('pipeline', { name: 'Pipeline', needs: ['gmail'], size: { w: 360, h: 300 }, accepts: LINES, params: { type: 'object', properties: { account: { type: 'string', maxLength: 20 } } } }),
  card('hiring_loop', { name: 'Hiring loop', size: { w: 340, h: 280 } }),
  card('files', { name: 'Files', needs: ['gdrive'] }),
  card('notes_box', { name: 'Notes box', singleton: false }),
];
const cardOf = (k: string) => CARDS.find((c) => c.key === k);
const cardInfo = (k: string) => { const c = cardOf(k); return c ? { name: c.name, size: c.size } : undefined; };

interface CtxOpts { evidence?: string[]; board?: BoardSnapshot; connected?: string[]; shortlist?: string[]; proposed_today?: number; rules?: boolean; }
/** A validate context with the widget rules added, the way the mind adds them each turn. */
function ctx(o: CtxOpts = {}): ValidateContext {
  const b = o.board ?? board([item('u1', { text: 'Review pricing' })]);
  const situation = sit({ board: b, access: { connected: o.connected ?? ['mail', 'calendar', 'drive'], missing: [] } });
  const base: ValidateContext = { board: b, situation, budgets: DEFAULT_BUDGETS, offered: [], evidence: o.evidence ? { ...EVIDENCE, evidence: [...EVIDENCE.evidence, ...o.evidence] } : EVIDENCE };
  return o.rules === false ? base : { ...base, widgets: { card: cardOf, shortlist: o.shortlist ?? ['pipeline', 'hiring_loop', 'files', 'notes_box'], proposed_today: o.proposed_today ?? 0 } };
}
const check = (m: Move, o: CtxOpts = {}) => validate(m, ctx(o));
const rules = (v: { corrections: { rule: string }[] }) => v.corrections.map((c) => c.rule);

const wmv = (over: Record<string, unknown> = {}) => mv('widget', { anchor: { zone: 'now' }, autonomy: 'auto', rung: 2, payload: { recipe: 'pipeline' }, ...over });
const asked = (over: Record<string, unknown> = {}) => wmv({ instructed: true, autonomy: 'auto', rung: 1, ...over });

const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const proposal = (id: string, by = 'jody', state: 'proposed' | 'writing' = 'proposed'): Item => item(id, { type: 'proposal', by, x: 900, y: 600, w: 160, h: 60, data: {}, jody: { move: 'm0', state } });
const tops = (b: BoardSnapshot): Item[] => Object.values(b.items).filter((i) => !i.parent && !['matrix', 'section', 'area'].includes(i.type));

beforeEach(() => resetIds());

/* ------------------------------------------------------------------ widgetSpot */

describe('widgetSpot', () => {
  const SIZE = { w: 200, h: 100 };

  it('beside an item: to its right when that is free', () => {
    const b = board([item('u1', { x: 500, y: 200 })]);
    expect(widgetSpot(b, SIZE, { item: b.items.u1! })).toEqual({ x: 500 + 160 + 12, y: 200 });
  });
  it('beside an item: below when the right is taken', () => {
    const b = board([item('u1', { x: 500, y: 200 }), item('u2', { x: 680, y: 200, w: 300, h: 100 })]);
    const at = widgetSpot(b, SIZE, { item: b.items.u1! });
    expect(at).toEqual({ x: 500, y: 200 + 112 + 12 });
  });
  it('beside an item: never covers anything, even when every side is crowded', () => {
    const anchor = item('u1', { x: 600, y: 300 });
    const crowd = [
      item('r', { x: 772, y: 300, w: 400, h: 120 }), item('d', { x: 600, y: 424, w: 300, h: 300 }),
      item('l', { x: 380, y: 300, w: 212, h: 112 }), item('a', { x: 600, y: 180, w: 300, h: 108 }),
    ];
    const b = board([anchor, ...crowd]);
    const at = widgetSpot(b, SIZE, { item: anchor });
    for (const o of crowd) expect(hit({ ...at, ...SIZE }, o)).toBe(false);
    expect(hit({ ...at, ...SIZE }, anchor)).toBe(false);
  });
  it('inside a section: within the section and clear of what is there', () => {
    const section = item('s1', { type: 'section', x: 500, y: 500, w: 400, h: 300, by: 'you', data: { title: 'Hiring' } });
    const inside = item('u1', { x: 512, y: 512 });
    const b = board([section, inside]);
    const at = widgetSpot(b, SIZE, { section });
    const r = { ...at, ...SIZE };
    expect(r.x).toBeGreaterThanOrEqual(section.x);
    expect(r.y).toBeGreaterThanOrEqual(section.y);
    expect(r.x + r.w).toBeLessThanOrEqual(section.x + section.w);
    expect(r.y + r.h).toBeLessThanOrEqual(section.y + section.h);
    expect(hit(r, inside)).toBe(false);
  });
  it('at the edge of a zone: just to its right when that is free, in view', () => {
    const b = board([]);
    const at = widgetSpot(b, SIZE, { zone: 'now' });
    expect(at).toEqual({ x: ZONES.now.x + ZONES.now.w + 12, y: ZONES.now.y });
  });
  it('at the edge of a zone: never on top of the person\'s items', () => {
    const blocker = item('u1', { x: 1300, y: 200 });
    const b = board([blocker]);
    const at = widgetSpot(b, SIZE, { zone: 'now' });
    expect(hit({ ...at, ...SIZE }, blocker)).toBe(false);
  });
  it('at the edge of a zone: never inside a planning zone', () => {
    const b = board([item('u1', { x: 1300, y: 200 })]);
    for (const zone of Object.keys(ZONES) as (keyof typeof ZONES)[]) {
      const at = widgetSpot(b, { w: 360, h: 320 }, { zone });
      for (const z of Object.values(ZONES)) expect(hit({ ...at, w: 360, h: 320 }, z)).toBe(false);
    }
  });
  it('a zone with nothing named falls back to To sort', () => {
    const b = board([]);
    const at = widgetSpot(b, SIZE, {});
    expect(at).toEqual(widgetSpot(b, SIZE, { zone: 'to_sort' }));
    for (const z of Object.values(ZONES)) expect(hit({ ...at, ...SIZE }, z)).toBe(false);
  });
  it('off screen when nothing in view is free', () => {
    // One person's item as big as the view covers every edge that could be seen.
    const cover = item('big', { x: 0, y: -400, w: 1320, h: 1400 });
    const b = board([cover]);
    const at = widgetSpot(b, SIZE, { zone: 'now' });
    expect(inView(b, { ...at, ...SIZE })).toBe(false);
    expect(hit({ ...at, ...SIZE }, cover)).toBe(false);
  });
  it('does not change the board', () => {
    const b = board([item('u1')]);
    const before = JSON.stringify(b);
    widgetSpot(b, SIZE, { zone: 'now' });
    expect(JSON.stringify(b)).toBe(before);
  });
});

/* ------------------------------------------------------------------ compile */

describe('compile a widget move', () => {
  const B = () => board([item('u1', { x: 500, y: 200, text: 'Review pricing' })]);
  const run = (m: Move, b = B(), over: { metaIn?: 'item' | 'data'; card?: boolean } = {}) =>
    compile(m, b, { now: T0, ...(over.metaIn ? { metaIn: over.metaIn } : {}), ...(over.card === false ? {} : { card: cardInfo }) });
  const addOf = (ops: Op[]) => ops.find((o): o is Extract<Op, { op: 'add' }> => o.op === 'add')!.item;

  describe('instructed (autonomy auto)', () => {
    it('is one add op of a widget item made by jody', () => {
      const c = run(asked());
      expect(c.txn.ops).toHaveLength(1);
      expect(c.txn.ops[0]!.op).toBe('add');
      const it = addOf(c.txn.ops);
      expect(it).toMatchObject({ type: 'widget', by: 'jody', born: T0 });
      expect((it.data as { recipe?: string }).recipe).toBe('pipeline');
      expect(c.created).toEqual([it.id]);
    });
    it('carries Jody\'s meta on the item, or on its data in the other mode', () => {
      const m = asked({ case_id: 'case1' });
      expect(addOf(run(m).txn.ops).jody).toMatchObject({ move: m.id, case: 'case1' });
      const d = addOf(run(m, B(), { metaIn: 'data' }).txn.ops);
      expect(d.jody).toBeUndefined();
      expect((d.data as { jody?: { move: string } }).jody?.move).toBe(m.id);
    });
    it('takes its size from the card', () => {
      expect(addOf(run(asked()).txn.ops)).toMatchObject({ w: 360, h: 300 });
      expect(addOf(run(asked({ payload: { recipe: 'hiring_loop' } })).txn.ops)).toMatchObject({ w: 340, h: 280 });
    });
    it('a size in the payload overrides the card', () => {
      expect(addOf(run(asked({ payload: { recipe: 'pipeline', size: { w: 500, h: 250 } } })).txn.ops)).toMatchObject({ w: 500, h: 250 });
    });
    it('carries params', () => {
      const it = addOf(run(asked({ payload: { recipe: 'pipeline', params: { account: 'work' } } })).txn.ops);
      expect((it.data as { params?: unknown }).params).toEqual({ account: 'work' });
    });
    it('has no params key when none were given', () => {
      expect('params' in addOf(run(asked()).txn.ops).data).toBe(false);
    });
    it('without a card in the options it still adds, at the default widget size', () => {
      const it = addOf(run(asked(), B(), { card: false }).txn.ops);
      expect(it.type).toBe('widget');
      expect(it.w).toBeGreaterThan(0);
      expect(it.h).toBeGreaterThan(0);
    });
    it('lands beside the item it is anchored to', () => {
      const c = run(asked({ anchor: { item: 'u1' } }));
      const it = addOf(c.txn.ops);
      expect(it.x).toBe(500 + 160 + 12);
      expect(it.y).toBe(200);
    });
    it('lands in free space, not on the person\'s items', () => {
      const b = board([item('u1', { x: 1300, y: 180, w: 200, h: 100 }), item('u2', { x: 500, y: 200 })]);
      const it = addOf(run(asked(), b).txn.ops);
      for (const o of tops(b)) expect(hit(it, o)).toBe(false);
    });
    it('has an undo toast', () => {
      const c = run(asked());
      expect(c.presence.toast).toMatchObject({ undo: true });
      expect(c.presence.toast?.title).toBeTruthy();
    });
    it('uses its own words as the toast title', () => {
      expect(run(asked({ words: words('Pipeline is on the board.') })).presence.toast?.title).toBe('Pipeline is on the board.');
    });
    it('the cursor goes to the new widget when it is in view', () => {
      const c = run(asked());
      expect(c.presence.cursor).toEqual([{ to: { item: c.created[0] } }]);
      expect(c.presence.off_screen).toBe(0);
    });
    it('counts a landing off screen in off_screen, with no cursor', () => {
      const cover = item('big', { x: 0, y: -400, w: 1320, h: 1400 });
      const c = run(asked(), board([cover]));
      expect(c.presence.off_screen).toBe(1);
      expect(c.presence.cursor).toEqual([]);
    });
    it('is undoable: applying the transaction and then its inverse restores the board exactly', () => {
      for (const metaIn of ['item', 'data'] as const) {
        const b = B();
        const c = run(asked({ payload: { recipe: 'pipeline', params: { account: 'work' } } }), b, { metaIn });
        const after = applyOps(b, c.txn.ops);
        expect(Object.values(after.items).filter((i) => i.type === 'widget')).toHaveLength(1);
        expect(sameBoard(applyOps(after, c.inverse.ops), b)).toBe(true);
      }
    });
    it('the inverse is a remove of the new widget', () => {
      const c = run(asked());
      expect(c.inverse.ops).toEqual([{ op: 'remove', id: c.created[0]! }]);
    });
    it('does not change the board it is given', () => {
      const b = B();
      const before = JSON.stringify(b);
      run(asked(), b);
      expect(JSON.stringify(b)).toBe(before);
    });
  });

  describe('uninstructed (added with a note)', () => {
    const LINE = 'Deals by stage fits this renewal.';
    const noteOf = (ops: Op[]) => ops.filter((o): o is Extract<Op, { op: 'add' }> => o.op === 'add').map((o) => o.item).find((i) => i.type === 'sticker')!;
    const unasked = (over: Record<string, unknown> = {}) => wmv({ words: words(LINE), ...over });

    it('is two adds: the widget, then a note on it. There is no proposal', () => {
      const c = run(unasked());
      expect(c.txn.ops.map((o) => o.op)).toEqual(['add', 'add']);
      const types = c.txn.ops.map((o) => (o as Extract<Op, { op: 'add' }>).item.type);
      expect(types).toEqual(['widget', 'sticker']);
      expect(Object.values(applyOps(B(), c.txn.ops).items).some((i) => i.type === 'proposal')).toBe(false);
      expect(c.created).toHaveLength(2);
    });
    it('the widget is the same as an asked one: Jody\'s, at the card size, with its recipe', () => {
      const w = addOf(run(unasked()).txn.ops);
      expect(w).toMatchObject({ type: 'widget', by: 'jody', born: T0, w: 360, h: 300 });
      expect((w.data as { recipe: string }).recipe).toBe('pipeline');
    });
    it('the note is a child of the widget, made by Jody, with the line as its text', () => {
      const c = run(unasked());
      const w = addOf(c.txn.ops);
      const n = noteOf(c.txn.ops);
      expect(n.parent).toEqual({ id: w.id });
      expect(n.by).toBe('jody');
      expect(n.data).toMatchObject({ kind: 'note', text: LINE, noteMode: 'always' });
    });
    it('the note is 12 words at most, even when the line is longer', () => {
      const long = 'Deals by stage fits this renewal because three other deals at Redwood are open this month and Thursday is close.';
      expect(wordCount(long)).toBeGreaterThan(CAPS.note);
      const n = noteOf(run(unasked({ words: words(long) })).txn.ops);
      expect(wordCount((n.data as { text: string }).text)).toBeLessThanOrEqual(CAPS.note);
      expect(wordCount((n.data as { text: string }).text)).toBeGreaterThan(0);
    });
    it('the note carries the move\'s meta, in either meta mode', () => {
      const m = unasked({ case_id: 'case1' });
      const n = noteOf(run(m).txn.ops);
      expect(n.jody).toMatchObject({ move: m.id, case: 'case1' });
      const d = noteOf(run(m, B(), { metaIn: 'data' }).txn.ops);
      expect(d.jody).toBeUndefined();
      expect((d.data as { jody?: { move: string } }).jody?.move).toBe(m.id);
    });
    it('the widget and the note carry the same move id', () => {
      const c = run(unasked());
      expect(metaOf(addOf(c.txn.ops))!.move).toBe(metaOf(noteOf(c.txn.ops))!.move);
    });
    it('with no words there is no note: only the widget', () => {
      const c = run(wmv());
      expect(c.txn.ops).toHaveLength(1);
      expect(addOf(c.txn.ops).type).toBe('widget');
    });
    // CORE: compile.ts (case 'widget') tests `text` for truthiness, so words that are only spaces make an empty note.
    it('words that are only spaces are no words: no note', () => {
      expect(run(unasked({ words: words('   ') })).txn.ops).toHaveLength(1);
    });
    it('an asked-for widget has no note, even with words', () => {
      const c = run(asked({ words: words('Pipeline is on the board.') }));
      expect(c.txn.ops).toHaveLength(1);
      expect(c.created).toHaveLength(1);
    });
    it('has an undo toast titled "Jody added a widget", not the note\'s words', () => {
      const t = run(unasked()).presence.toast;
      expect(t).toMatchObject({ undo: true, title: 'Jody added a widget' });
    });
    it('an asked-for widget with no words has the same plain toast title', () => {
      expect(run(asked()).presence.toast?.title).toBe('Jody added a widget');
    });
    it('the transaction is labelled "Jody added a widget", asked or not', () => {
      expect(run(unasked()).txn.label).toBe('Jody added a widget');
      expect(run(asked()).txn.label).toBe('Jody added a widget');
    });
    it('has no change to hold, no expiry and no ghost anywhere', () => {
      const c = run(unasked());
      for (const o of c.txn.ops) {
        const it = (o as Extract<Op, { op: 'add' }>).item;
        expect(metaOf(it)?.change).toBeUndefined();
        expect(metaOf(it)?.expires_at).toBeUndefined();
        expect(metaOf(it)?.state).toBeUndefined();
      }
    });
    it('the note sits on the widget\'s top right corner', () => {
      const c = run(unasked());
      const w = addOf(c.txn.ops);
      const n = noteOf(c.txn.ops);
      expect(n.x).toBe(w.x + w.w - 28);
      expect(n.y).toBe(w.y - 20);
    });
    it('the cursor goes to the widget first when it is in view', () => {
      const c = run(unasked());
      expect(c.presence.cursor[0]).toEqual({ to: { item: c.created[0] } });
      expect(c.presence.off_screen).toBe(0);
    });
    it('is undoable: applying and then the inverse takes both back and restores the board exactly', () => {
      for (const metaIn of ['item', 'data'] as const) {
        const b = B();
        const c = run(unasked({ payload: { recipe: 'pipeline', params: { account: 'work' } } }), b, { metaIn });
        const after = applyOps(b, c.txn.ops);
        expect(Object.values(after.items).filter((i) => i.type === 'widget')).toHaveLength(1);
        expect(Object.values(after.items).filter((i) => i.type === 'sticker')).toHaveLength(1);
        const undone = applyOps(after, c.inverse.ops);
        expect(Object.values(undone.items).some((i) => i.type === 'widget' || i.type === 'sticker')).toBe(false);
        expect(sameBoard(undone, b)).toBe(true);
      }
    });
    it('the inverse removes the note and the widget, nothing else', () => {
      const c = run(unasked());
      expect(c.inverse.ops.every((o) => o.op === 'remove')).toBe(true);
      expect(c.inverse.ops.map((o) => (o as { id: string }).id).sort()).toEqual([...c.created].sort());
    });
    it('does not change the board it is given', () => {
      const b = B();
      const before = JSON.stringify(b);
      run(unasked(), b);
      expect(JSON.stringify(b)).toBe(before);
    });
    it('a landing off screen is counted in off_screen, with no cursor', () => {
      const cover = item('big', { x: 0, y: -400, w: 1320, h: 1400 });
      const c = run(unasked(), board([cover]));
      expect(c.presence.off_screen).toBeGreaterThanOrEqual(1);
      expect(c.presence.cursor).toEqual([]);
    });
  });
});

/* ------------------------------------------------------------------ M14 */

describe('M14: the catalog', () => {
  it('passes a widget in the catalog, offered, with its connections there', () => {
    const v = check(wmv());
    expect(v.move?.kind).toBe('widget');
    expect(v.held).toBe(false);
    expect(v.corrections).toEqual([]);
  });

  describe('the key is in the catalog', () => {
    it('blocks a key the catalog does not list', () => {
      const v = check(wmv({ payload: { recipe: 'does_not_exist' } }), { shortlist: ['does_not_exist'] });
      expect(v.move).toBeNull();
      expect(rules(v)).toEqual(['M14']);
    });
    it('blocks an instructed one just the same', () => {
      expect(check(asked({ payload: { recipe: 'does_not_exist' } })).move).toBeNull();
    });
    it('blocks a payload with no recipe', () => {
      expect(check(wmv({ payload: {} })).move).toBeNull();
    });
  });

  describe('it was in this turn\'s shortlist, or the move is instructed', () => {
    it('blocks an uninstructed widget that was not offered', () => {
      const v = check(wmv(), { shortlist: ['hiring_loop'] });
      expect(v.move).toBeNull();
      expect(rules(v)).toEqual(['M14']);
    });
    it('passes an uninstructed widget that was offered', () => {
      expect(check(wmv(), { shortlist: ['pipeline'] }).move?.kind).toBe('widget');
    });
    it('passes an instructed widget that was not offered', () => {
      expect(check(asked(), { shortlist: [] }).move?.kind).toBe('widget');
    });
  });

  describe('its needs are connected', () => {
    it('blocks when a connection is missing', () => {
      const v = check(wmv(), { connected: ['calendar', 'drive'] });
      expect(v.move).toBeNull();
      expect(rules(v)).toEqual(['M14']);
      expect(v.corrections[0]!.detail).toMatch(/gmail/);
    });
    it('blocks an instructed one too: it cannot work without the connection', () => {
      expect(check(asked(), { connected: [] }).move).toBeNull();
    });
    it('passes when it is connected under the app\'s name or the recipe\'s', () => {
      expect(check(wmv(), { connected: ['mail'] }).move?.kind).toBe('widget');
      expect(check(wmv(), { connected: ['gmail'] }).move?.kind).toBe('widget');
      expect(check(wmv(), { connected: ['google'] }).move?.kind).toBe('widget');
    });
    it('a card that needs nothing passes with nothing connected', () => {
      expect(check(wmv({ payload: { recipe: 'hiring_loop' } }), { connected: [] }).move?.kind).toBe('widget');
    });
    it('a card that needs Drive is blocked without it', () => {
      expect(check(wmv({ payload: { recipe: 'files' } }), { connected: ['mail', 'calendar'] }).move).toBeNull();
      expect(check(wmv({ payload: { recipe: 'files' } }), { connected: ['drive'] }).move?.kind).toBe('widget');
    });
  });

  describe('params fit the card\'s schema', () => {
    it('blocks params that do not fit', () => {
      const v = check(wmv({ payload: { recipe: 'pipeline', params: { account: 5 } } }));
      expect(v.move).toBeNull();
      expect(rules(v)).toEqual(['M14']);
    });
    it('blocks a param that is too long', () => {
      expect(check(wmv({ payload: { recipe: 'pipeline', params: { account: 'a'.repeat(21) } } })).move).toBeNull();
    });
    it('passes params that fit, untouched', () => {
      const v = check(wmv({ payload: { recipe: 'pipeline', params: { account: 'work' } } }));
      expect(v.corrections).toEqual([]);
      expect((v.move as Move & { payload: { params: unknown } }).payload.params).toEqual({ account: 'work' });
    });
    it('drops unknown params with a correction and keeps the move', () => {
      const v = check(wmv({ payload: { recipe: 'pipeline', params: { account: 'work', color: 'red' } } }));
      expect(v.move?.kind).toBe('widget');
      expect((v.move as Move & { payload: { params: unknown } }).payload.params).toEqual({ account: 'work' });
      expect(v.corrections).toHaveLength(1);
      expect(v.corrections[0]).toMatchObject({ rule: 'M14', to: 'widget' });
      expect(v.corrections[0]!.detail).toMatch(/color/);
    });
    it('a card that takes no params has them all dropped, with a correction', () => {
      const v = check(wmv({ payload: { recipe: 'hiring_loop', params: { account: 'work' } } }));
      expect(v.move?.kind).toBe('widget');
      expect('params' in (v.move as Move & { payload: object }).payload).toBe(false);
      expect(rules(v)).toEqual(['M14']);
    });
    it('no params at all is fine', () => {
      expect(check(wmv()).corrections).toEqual([]);
    });
  });

  describe('a singleton is not already on the board', () => {
    const withPipeline = () => board([widget('w1', 'pipeline', { by: 'you' })]);
    it('blocks an uninstructed one', () => {
      const v = check(wmv(), { board: withPipeline() });
      expect(v.move).toBeNull();
      expect(rules(v)).toEqual(['M14']);
      expect(v.corrections[0]!.detail).toMatch(/already/i);
    });
    it('an instructed one becomes an act that brings the existing one into view', () => {
      const b = withPipeline();
      const v = check(asked(), { board: b, evidence: ['Pipeline'] });
      expect(v.move?.kind).toBe('act');
      expect(v.move?.anchor).toEqual({ item: 'w1' });
      expect(v.corrections[0]).toMatchObject({ rule: 'M14', from: 'widget', to: 'act' });
      expect(v.held).toBe(false);
    });
    it('that act adds nothing and, after compile, reveals the existing widget', () => {
      const b = withPipeline();
      const v = check(asked(), { board: b, evidence: ['Pipeline'] });
      const c = compile(v.move!, b, { now: T0 });
      expect(c.txn.ops.some((o) => o.op === 'add')).toBe(false);
      expect(c.presence.reveal).toBe('w1');
      expect(sameBoard(applyOps(b, c.txn.ops), b) || c.txn.ops.every((o) => o.op === 'reorder')).toBe(true);
    });
    it('that act says plainly it is already here', () => {
      const v = check(asked(), { board: withPipeline(), evidence: ['Pipeline'] });
      expect(v.move?.words?.text).toMatch(/already here/i);
    });
    it('finds the existing one by its item when the snapshot map does not list it', () => {
      const b = board([widget('w1', 'pipeline')], { widgets: {} });
      expect(check(asked(), { board: b, evidence: ['Pipeline'] }).move?.anchor).toEqual({ item: 'w1' });
    });
    it('an instructed one is brought into view when the evidence is only what was typed', () => {
      const v = check(asked({ payload: { recipe: 'hiring_loop' } }), { board: board([widget('w1', 'hiring_loop')]), evidence: ['add the hiring widget'] });
      expect(v.move?.kind).toBe('act');
    });
    it('a card that is not a singleton may be added again', () => {
      const b = board([widget('w1', 'notes_box')]);
      expect(check(wmv({ payload: { recipe: 'notes_box' } }), { board: b }).move?.kind).toBe('widget');
    });
    it('passes when a different widget is on the board', () => {
      expect(check(wmv(), { board: board([widget('w1', 'hiring_loop')]) }).move?.kind).toBe('widget');
    });
  });

  describe('a surface anchor', () => {
    it('is moved to a zone', () => {
      const v = check(wmv({ anchor: { surface: 'bubble' } }));
      expect(v.move?.kind).toBe('widget');
      expect(v.move?.anchor).toEqual({ zone: 'to_sort' });
      expect(v.corrections[0]).toMatchObject({ rule: 'M14', to: 'widget' });
    });
    it('a widget anchor is moved to a zone too', () => {
      expect(check(wmv({ anchor: { widget: 'today' } })).move?.anchor).toEqual({ zone: 'to_sort' });
    });
    it('a zone, a section and an item anchor are kept', () => {
      const b = board([item('u1'), item('s1', { type: 'section', x: 500, y: 500, w: 300, h: 300 })]);
      expect(check(wmv({ anchor: { zone: 'later' } }), { board: b }).move?.anchor).toEqual({ zone: 'later' });
      expect(check(wmv({ anchor: { item: 'u1' } }), { board: b }).move?.anchor).toEqual({ item: 'u1' });
      expect(check(wmv({ anchor: { section: 's1' } }), { board: b }).move?.anchor).toEqual({ section: 's1' });
    });
  });

  describe('autonomy follows who asked', () => {
    it('instructed is auto, even when the move arrived as suggest', () => {
      expect(check(wmv({ instructed: true, rung: 1 })).move?.autonomy).toBe('auto');
    });
    it('uninstructed is auto too: Jody adds it, with a note, even when the move arrived as suggest', () => {
      expect(check(wmv({ autonomy: 'suggest' })).move?.autonomy).toBe('auto');
      expect(check(wmv()).move?.autonomy).toBe('auto');
    });
    it('instructed or not, a widget is never a suggestion', () => {
      for (const instructed of [true, false]) for (const autonomy of ['auto', 'suggest', 'ask'] as const)
        expect(check(wmv({ instructed, autonomy })).move?.autonomy).toBe('auto');
    });
  });

  describe('no widgets in the context', () => {
    it('blocks the move: with no catalog nothing is added', () => {
      const v = check(wmv(), { rules: false });
      expect(v.move).toBeNull();
      expect(rules(v)).toEqual(['M14']);
    });
    it('blocks an instructed one too', () => {
      expect(check(asked(), { rules: false }).move).toBeNull();
    });
  });
});

/* ------------------------------------------------------------------ M15 */

describe('M15: the widget budget', () => {
  it('lets the first uninstructed widget of a day through', () => {
    const v = check(wmv(), { proposed_today: 0 });
    expect(v.move?.kind).toBe('widget');
    expect(v.held).toBe(false);
  });
  it('the budget is one a day', () => { expect(CAPS.widgets_unrequested_day).toBe(1); });

  describe('a second one in a day', () => {
    it('is held at rung 2, until a later local day', () => {
      const v = check(wmv({ rung: 2 }), { proposed_today: 1 });
      expect(v.held).toBe(true);
      expect(v.move?.kind).toBe('widget');
      expect(rules(v)).toEqual(['M15']);
      expect(v.until).toBeGreaterThan(T0);
      expect(local(v.until!, TZ).date > local(T0, TZ).date).toBe(true);
    });
    it('is held at rung 3 and above too', () => {
      for (const rung of [3, 4, 5] as const) expect(check(wmv({ rung }), { proposed_today: 1 }).held).toBe(true);
    });
    it('is blocked below rung 2', () => {
      for (const rung of [0, 1] as const) {
        const v = check(wmv({ rung }), { proposed_today: 1 });
        expect(v.move).toBeNull();
        expect(v.held).toBe(false);
        expect(rules(v)).toEqual(['M15']);
      }
    });
    it('more than one already still holds', () => {
      expect(check(wmv({ rung: 2 }), { proposed_today: 3 }).held).toBe(true);
    });
  });

  describe('an unanswered Jody proposal on the board', () => {
    it('holds the widget at rung 2', () => {
      const v = check(wmv({ rung: 2 }), { board: board([item('u1'), proposal('g1')]), proposed_today: 0 });
      expect(v.held).toBe(true);
      expect(rules(v)).toEqual(['M15']);
    });
    it('drops it below rung 2', () => {
      const v = check(wmv({ rung: 1 }), { board: board([item('u1'), proposal('g1')]), proposed_today: 0 });
      expect(v.move).toBeNull();
    });
    it('a proposal that is only being written does not count', () => {
      expect(check(wmv(), { board: board([proposal('g1', 'jody', 'writing')]) }).held).toBe(false);
    });
    it('a proposal that is not Jody\'s does not count', () => {
      expect(check(wmv(), { board: board([proposal('g1', 'you')]) }).held).toBe(false);
    });
    it('a ghost made by one of Jody\'s own propose moves counts', () => {
      const ghost = compile(mv('propose', { anchor: { item: 'u1' }, words: words('Move this to now?') }), board([item('u1')]), { now: T0 });
      const b = applyOps(board([item('u1')]), ghost.txn.ops);
      expect(Object.values(b.items).some((i) => i.type === 'proposal')).toBe(true);
      expect(check(wmv({ payload: { recipe: 'hiring_loop' } }), { board: b }).held).toBe(true);
    });
    it('a widget Jody added without being asked is not an unanswered proposal: the next one waits for the budget, not for it', () => {
      const c = compile(wmv({ words: words('Deals by stage fits this renewal.') }), board([item('u1')]), { now: T0, card: cardInfo });
      const b = applyOps(board([item('u1')]), c.txn.ops);
      expect(check(wmv({ payload: { recipe: 'hiring_loop' } }), { board: b, proposed_today: 0 }).held).toBe(false);
    });
  });

  describe('an instructed widget', () => {
    it('ignores a spent budget', () => {
      const v = check(asked(), { proposed_today: 5 });
      expect(v.move?.kind).toBe('widget');
      expect(v.held).toBe(false);
      expect(v.corrections).toEqual([]);
    });
    it('ignores an unanswered proposal', () => {
      const v = check(asked(), { board: board([proposal('g1')]) });
      expect(v.held).toBe(false);
      expect(v.move?.kind).toBe('widget');
    });
  });

  it('an uninstructed widget that M14 blocks is blocked, not held, even with the budget spent', () => {
    const v = check(wmv({ payload: { recipe: 'nope' } }), { proposed_today: 1 });
    expect(v.move).toBeNull();
    expect(v.held).toBe(false);
    expect(rules(v)).toEqual(['M14']);
  });
});

/* ------------------------------------------------------------------ M16 */

describe('M16: a refresh sets only what the card accepts', () => {
  const withWidget = (recipe = 'pipeline') => board([widget('w1', recipe)]);
  const refresh = (data: Record<string, unknown>, anchor: Record<string, unknown> = { widget: 'pipeline' }, over: Record<string, unknown> = {}) =>
    mv('refresh', { anchor, payload: { data }, ...over });
  const dataOf = (v: { move: Move | null }) => (v.move as Move & { payload: { data: Record<string, unknown> } }).payload.data;

  it('passes data the card accepts, unchanged', () => {
    const v = check(refresh({ lines: [FREE_LINE] }), { board: withWidget() });
    expect(v.move?.kind).toBe('refresh');
    expect(v.corrections).toEqual([]);
    expect(dataOf(v)).toEqual({ lines: [FREE_LINE] });
  });
  it('passes when the widget is named by its item', () => {
    const v = check(refresh({ lines: [FREE_LINE] }, { item: 'w1' }), { board: withWidget() });
    expect(v.move?.kind).toBe('refresh');
    expect(v.corrections).toEqual([]);
  });
  it('refreshing a widget the person added is fine: it is the widget doing its job', () => {
    const v = check(refresh({ lines: [FREE_LINE] }), { board: board([widget('w1', 'pipeline', { by: 'you' })]) });
    expect(v.move?.kind).toBe('refresh');
    expect(rules(v)).toEqual([]);
  });

  describe('unknown keys (WG-8)', () => {
    it('are dropped with a correction and the rest is applied', () => {
      const v = check(refresh({ lines: [FREE_LINE], bogus: 'x' }), { board: withWidget() });
      expect(v.move?.kind).toBe('refresh');
      expect(dataOf(v)).toEqual({ lines: [FREE_LINE] });
      expect(v.corrections).toHaveLength(1);
      expect(v.corrections[0]).toMatchObject({ rule: 'M16', from: 'refresh', to: 'refresh' });
      expect(v.corrections[0]!.detail).toMatch(/bogus/);
    });
    it('keys nested inside are dropped too', () => {
      const nested = { ...LINES, properties: { rows: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' } } } } } };
      const c = [card('pipeline', { accepts: nested })];
      const b = withWidget();
      const input: ValidateContext = { ...ctx({ board: b }), widgets: { card: (k) => c.find((x) => x.key === k), shortlist: [], proposed_today: 0 } };
      const v = validate(refresh({ rows: [{ label: 'a', extra: 1 }] }), input);
      expect(dataOf(v)).toEqual({ rows: [{ label: 'a' }] });
      expect(v.corrections[0]!.detail).toMatch(/rows\/0\/extra/);
    });
    it('when nothing is left the move is blocked', () => {
      const v = check(refresh({ bogus: 'x' }), { board: withWidget() });
      expect(v.move).toBeNull();
      expect(rules(v)).toEqual(['M16']);
    });
  });

  describe('a card without accepts (WG-9)', () => {
    it('is blocked', () => {
      const v = check(refresh({ lines: [FREE_LINE] }, { widget: 'hiring_loop' }), { board: withWidget('hiring_loop') });
      expect(v.move).toBeNull();
      expect(rules(v)).toEqual(['M16']);
    });
    it('even for an instructed refresh', () => {
      expect(check(refresh({ lines: [FREE_LINE] }, { widget: 'hiring_loop' }, { instructed: true }), { board: withWidget('hiring_loop') }).move).toBeNull();
    });
  });

  describe('a widget the catalog does not list', () => {
    it('is blocked for a refresh', () => {
      const v = check(refresh({ lines: [FREE_LINE] }, { widget: 'mystery' }), { board: withWidget('mystery') });
      expect(v.move).toBeNull();
      expect(rules(v)).toEqual(['M16']);
    });
    it('can still be noted on', () => {
      const v = check(mv('note', { anchor: { widget: 'mystery' }, words: words(FREE_LINE) }), { board: withWidget('mystery') });
      expect(v.move?.kind).toBe('note');
    });
  });

  describe('data that does not fit', () => {
    it('is blocked: the wrong type', () => {
      const v = check(refresh({ lines: 'not a list' }), { board: withWidget() });
      expect(v.move).toBeNull();
      expect(rules(v)).toEqual(['M16']);
    });
    it('is blocked: too many lines', () => {
      expect(check(refresh({ lines: ['a', 'b', 'c', 'd'] }), { board: withWidget() }).move).toBeNull();
    });
    it('is blocked: a line that is too long', () => {
      expect(check(refresh({ lines: ['a'.repeat(81)] }), { board: withWidget() }).move).toBeNull();
    });
  });

  describe('the word caps and the grounding check still apply', () => {
    it('trims long text to the prose cap with a correction', () => {
      const long = Array.from({ length: 60 }, () => 'terms').join(' ');
      const v = check(refresh({ headline: long }), { board: withWidget() });
      expect(v.move?.kind).toBe('refresh');
      expect(wordCount(dataOf(v).headline as string)).toBeLessThanOrEqual(CAPS.prose);
      expect(rules(v)).toContain('M16');
    });
    it('blocks text with a number that is not in the evidence (M6)', () => {
      const v = check(refresh({ lines: ['Revenue is $999,999 this week.'] }), { board: withWidget() });
      expect(v.move).toBeNull();
      expect(rules(v)).toContain('M6');
    });
    it('blocks a refresh with no source (M7)', () => {
      const v = check(refresh({ lines: [FREE_LINE] }, { widget: 'pipeline' }, { sources: [] }), { board: withWidget() });
      expect(v.move).toBeNull();
      expect(rules(v)).toContain('M7');
    });
  });

  describe('with no widgets in the context', () => {
    it('a refresh is unchecked, exactly as before', () => {
      const v = check(refresh({ lines: 'anything', bogus: 1 }, { widget: 'hiring_loop' }), { board: withWidget('hiring_loop'), rules: false });
      expect(v.move?.kind).toBe('refresh');
      expect(v.corrections).toEqual([]);
      expect(dataOf(v)).toEqual({ lines: 'anything', bogus: 1 });
    });
  });

  it('a refresh of an ordinary card of Jody\'s is not looked at by M16', () => {
    const b = board([jodyItem('j1')]);
    const v = check(refresh({ whatever: ['x'] }, { item: 'j1' }), { board: b });
    expect(v.move?.kind).toBe('refresh');
    expect(v.corrections).toEqual([]);
  });
});

/* ------------------------------------------------------------------ M1 extension */

describe('M1: { widget: key } must be on the board', () => {
  it('a note on a widget that is not there lands in To sort as a place', () => {
    const v = check(mv('note', { anchor: { widget: 'pipeline' }, words: words(FREE_LINE) }));
    expect(v.move).toMatchObject({ kind: 'place', anchor: { zone: 'to_sort' } });
    expect(v.corrections[0]).toMatchObject({ rule: 'M1', from: 'note', to: 'place' });
  });
  it('a refresh of a widget that is not there becomes a say', () => {
    const v = check(mv('refresh', { anchor: { widget: 'pipeline' }, words: words(FREE_LINE), payload: { data: { lines: [FREE_LINE] } } }));
    expect(v.move).toMatchObject({ kind: 'say', anchor: { surface: 'bubble' } });
    expect(v.corrections[0]).toMatchObject({ rule: 'M1', from: 'refresh', to: 'say' });
  });
  it('a refresh with no words says the first line of its data', () => {
    const v = check(mv('refresh', { anchor: { widget: 'pipeline' }, payload: { data: { lines: [FREE_LINE] } } }));
    expect(v.move?.kind).toBe('say');
    expect(v.move?.words?.text).toBe(FREE_LINE);
  });
  it('the same happens with no widgets in the context', () => {
    expect(check(mv('note', { anchor: { widget: 'pipeline' }, words: words(FREE_LINE) }), { rules: false }).move?.kind).toBe('place');
    expect(check(mv('refresh', { anchor: { widget: 'pipeline' }, words: words(FREE_LINE), payload: { data: {} } }), { rules: false }).move?.kind).toBe('say');
  });
  it('a note on a widget that is on the board stays a note', () => {
    const v = check(mv('note', { anchor: { widget: 'pipeline' }, words: words(FREE_LINE) }), { board: board([widget('w1', 'pipeline')]) });
    expect(v.move?.kind).toBe('note');
    expect(v.corrections).toEqual([]);
  });
  it('a widget in the snapshot map whose item is gone does not count as on the board', () => {
    const v = check(mv('note', { anchor: { widget: 'pipeline' }, words: words(FREE_LINE) }), { board: board([], { widgets: { pipeline: 'gone' } }) });
    expect(v.move?.kind).toBe('place');
  });
});

/* ------------------------------------------------------------------ M2 */

describe('M2: their things are theirs (WG-13)', () => {
  const theirs = () => board([widget('w1', 'pipeline', { by: 'you', x: 700, y: 20 })]);
  const act = (ops: Op[], over: Record<string, unknown> = {}) => mv('act', { payload: { ops, label: 'Moved a widget' }, ...over });

  it('an uninstructed move of a widget the person added becomes a proposal with an arrow', () => {
    const v = check(act([{ op: 'patch', id: 'w1', set: { x: 100, y: 500 } }]), { board: theirs() });
    expect(v.move?.kind).toBe('propose');
    expect(v.move?.autonomy).toBe('ask');
    expect((v.move as Move & { payload: { preview: string } }).payload.preview).toBe('arrow');
    expect(v.corrections[0]).toMatchObject({ rule: 'M2', from: 'act', to: 'propose' });
  });
  it('the proposal holds the ops Accept will apply', () => {
    const ops: Op[] = [{ op: 'patch', id: 'w1', set: { x: 100, y: 500 } }];
    const v = check(act(ops), { board: theirs() });
    expect((v.move as Move & { payload: { change: Op[] } }).payload.change).toEqual(ops);
  });
  it('a resize is a change to their thing too', () => {
    expect(check(act([{ op: 'patch', id: 'w1', set: { w: 500 } }]), { board: theirs() }).move?.kind).toBe('propose');
  });
  it('removing it is a proposal, drawn struck', () => {
    const v = check(act([{ op: 'remove', id: 'w1' }]), { board: theirs() });
    expect(v.move?.kind).toBe('propose');
    expect((v.move as Move & { payload: { preview: string } }).payload.preview).toBe('strike');
  });
  it('a data-only patch on their widget is not a proposal', () => {
    const v = check(act([{ op: 'patch', id: 'w1', set: {}, data: { ai: { lines: ['x'] } } }]), { board: theirs() });
    expect(v.move?.kind).toBe('act');
    expect(v.corrections).toEqual([]);
  });
  it('an instructed move is not a proposal', () => {
    const v = check(act([{ op: 'patch', id: 'w1', set: { x: 100, y: 500 } }], { instructed: true, rung: 1 }), { board: theirs() });
    expect(v.move?.kind).toBe('act');
    expect(v.corrections).toEqual([]);
  });
  it('an uninstructed move of Jody\'s own widget is not a proposal', () => {
    const b = board([widget('w1', 'pipeline', { by: 'jody' })]);
    const v = check(act([{ op: 'patch', id: 'w1', set: { x: 100, y: 500 } }]), { board: b });
    expect(v.move?.kind).toBe('act');
  });
  it('the proposal compiles to a ghost with an arrow and applying it moves the widget', () => {
    const b = theirs();
    const v = check(act([{ op: 'patch', id: 'w1', set: { x: 100, y: 500 } }]), { board: b });
    const c = compile(v.move!, b, { now: T0 });
    const ghost = Object.values(applyOps(b, c.txn.ops).items).find((i) => i.type === 'proposal')!;
    expect(metaOf(ghost)).toMatchObject({ state: 'proposed', preview: 'arrow' });
    expect(applyOps(b, c.txn.ops).items.w1).toMatchObject({ x: 700, y: 20 });
    const done = applyOps(applyOps(b, c.txn.ops), resolveProposal(applyOps(b, c.txn.ops), ghost.id, true));
    expect(done.items.w1).toMatchObject({ x: 100, y: 500 });
  });
});

/* ------------------------------------------------------------------ the mapping table (section 6.5) */

describe('the mapping table: everything a hand can do', () => {
  const B = () => board([
    item('u1', { x: 500, y: 200, text: 'Review pricing' }), item('u2', { x: 500, y: 400, text: 'Call vendor' }),
    jodyItem('j1', { x: 700, y: 200, text: 'Rachel is waiting' }), jodyItem('j2', { x: 900, y: 600, text: 'Second' }), widget('w1', 'pipeline', { by: 'you' }),
  ]);
  const run = (m: Move, b = B()) => { const v = check(m, { board: b }); expect(v.move, `blocked: ${JSON.stringify(v.corrections)}`).not.toBeNull(); return { v, c: compile(v.move!, b, { now: T0, card: cardInfo }), b }; };
  const opKinds = (ops: Op[]) => ops.map((o) => o.op);

  it('"Move that to Later": an instructed act patches x, y and parent, with no proposal even for their item', () => {
    const { v, c } = run(mv('act', { instructed: true, rung: 1, payload: { ops: [{ op: 'patch', id: 'u1', set: { x: 500, y: 200, parent: undefined } }], label: 'Moved to Later' } }));
    expect(v.move?.kind).toBe('act');
    expect(opKinds(c.txn.ops)).toEqual(['patch']);
    expect(c.txn.ops[0]).toMatchObject({ op: 'patch', id: 'u1' });
  });
  it('"Move that to Later": the patch sets x and y', () => {
    const { c, b } = run(mv('act', { instructed: true, rung: 1, payload: { ops: [{ op: 'patch', id: 'u1', set: { x: 520, y: 300 } }], label: 'Moved to Later' } }));
    expect(applyOps(b, c.txn.ops).items.u1).toMatchObject({ x: 520, y: 300 });
    expect(sameBoard(applyOps(applyOps(b, c.txn.ops), c.inverse.ops), b)).toBe(true);
  });
  it('Jody files its own note in a zone: an own-item act is a patch, with no proposal', () => {
    const { v, c } = run(mv('act', { payload: { ops: [{ op: 'patch', id: 'j1', set: { x: 900, y: 200 } }], label: 'Filed a note' } }));
    expect(v.move?.kind).toBe('act');
    expect(opKinds(c.txn.ops)).toEqual(['patch']);
  });
  it('Jody thinks their sticky belongs in Delegate: a proposal with a stored patch and an arrow', () => {
    const { v, c, b } = run(mv('act', { payload: { ops: [{ op: 'patch', id: 'u1', set: { x: 900, y: 500 } }], label: 'Move it' } }));
    expect(v.move?.kind).toBe('propose');
    expect(opKinds(c.txn.ops)).toEqual(['add']);
    const ghost = (c.txn.ops[0] as Extract<Op, { op: 'add' }>).item;
    expect(ghost.type).toBe('proposal');
    expect(metaOf(ghost)).toMatchObject({ state: 'proposed', preview: 'arrow', change: [{ op: 'patch', id: 'u1', set: { x: 900, y: 500 } }] });
    expect(applyOps(b, c.txn.ops).items.u1).toMatchObject({ x: 500, y: 200 });
  });
  it('Write a note: place is one add of a sticky', () => {
    const { c } = run(mv('place', { anchor: { zone: 'now' }, words: words(FREE_LINE) }));
    expect(opKinds(c.txn.ops)).toEqual(['add']);
    expect((c.txn.ops[0] as Extract<Op, { op: 'add' }>).item).toMatchObject({ type: 'sticky', by: 'jody' });
  });
  it('Mark something on an item: note is one add of a child sticker on the item', () => {
    const { c } = run(mv('note', { anchor: { item: 'u1' }, words: words(FREE_LINE) }));
    expect(opKinds(c.txn.ops)).toEqual(['add']);
    expect((c.txn.ops[0] as Extract<Op, { op: 'add' }>).item).toMatchObject({ type: 'sticker', parent: { id: 'u1' } });
  });
  it('Mark something on a widget: note is one add of a child sticker on the widget', () => {
    const { c } = run(mv('note', { anchor: { widget: 'pipeline' }, words: words(FREE_LINE) }));
    expect(opKinds(c.txn.ops)).toEqual(['add']);
    expect((c.txn.ops[0] as Extract<Op, { op: 'add' }>).item).toMatchObject({ type: 'sticker', parent: { id: 'w1' } });
  });
  it('Update what a widget shows: refresh is one patch of its data', () => {
    const { c, b } = run(mv('refresh', { anchor: { widget: 'pipeline' }, payload: { data: { lines: [FREE_LINE] } } }));
    expect(opKinds(c.txn.ops)).toEqual(['patch']);
    expect(c.txn.ops[0]).toMatchObject({ op: 'patch', id: 'w1', data: { ai: { lines: [FREE_LINE] } } });
    expect(sameBoard(applyOps(applyOps(b, c.txn.ops), c.inverse.ops), b)).toBe(true);
  });
  it('Add a widget: instructed is one add of a widget', () => {
    const { c } = run(asked({ payload: { recipe: 'hiring_loop' } }));
    expect(opKinds(c.txn.ops)).toEqual(['add']);
    expect((c.txn.ops[0] as Extract<Op, { op: 'add' }>).item.type).toBe('widget');
  });
  it('Add a widget: uninstructed is an add of the widget and of a note on it', () => {
    const { c } = run(wmv({ payload: { recipe: 'hiring_loop' }, words: words('Hiring fits this renewal.') }));
    expect(opKinds(c.txn.ops)).toEqual(['add', 'add']);
    expect(c.txn.ops.map((o) => (o as Extract<Op, { op: 'add' }>).item.type)).toEqual(['widget', 'sticker']);
  });
  it('Remove Jody\'s own stale things: retire fades first, then removes', () => {
    const { c, b } = run(mv('retire', { payload: { items: ['j1'] } }));
    expect(opKinds(c.txn.ops)).toEqual(['patch']);
    const faded = applyOps(b, c.txn.ops);
    expect((faded.items.j1!.data as { faded?: boolean }).faded).toBe(true);
    const second = compile(mv('retire', { payload: { items: ['j1'] } }), faded, { now: T0 });
    expect(opKinds(second.txn.ops)).toEqual(['remove']);
  });
  it('retire never removes the person\'s things', () => {
    const { c } = run(mv('retire', { payload: { items: ['u1', 'w1'] } }));
    expect(c.txn.ops).toEqual([]);
  });
  it('Remove a widget the person asked to remove: an instructed act is one remove', () => {
    const { v, c, b } = run(mv('act', { instructed: true, rung: 1, payload: { ops: [{ op: 'remove', id: 'w1' }], label: 'Removed the widget' } }));
    expect(v.move?.kind).toBe('act');
    expect(opKinds(c.txn.ops)).toEqual(['remove']);
    expect(applyOps(b, c.txn.ops).items.w1).toBeUndefined();
    expect(sameBoard(applyOps(applyOps(b, c.txn.ops), c.inverse.ops), b)).toBe(true);
  });
  it('Remove a widget: not instructed it is only a proposal, drawn struck', () => {
    const { v } = run(mv('act', { payload: { ops: [{ op: 'remove', id: 'w1' }], label: 'Remove it' } }));
    expect(v.move?.kind).toBe('propose');
    expect((v.move as Move & { payload: { preview: string } }).payload.preview).toBe('strike');
  });
  it('Tidy Jody\'s notes into a row: gather patches Jody\'s own items and only links the person\'s', () => {
    const { c } = run(mv('gather', { anchor: { item: 'u1' }, payload: { items: ['j1', 'j2', 'u2'], layout: 'row' } }));
    const patched = c.txn.ops.filter((o) => o.op === 'patch').map((o) => (o as Extract<Op, { op: 'patch' }>).id);
    expect(patched).toEqual(['j1', 'j2']);
    expect(c.txn.ops.filter((o) => o.op === 'add').every((o) => (o as Extract<Op, { op: 'add' }>).item.type === 'edge')).toBe(true);
    expect(c.txn.ops.filter((o) => o.op === 'add')).toHaveLength(3);
  });
  it('every row of the table is undoable', () => {
    const moves: Move[] = [
      mv('act', { instructed: true, rung: 1, payload: { ops: [{ op: 'patch', id: 'u1', set: { x: 520, y: 300 } }], label: 'x' } }),
      mv('place', { anchor: { zone: 'now' }, words: words(FREE_LINE) }),
      mv('note', { anchor: { widget: 'pipeline' }, words: words(FREE_LINE) }),
      mv('refresh', { anchor: { widget: 'pipeline' }, payload: { data: { lines: [FREE_LINE] } } }),
      asked({ payload: { recipe: 'hiring_loop' } }), wmv({ payload: { recipe: 'hiring_loop' } }),
      mv('retire', { payload: { items: ['j1'] } }), mv('gather', { anchor: { item: 'u1' }, payload: { items: ['j1', 'u2'], layout: 'row' } }),
    ];
    for (const m of moves) {
      const { c, b } = run(m);
      expect(sameBoard(applyOps(applyOps(b, c.txn.ops), c.inverse.ops), b), m.kind).toBe(true);
    }
  });
});

describe('a widget from the sim catalog compiles with its own card', () => {
  it('uses the size of hiring_loop from SIM_EXTRA_CARDS', () => {
    const hiring = SIM_EXTRA_CARDS.find((c) => c.key === 'hiring_loop')!;
    const b = board([]);
    const c = compile(asked({ payload: { recipe: 'hiring_loop' } }), b, { now: T0, card: (k) => (k === hiring.key ? { name: hiring.name, size: hiring.size } : undefined) });
    expect((c.txn.ops[0] as Extract<Op, { op: 'add' }>).item).toMatchObject({ w: hiring.size.w, h: hiring.size.h });
    expect(isJodys((c.txn.ops[0] as Extract<Op, { op: 'add' }>).item)).toBe(true);
    void DAY;
  });
});
