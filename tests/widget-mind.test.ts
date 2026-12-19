/**
 * Phase I above the board layer: reading the board (digests in the situation and in "already
 * knows"), the Judge prompt (the "Could add" block and `widget_new:` parsing), and the mind end
 * to end with a catalog (proposals, typed asks, the four widget signals, row notes).
 * Expectations come from docs/PHASE_I_BOARD_FLUENCY.md. Everything here is invented.
 */
import { describe, expect, it } from 'vitest';
import {
  JUDGE_SYSTEM, alreadyKnows, applyOps, compile, buildSituation, describeSituation, describeWidgets, judgeRequest, parseVerdict, rowShowing, sourceIds,
  widgetReadings, type BoardSnapshot, type Item, type KnowsInput, type MindEvent, type Signal, type WidgetCard, type WidgetDigest,
} from '../src/index.js';
import { createScriptedModel } from '../src/sim/host.js';
import { SIM_CATALOG, SIM_EXTRA_CARDS } from '../src/sim/catalog.js';
import * as S from '../src/scenarios/types.js';
import { HOUR, MIN, SELF, T0, attention, board, calSignal, event, item, mailSignal, mv, sit, situationInput, widget, words as wordsOf } from './helpers.js';

const CARDS: WidgetCard[] = [...SIM_CATALOG, ...SIM_EXTRA_CARDS];
const digest = (text: string, over: Partial<WidgetDigest> = {}): WidgetDigest => ({ text, state: 'ok', fresh_at: T0 - 2 * MIN, ...over });
const FAR = { x: 5000, y: 5000 };

/* ------------------------------------------------------------------ A. reading the board */

describe('widgetReadings and buildSituation', () => {
  const b = (digests: Record<string, WidgetDigest> | undefined, items: Item[]) => board(items, digests ? { digests } : {});

  it('lists each widget with the catalog name, the digest text and its state', () => {
    const bd = b({ w1: digest('3 meetings, next Redwood QBR at 1:00.') }, [widget('w1', 'today')]);
    const [r] = widgetReadings(bd, { catalog: CARDS, connected: ['calendar'] });
    expect(r).toMatchObject({ key: 'today', item: 'w1', name: 'Today', in_view: true, text: '3 meetings, next Redwood QBR at 1:00.', state: 'ok' });
  });
  it('puts widgets in view first, whatever the board order', () => {
    const bd = b({}, [widget('far', 'priorities', FAR), widget('near', 'today'), widget('far2', 'weekly_focus', FAR)]);
    expect(widgetReadings(bd, { catalog: CARDS }).map((r) => r.item)).toEqual(['near', 'far', 'far2']);
    expect(widgetReadings(bd, { catalog: CARDS }).map((r) => r.in_view)).toEqual([true, false, false]);
  });
  it('falls back to the key when the catalog does not list the widget', () => {
    expect(widgetReadings(b({}, [widget('w1', 'mystery_box')]), { catalog: CARDS })[0]!.name).toBe('mystery_box');
    expect(widgetReadings(b({}, [widget('w1', 'mystery_box')]))[0]!.name).toBe('mystery_box');
  });
  it('keeps the digest state, including a disconnected one, and lists what is missing', () => {
    const bd = b({ w1: digest('', { state: 'disconnected', fresh_at: null }) }, [widget('w1', 'relevant_files')]);
    const [r] = widgetReadings(bd, { catalog: CARDS, connected: ['calendar'] });
    expect(r).toMatchObject({ state: 'disconnected', needs: ['gdrive'] });
  });
  it('has no needs when everything the card wants is connected', () => {
    const bd = b({}, [widget('w1', 'relevant_files')]);
    expect(widgetReadings(bd, { catalog: CARDS, connected: ['drive', 'calendar'] })[0]!.needs).toBeUndefined();
  });
  it('a widget with no digest still appears, with no text and no state', () => {
    const [r] = widgetReadings(b(undefined, [widget('w1', 'today')]), { catalog: CARDS });
    expect(r).toMatchObject({ key: 'today', name: 'Today', in_view: true });
    expect(r!.text).toBeUndefined();
    expect(r!.state).toBeUndefined();
  });
  it('cuts a long digest to 20 words', () => {
    const long = Array.from({ length: 45 }, (_, i) => `word${i}`).join(' ');
    const [r] = widgetReadings(b({ w1: digest(long) }, [widget('w1', 'today')]), { catalog: CARDS });
    expect(r!.text!.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(20);
  });
  it('skips a hidden widget', () => {
    expect(widgetReadings(b({}, [widget('w1', 'today', { hidden: true })]), { catalog: CARDS })).toEqual([]);
  });
  it('buildSituation carries the list in Situation.board.widgets', () => {
    const s = sit({ catalog: CARDS, board: b({ w1: digest('2 tasks open.') }, [widget('w1', 'priorities')]) });
    expect(s.board.widgets).toHaveLength(1);
    expect(s.board.widgets![0]).toMatchObject({ key: 'priorities', name: 'Priorities', text: '2 tasks open.' });
  });
  it('is absent when the board has no widget', () => {
    expect(sit({ catalog: CARDS, board: board([item('n1')]) }).board.widgets).toBeUndefined();
    expect(sit().board.widgets).toBeUndefined();
  });
  it('works with no catalog, naming the widget by its key', () => {
    const s = sit({ board: b({ w1: digest('2 tasks open.') }, [widget('w1', 'priorities')]) });
    expect(s.board.widgets![0]!.name).toBe('priorities');
  });
});

describe('describeSituation and describeWidgets', () => {
  const lines = (s: ReturnType<typeof sit>) => describeSituation(s).split('\n');
  const WIDGET_LINE = /^(On the board:|Not in view:|Widget not connected:)/;
  const widgetLines = (s: ReturnType<typeof sit>) => lines(s).filter((l) => WIDGET_LINE.test(l));

  it('writes "On the board" for widgets in view, as spec 6.1 gives it', () => {
    const s = sit({ catalog: CARDS, board: board([widget('w1', 'today'), widget('w2', 'waiting_on', { x: 700, y: 140 })], { digests: { w1: digest('3 meetings, next Redwood QBR at 1:00.'), w2: digest('2 threads, oldest Dana, 3 days.') } }) });
    expect(widgetLines(s)).toEqual(['On the board: Today (3 meetings, next Redwood QBR at 1:00); Waiting on (2 threads, oldest Dana, 3 days).']);
  });
  it('writes "Not in view" for widgets off screen', () => {
    const s = sit({ catalog: CARDS, board: board([widget('w1', 'morning_brief', FAR)], { digests: { w1: digest('Ready since 7:30.') } }) });
    expect(widgetLines(s)).toEqual(['Not in view: Morning brief (Ready since 7:30).']);
  });
  it('writes "Widget not connected" with the missing connection by its plain name', () => {
    const s = sit({ catalog: CARDS, access: { connected: ['calendar'], missing: ['drive'] }, board: board([widget('w1', 'relevant_files')], { digests: { w1: digest('', { state: 'disconnected', fresh_at: null }) } }) });
    expect(widgetLines(s)).toEqual(['Widget not connected: Relevant files needs Drive.']);
  });
  it('shows all three forms together, in view first', () => {
    const s = sit({
      catalog: CARDS, access: { connected: ['calendar'], missing: ['drive'] },
      board: board([widget('away', 'morning_brief', FAR), widget('off', 'relevant_files', { x: 700, y: 300 }), widget('here', 'today')], {
        digests: { away: digest('Ready since 7:30.'), off: digest('', { state: 'disconnected', fresh_at: null }), here: digest('3 meetings.') },
      }),
    });
    const w = widgetLines(s);
    expect(w).toHaveLength(3);
    expect(w[0]).toMatch(/^On the board: Today/);
    expect(w[1]).toMatch(/^Not in view: Morning brief/);
    expect(w[2]).toMatch(/^Widget not connected: Relevant files needs Drive/);
  });
  it('does not list a loading widget as shown', () => {
    const s = sit({ catalog: CARDS, board: board([widget('w1', 'today')], { digests: { w1: digest('old text', { state: 'loading' }) } }) });
    expect(widgetLines(s)).toEqual([]);
  });
  it('at most four widget lines and about 120 tokens, however many long digests there are', () => {
    const long = Array.from({ length: 40 }, (_, i) => `detail${i}`).join(' ');
    const keys = [...SIM_CATALOG, ...SIM_EXTRA_CARDS].map((c) => c.key);
    const items = keys.map((k, i) => widget(`w${i}`, k, i % 2 ? FAR : { x: 700, y: 20 + i * 10 }));
    const digests = Object.fromEntries(keys.map((_, i) => [`w${i}`, digest(long)]));
    digests.w3 = digest('', { state: 'disconnected', fresh_at: null });
    const s = sit({ catalog: CARDS, board: board(items, { digests }) });
    const w = widgetLines(s);
    expect(w.length).toBeGreaterThan(0);
    expect(w.length).toBeLessThanOrEqual(4);
    expect(w.join('\n').length).toBeLessThanOrEqual(480);
  });
  it('keeps the in-view line when the budget runs out', () => {
    const long = Array.from({ length: 40 }, (_, i) => `detail${i}`).join(' ');
    const keys = SIM_CATALOG.map((c) => c.key);
    const items = keys.map((k, i) => widget(`w${i}`, k, i < 5 ? { x: 700, y: 20 + i * 10 } : FAR));
    const digests = Object.fromEntries(keys.map((_, i) => [`w${i}`, digest(long)]));
    const w = widgetLines(sit({ catalog: CARDS, board: board(items, { digests }) }));
    expect(w[0]).toMatch(/^On the board:/);
  });
  it('adds nothing when no widget has a digest: the output equals a board without widgets', () => {
    const withWidgets = sit({ catalog: CARDS, board: board([widget('w1', 'today'), widget('w2', 'waiting_on')]) });
    const without = sit({ catalog: CARDS, board: board([]) });
    expect(describeSituation(withWidgets)).toBe(describeSituation(without));
    expect(describeWidgets(withWidgets.board.widgets ?? [])).toEqual([]);
  });
  it('adds nothing for a host that supplies no digests at all', () => {
    expect(describeSituation(sit({ board: board([widget('w1', 'today')]) }))).toBe(describeSituation(sit()));
  });
  it('describeWidgets of an empty list is empty', () => expect(describeWidgets([])).toEqual([]));
});

describe('alreadyKnows with digests', () => {
  const NOW = T0;
  const wbd = (digests: Record<string, WidgetDigest>, items: Item[] = [widget('w1', 'today')]): BoardSnapshot => board(items, { digests });
  const input = (signal: Signal, bd: BoardSnapshot, over: Partial<KnowsInput> = {}): KnowsInput => ({
    signal, situation: sit({ board: bd, now: NOW }), board: bd, thread: null, said: [], asked_directly: true, ...over,
  });
  const needsAction = (id: string) => event(id, NOW + HOUR, NOW + 2 * HOUR, { attendees: [{ email: SELF, self: true, response: 'needsAction' }, { email: 'dana@lumengrid.com', response: 'accepted' }] });
  const cal = (id = 'e1', at = NOW - 5 * MIN) => calSignal(needsAction(id), 'updated', at);
  const rows = (id: string, label = 'Redwood QBR 1:00') => [{ id, label }];

  describe('a calendar change', () => {
    it('is known when its event id is a row of a fresh widget in view', () => {
      const k = alreadyKnows(input(cal(), wbd({ w1: digest('1 meeting.', { rows: rows('e1'), fresh_at: NOW - 2 * MIN }) })));
      expect(k).toMatchObject({ knows: true, reason: 'in_front_of_them', then: 'none' });
    });
    it('is not known when the event is not a row of the widget', () => {
      expect(alreadyKnows(input(cal(), wbd({ w1: digest('1 meeting.', { rows: rows('e9') }) })))).toEqual({ knows: false });
    });
    it('is not known when the widget has no rows', () => {
      expect(alreadyKnows(input(cal(), wbd({ w1: digest('1 meeting.') })))).toEqual({ knows: false });
    });
    it('is not known when the digest is older than 30 minutes', () => {
      const old = digest('1 meeting.', { rows: rows('e1'), fresh_at: NOW - 31 * MIN });
      expect(alreadyKnows(input(cal('e1', NOW - 40 * MIN), wbd({ w1: old })))).toEqual({ knows: false });
    });
    it('is still known at exactly 30 minutes', () => {
      const edge = digest('1 meeting.', { rows: rows('e1'), fresh_at: NOW - 30 * MIN });
      expect(alreadyKnows(input(cal('e1', NOW - 40 * MIN), wbd({ w1: edge }))).knows).toBe(true);
    });
    it('is not known when the widget is out of view', () => {
      const bd = wbd({ w1: digest('1 meeting.', { rows: rows('e1') }) }, [widget('w1', 'today', FAR)]);
      expect(alreadyKnows(input(cal(), bd))).toEqual({ knows: false });
    });
    it('is not known when the tab is not in front, whatever is in view', () => {
      const bd = wbd({ w1: digest('1 meeting.', { rows: rows('e1') }) });
      const i = input(cal(), bd, { situation: sit({ board: bd, now: NOW, attention: attention({ tab_in_front: false }) }) });
      expect(alreadyKnows(i)).toEqual({ knows: false });
    });
    for (const state of ['empty', 'disconnected', 'loading'] as const) {
      it(`is not known when the digest state is ${state}`, () => {
        expect(alreadyKnows(input(cal(), wbd({ w1: digest('x', { rows: rows('e1'), state }) })))).toEqual({ knows: false });
      });
    }
    it('is not known when the digest was never fetched', () => {
      expect(alreadyKnows(input(cal(), wbd({ w1: digest('x', { rows: rows('e1'), fresh_at: null }) })))).toEqual({ knows: false });
    });
    it('a recurring series id counts as a row id too', () => {
      const e = { ...needsAction('e1'), recurring_id: 'series_9' };
      const k = alreadyKnows(input(calSignal(e, 'updated', NOW - 5 * MIN), wbd({ w1: digest('x', { rows: rows('series_9') }) })));
      expect(k.knows).toBe(true);
    });
    it('a starting event is not hidden by a widget row', () => {
      const k = alreadyKnows(input(calSignal(needsAction('e1'), 'starting', NOW - 5 * MIN), wbd({ w1: digest('x', { rows: rows('e1') }) })));
      expect(k).toEqual({ knows: false });
    });
  });

  describe('a fact', () => {
    const FACT = 'Redwood renewal terms are due Friday.';
    const factIn = (bd: BoardSnapshot) => input(mailSignal({ at: NOW }), bd, { fact: FACT });
    it('shown as a row label of a fresh widget in view is known', () => {
      const k = alreadyKnows(factIn(wbd({ w1: digest('1 thread.', { rows: rows('t1', FACT) }) })));
      expect(k).toMatchObject({ knows: true, reason: 'in_front_of_them', then: 'none' });
    });
    it('shown as the digest text of a fresh widget in view is known', () => {
      expect(alreadyKnows(factIn(wbd({ w1: digest(FACT) }))).knows).toBe(true);
    });
    it('a different number is a different fact', () => {
      const other = 'Redwood renewal terms are due Friday 3.';
      expect(alreadyKnows(factIn(wbd({ w1: digest(other) }))).knows).toBe(false);
    });
    it('a digest older than 30 minutes is not used', () => {
      expect(alreadyKnows(factIn(wbd({ w1: digest(FACT, { fresh_at: NOW - 31 * MIN }) })))).toEqual({ knows: false });
    });
    it('a widget not in view does not count', () => {
      expect(alreadyKnows(factIn(wbd({ w1: digest(FACT) }, [widget('w1', 'today', FAR)])))).toEqual({ knows: false });
    });
    for (const state of ['empty', 'disconnected', 'loading'] as const) {
      it(`a widget in state ${state} does not count`, () => {
        expect(alreadyKnows(factIn(wbd({ w1: digest(FACT, { state }) })))).toEqual({ knows: false });
      });
    }
    it('unrelated digest text does not count', () => {
      expect(alreadyKnows(factIn(wbd({ w1: digest('Three tasks open today.') }))).knows).toBe(false);
    });
    it('without digests the answer is as before', () => {
      expect(alreadyKnows(factIn(board([widget('w1', 'today')]))).knows).toBe(false);
    });
  });
});

describe('rowShowing and sourceIds', () => {
  const NOW = T0;
  const bd = (d: WidgetDigest, items: Item[] = [widget('w1', 'flagged_inbox')]) => board(items, { digests: { w1: d } });
  const sitFor = (b: BoardSnapshot, over = {}) => sit({ board: b, now: NOW, ...over });

  it('returns the widget, its key and the row when a fresh widget in view has the id', () => {
    const b = bd(digest('2 threads.', { rows: [{ id: 't1', label: 'Redwood' }, { id: 't2', label: 'Vera' }] }));
    expect(rowShowing(b, sitFor(b), ['t2'])).toEqual({ item: 'w1', key: 'flagged_inbox', row: { id: 't2', label: 'Vera' }, fresh_at: NOW - 2 * MIN });
  });
  it('is null when no id matches, no ids are given, or the board has no digests', () => {
    const b = bd(digest('x', { rows: [{ id: 't1', label: 'Redwood' }] }));
    expect(rowShowing(b, sitFor(b), ['zzz'])).toBeNull();
    expect(rowShowing(b, sitFor(b), [])).toBeNull();
    const plain = board([widget('w1', 'flagged_inbox')]);
    expect(rowShowing(plain, sitFor(plain), ['t1'])).toBeNull();
  });
  it('is null for a stale, empty or out-of-view widget', () => {
    const rowsOf = { rows: [{ id: 't1', label: 'Redwood' }] };
    const stale = bd(digest('x', { ...rowsOf, fresh_at: NOW - 31 * MIN }));
    expect(rowShowing(stale, sitFor(stale), ['t1'])).toBeNull();
    const empty = bd(digest('x', { ...rowsOf, state: 'empty' }));
    expect(rowShowing(empty, sitFor(empty), ['t1'])).toBeNull();
    const away = bd(digest('x', rowsOf), [widget('w1', 'flagged_inbox', FAR)]);
    expect(rowShowing(away, sitFor(away), ['t1'])).toBeNull();
  });
  it('finds the key through the widgets map when the item has no recipe in its data', () => {
    const b = board([item('w1', { type: 'widget', x: 700, y: 20, w: 300, h: 100, data: {} })], { digests: { w1: digest('x', { rows: [{ id: 't1', label: 'Redwood' }] }) }, widgets: { flagged_inbox: 'w1' } });
    expect(rowShowing(b, sitFor(b), ['t1'])?.key).toBe('flagged_inbox');
  });

  describe('sourceIds', () => {
    it('a mail signal gives the thread id and the message id', () => {
      expect(sourceIds(mailSignal({ id: 'm9', thread_id: 't9' }))).toEqual(['t9', 'm9']);
    });
    it('a calendar signal gives the event id and the series id', () => {
      expect(sourceIds(calSignal(event('e1', T0, T0 + HOUR)))).toEqual(['e1']);
      expect(sourceIds(calSignal({ ...event('e1', T0, T0 + HOUR), recurring_id: 'r1' }))).toEqual(['e1', 'r1']);
    });
    it('an insight gives the ids of its sources', () => {
      const sig: Signal = { kind: 'insight', id: 'i1', at: T0, insight: { detector: 'waiting_on_you', key: 'k', line: 'x', sources: [{ kind: 'mail', id: 't7', label: 'a' }, { kind: 'calendar', id: 'e2', label: 'b' }], sure: 'sure', model: 'none' } };
      expect(sourceIds(sig)).toEqual(['t7', 'e2']);
    });
    it('a board gesture or a typed ask has none', () => {
      expect(sourceIds({ kind: 'ask', id: 'a1', at: T0, text: 'hello' })).toEqual([]);
      expect(sourceIds({ kind: 'board', id: 'b1', at: T0, signal: { kind: 'kept', at: T0, item: 'x', jodys: true } })).toEqual([]);
    });
  });
});

/* ------------------------------------------------------------------ B. the Judge prompt */

describe('judgeRequest with could_add', () => {
  const base = { situation: sit(), from: 'Rachel (customer)', text: 'Can you confirm the renewal terms?', already_said: [], offered: [], priors: [], examples: [] };
  const couldAdd = (req: ReturnType<typeof judgeRequest>) => req.messages[0]!.content.split('\n').filter((l) => l.startsWith('- widget_new:'));

  it('writes a "Could add:" block with one widget_new line per card', () => {
    const req = judgeRequest({ ...base, could_add: [CARDS.find((c) => c.key === 'pipeline')!, CARDS.find((c) => c.key === 'hiring_loop')!] });
    const text = req.messages[0]!.content;
    expect(text).toContain('Could add:');
    expect(couldAdd(req)).toHaveLength(2);
    expect(couldAdd(req)[0]).toMatch(/^- widget_new:pipeline \(/);
    expect(couldAdd(req)[1]).toMatch(/^- widget_new:hiring_loop \(/);
  });
  it('says what the card shows and when it earns its place', () => {
    const line = couldAdd(judgeRequest({ ...base, could_add: [CARDS.find((c) => c.key === 'pipeline')!] }))[0]!;
    expect(line).toContain('Deals by stage');
    expect(line).toContain('when a deal or renewal is being worked');
  });
  it('lists five at most, even when given more', () => {
    expect(couldAdd(judgeRequest({ ...base, could_add: CARDS }))).toHaveLength(5);
    expect(couldAdd(judgeRequest({ ...base, could_add: CARDS }))[4]).toContain(`widget_new:${CARDS[4]!.key}`);
  });
  it('has no block when the list is empty or absent', () => {
    for (const req of [judgeRequest({ ...base, could_add: [] }), judgeRequest({ ...base })]) {
      expect(req.messages[0]!.content).not.toContain('Could add');
      expect(req.messages[0]!.content).not.toContain('widget_new:');
    }
  });
  it('an empty block changes nothing: the message is the same as with no list', () => {
    expect(judgeRequest({ ...base, could_add: [] }).messages[0]!.content).toBe(judgeRequest({ ...base }).messages[0]!.content);
  });
  it('puts the block before the message being judged', () => {
    const text = judgeRequest({ ...base, could_add: [CARDS[0]!] }).messages[0]!.content;
    expect(text.indexOf('Could add:')).toBeLessThan(text.indexOf('From: Rachel'));
  });
  it('the system text is the same string whatever the catalog', () => {
    const none = judgeRequest({ ...base });
    const some = judgeRequest({ ...base, could_add: CARDS.slice(0, 3) });
    const other = judgeRequest({ ...base, could_add: [{ ...CARDS[0]!, key: 'brand_new_card', name: 'Brand new card' }] });
    expect(none.system).toBe(JUDGE_SYSTEM);
    expect(some.system).toBe(JUDGE_SYSTEM);
    expect(other.system).toBe(JUDGE_SYSTEM);
    expect(some.cache).toBe(true);
  });
  it('the system text holds no card key or distinctive card name', () => {
    // Words like "today" are ordinary English, so only the distinctive cards are checked.
    for (const c of CARDS.filter((x) => x.key.includes('_') || ['pipeline'].includes(x.key))) {
      expect(JUDGE_SYSTEM).not.toContain(c.key);
      expect(JUDGE_SYSTEM).not.toContain(c.name);
    }
  });
  it('describes how to ask for a widget and that it is rare', () => {
    expect(JUDGE_SYSTEM).toContain('widget_new:<key>');
    expect(JUDGE_SYSTEM.toLowerCase()).toContain('rare');
  });
});

describe('parseVerdict with widget_new', () => {
  const good = { situation: 'A renewal is open.', stakes: 'routine', needs_them: 'fyi', deadline: null, sure: 'likely', action: 'tell', intent_kind: 'widget', intent_anchor: 'widget_new:pipeline', reason: 'It runs for days.' };

  it('widget_new:pipeline gives a widget intent with the recipe', () => {
    const v = parseVerdict(good, [])!;
    expect(v.intent.kind).toBe('widget');
    expect(v.intent.recipe).toBe('pipeline');
  });
  it('the prefix makes it a widget even when the kind said something else', () => {
    expect(parseVerdict({ ...good, intent_kind: 'place' }, [])!.intent).toMatchObject({ kind: 'widget', recipe: 'pipeline' });
  });
  it('trims the key', () => {
    expect(parseVerdict({ ...good, intent_anchor: ' widget_new:pipeline ' }, [])!.intent.recipe).toBe('pipeline');
  });
  it('an empty key does not throw and names no recipe', () => {
    const v = parseVerdict({ ...good, intent_anchor: 'widget_new:' }, [])!;
    expect(v.intent.kind).toBe('widget');
    expect(v.intent.recipe ?? '').toBe('');
  });
  it('junk after the prefix does not throw', () => {
    for (const junk of ['widget_new:!!! ??', 'widget_new:../../etc', 'widget_new:' + 'x'.repeat(500), 'widget_new:pipeline; drop', 'widget_new:\n\t', 'widget_new:{"a":1}']) {
      expect(() => parseVerdict({ ...good, intent_anchor: junk }, [])).not.toThrow();
      expect(parseVerdict({ ...good, intent_anchor: junk }, [])!.intent.kind).toBe('widget');
    }
  });
  it('a very long key is cut, so it cannot flood a trace', () => {
    expect((parseVerdict({ ...good, intent_anchor: 'widget_new:' + 'x'.repeat(500) }, [])!.intent.recipe ?? '').length).toBeLessThanOrEqual(60);
  });
  it('a widget_new anchor with other fields missing is still not a verdict', () => {
    const { stakes: _s, ...rest } = good;
    expect(parseVerdict(rest, [])).toBeNull();
  });
  it('an ordinary anchor is unchanged', () => {
    const v = parseVerdict({ ...good, intent_kind: 'place', intent_anchor: 'zone:now' }, [])!;
    expect(v.intent).toEqual({ kind: 'place', anchor: { zone: 'now' } });
  });
});

/* ------------------------------------------------------------------ C. the mind end to end */

const ACCESS = { access: { connected: ['mail', 'calendar'], missing: [] } };
const RACHEL = 'rachel@redwoodco.example';
const WIDGET_VERDICT = (key: string) => S.judgeJson('routine', 'fyi', 'likely', null, { action: 'tell', kind: 'widget', anchor: `widget_new:${key}` });
const PLACE_VERDICT = S.judgeJson('routine', 'fyi', 'likely', null, { action: 'tell', kind: 'place' });

interface Rig { w: S.World; script: Record<string, unknown>; events: MindEvent[] }
function rig(o: Omit<NonNullable<Parameters<typeof S.world>[0]>, 'model'> & { model?: boolean } = {}): Rig {
  const script: Record<string, unknown> = {};
  const { model, ...rest } = o;
  const w = S.world({ catalog: CARDS, config: ACCESS, ...(model === false ? {} : { model: createScriptedModel(script) }), ...rest });
  const events: MindEvent[] = [];
  w.mind.on((e) => events.push(e));
  return { w, script, events };
}
let counter = 0;
/** A customer mail about a renewal, now, on its own thread, with the judge's answer scripted. */
async function renewal(r: Rig, answer: unknown = WIDGET_VERDICT('pipeline'), thread = `th_${++counter}`, subject = 'Redwood renewal terms') {
  const at = r.w.host.clock.now();
  r.w.host.threads.set(thread, S.thread(thread, { at, from: RACHEL, subject }));
  const sig = S.mailSignal(S.mail(`m_${thread}`, thread, at, RACHEL, { subject, body: 'Can you confirm the renewal terms by Friday?' }), `sig_${thread}`);
  r.script[`${sig.id}:judge`] = answer;
  r.script[`${sig.id}:write`] = S.writeJson({ kind: 'place', anchor: 'zone:now', text: 'Rachel asks about the renewal terms.' });
  return { sig, d: await r.w.mind.ingest(sig), thread };
}
const board0 = (r: Rig) => r.w.host.board();
const ofType = (r: Rig, type: string) => Object.values(board0(r).items).filter((i) => i.type === type);
const widgetsOf = (r: Rig) => ofType(r, 'widget');
const ledger = (r: Rig, key = 'pipeline') => r.w.mind.widgets.events().filter((e) => e.key === key).map((e) => e.event);
const words = (t: unknown) => String(t ?? '').split(/\s+/).filter(Boolean).length;
const boardSignal = (r: Rig, kind: Extract<Signal, { kind: 'board' }>['signal']['kind'], item: string, o: { jodys?: boolean; detail?: Record<string, unknown> } = {}) => {
  const at = r.w.host.clock.now();
  return r.w.mind.ingest({ kind: 'board', id: S.sid('bs'), at, signal: { kind, at, item, jodys: o.jodys ?? false, ...(o.detail ? { detail: o.detail } : {}) } });
};
const jodyWidget = (id: string, recipe: string, over: Partial<Item> = {}): Item =>
  ({ id, type: 'widget', x: 60, y: 20, w: 300, h: 100, by: 'jody', born: S.TUE - S.DAY, data: { recipe }, ...over });

describe('with no catalog port', () => {
  it('the catalog is empty and the decision has no shortlist', async () => {
    const r = rig({ catalog: undefined as unknown as WidgetCard[] });
    expect(r.w.mind.catalog()).toEqual([]);
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist).toBeUndefined();
  });
  it('a model that answers widget_new:pipeline produces no move and no error', async () => {
    const r = rig({ catalog: undefined as unknown as WidgetCard[] });
    const { d } = await renewal(r, WIDGET_VERDICT('pipeline'));
    expect(d.moves).toHaveLength(0);
    expect(r.w.host.txns).toHaveLength(0);
    expect(['quiet', 'blocked', 'noise']).toContain(d.outcome);
  });
  it('typing "add the hiring widget" adds nothing', async () => {
    const r = rig({ catalog: undefined as unknown as WidgetCard[], model: false });
    await r.w.mind.ask('add the hiring widget');
    expect(widgetsOf(r)).toHaveLength(0);
  });
  it('refreshOrder still works on widgets already on the board', () => {
    const r = rig({ catalog: undefined as unknown as WidgetCard[], items: [S.widget('w1', 'today')] });
    expect(r.w.mind.refreshOrder()).toEqual(['w1']);
  });
  it('the catalog is the cards that passed their check', () => {
    const r = rig({ catalog: [...CARDS, { key: 'Bad Key', name: 'x' } as unknown as WidgetCard] });
    expect(r.w.mind.catalog().map((c) => c.key)).toEqual(CARDS.map((c) => c.key));
  });
});

describe('a renewal and the pipeline widget (WG-1)', () => {
  const notesOf = (r: Rig) => ofType(r, 'sticker').filter((i) => (i.data as { kind?: string }).kind === 'note');
  it('puts pipeline in the shortlist', async () => {
    const r = rig();
    const { d } = await renewal(r);
    expect(d.shortlist).toContain('pipeline');
    expect(d.shortlist!.length).toBeLessThanOrEqual(5);
  });
  it('the Judge was shown the Could add block', async () => {
    const calls: import('../src/index.js').ModelRequest[] = [];
    const script: Record<string, unknown> = {};
    const r = rig({ model: false });
    r.w.host.setModel(createScriptedModel(script, { calls }));
    const at = r.w.host.clock.now();
    const sig = S.mailSignal(S.mail('m1', 'th_x', at, RACHEL, { subject: 'Redwood renewal terms', body: 'Can you confirm the renewal terms?' }), 'sig_x');
    script[`${sig.id}:judge`] = PLACE_VERDICT;
    await r.w.mind.ingest(sig);
    const judge = calls.find((c) => c.lane.startsWith('judge'))!;
    expect(judge.messages[0]!.content).toContain('widget_new:pipeline');
    expect(judge.system).toBe(JUDGE_SYSTEM);
  });
  it('the widget is added at once, with one note on it and no proposal', async () => {
    const r = rig();
    const { d } = await renewal(r);
    expect(d.outcome).toBe('delivered');
    expect(widgetsOf(r)).toHaveLength(1);
    expect((widgetsOf(r)[0]!.data as { recipe: string }).recipe).toBe('pipeline');
    expect(notesOf(r)).toHaveLength(1);
    expect(ofType(r, 'proposal')).toHaveLength(0);
    expect(d.moves).toHaveLength(1);
    expect(d.moves[0]).toMatchObject({ kind: 'widget', instructed: false, autonomy: 'auto' });
  });
  it('the note is a child of the widget, 12 words at most, and made by Jody', async () => {
    const r = rig();
    await renewal(r);
    const note = notesOf(r)[0]!;
    const text = (note.data as { text?: string }).text;
    expect(note.parent).toEqual({ id: widgetsOf(r)[0]!.id });
    expect(note.by).toBe('jody');
    expect(words(text)).toBeGreaterThan(0);
    expect(words(text)).toBeLessThanOrEqual(12);
  });
  it('the widget and its note are made by Jody, carry a reason and the same move', async () => {
    const r = rig();
    const { d } = await renewal(r);
    const w = widgetsOf(r)[0]!;
    expect(w.by).toBe('jody');
    expect(w.jody?.why).toBeTruthy();
    expect(w.jody?.move).toBe(d.moves[0]!.id);
    expect(notesOf(r)[0]!.jody?.move).toBe(d.moves[0]!.id);
  });
  it('the toast has an undo and says "Jody added a widget"', async () => {
    const r = rig();
    const { d } = await renewal(r);
    const toast = d.presence.map((p) => p.toast).find(Boolean);
    expect(toast).toMatchObject({ undo: true, title: 'Jody added a widget' });
  });
  it('sits near the case item when one exists', async () => {
    const r = rig();
    // A first mail on the same matter puts a note on the board, which becomes the case item.
    const first = await renewal(r, PLACE_VERDICT, 'th_case');
    const caseItem = Object.values(board0(r).items).find((i) => i.by === 'jody' && !i.parent)!;
    expect(first.d.outcome).toBe('delivered');
    r.w.host.clock.advance(HOUR);
    const at = r.w.host.clock.now();
    r.w.host.threads.set('th_case', S.thread('th_case', { at, from: RACHEL, subject: 'Redwood renewal terms' }));
    const sig = S.mailSignal(S.mail('m_case2', 'th_case', at, RACHEL, { subject: 'Redwood renewal terms', body: 'Also, can you confirm the renewal terms?' }), 'sig_case2');
    r.script[`${sig.id}:judge`] = WIDGET_VERDICT('pipeline');
    const d = await r.w.mind.ingest(sig);
    expect(d.moves[0]?.kind).toBe('widget');
    const added = widgetsOf(r)[0]!;
    const cx = (i: Item) => i.x + i.w / 2, cy = (i: Item) => i.y + i.h / 2;
    const dist = Math.hypot(cx(added) - cx(caseItem), cy(added) - cy(caseItem));
    expect(dist).toBeLessThan(600);
    // Beside it, never on top of it.
    const overlap = added.x < caseItem.x + caseItem.w && added.x + added.w > caseItem.x && added.y < caseItem.y + caseItem.h && added.y + added.h > caseItem.y;
    expect(overlap).toBe(false);
  });
  it('the board lists the widget under its key', async () => {
    const r = rig();
    await renewal(r);
    expect(r.w.host.board().widgets?.pipeline).toBe(widgetsOf(r)[0]!.id);
  });
  it('the ledger says proposed, which now means "added without being asked"', async () => {
    const r = rig();
    await renewal(r);
    expect(ledger(r)).toEqual(['proposed']);
  });
  it('a model-free typed request is the other case: the ledger says added and there is no note', async () => {
    const r = rig({ model: false });
    await r.w.mind.ask('add the pipeline widget');
    expect(ledger(r)).toEqual(['added']);
    expect(notesOf(r)).toHaveLength(0);
  });
  it('the ledger keeps the context tags that matched when it was added', async () => {
    const r = rig();
    await renewal(r);
    const e = r.w.mind.widgets.events().find((x) => x.event === 'proposed')!;
    expect(e.tags).toEqual(expect.arrayContaining(['customer', 'deal']));
  });
  it('the pipeline is not shortlisted again once it is on the board', async () => {
    const r = rig();
    await renewal(r);
    r.w.host.clock.advance(S.DAY);
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist ?? []).not.toContain('pipeline');
  });
  it('the widget move is journaled: one undo takes the widget and its note back and restores the board exactly', async () => {
    const r = rig();
    const before = r.w.host.board();
    const { d } = await renewal(r, WIDGET_VERDICT('pipeline'));
    // The case note of a first mail is not part of this move, so compare against the board just before it.
    expect(widgetsOf(r)).toHaveLength(1);
    const mid = r.w.host.board();
    expect(r.w.mind.undo(d.moves[0]!.id)).toBe(true);
    expect(widgetsOf(r)).toHaveLength(0);
    expect(notesOf(r)).toHaveLength(0);
    expect(ofType(r, 'proposal')).toHaveLength(0);
    expect(Object.keys(r.w.host.board().items).sort()).toEqual(Object.keys(before.items).sort());
    expect(mid.items).not.toEqual(before.items);
    expect(ledger(r)).toEqual(['proposed', 'removed']);
  });
  it('undo is a no for pipeline for 30 days, and it is open again after', async () => {
    const r = rig();
    const { d } = await renewal(r);
    r.w.mind.undo(d.moves[0]!.id);
    r.w.host.clock.advance(29 * S.DAY);
    expect((await renewal(r)).d.shortlist ?? []).not.toContain('pipeline');
    r.w.host.clock.advance(2 * S.DAY);
    expect((await renewal(r)).d.shortlist).toContain('pipeline');
  });
  it('undo is counted as an outcome of the move', async () => {
    const r = rig();
    const { d } = await renewal(r);
    r.w.mind.undo(d.moves[0]!.id);
    expect(r.w.mind.ledgers.outcomes().some((o) => o.move_id === d.moves[0]!.id && o.outcome === 'undone')).toBe(true);
  });
  it('the round trip works in the data meta mode too: widget and note carry the meta in data, undo restores', async () => {
    const r = rig({ config: { ...ACCESS, metaIn: 'data' } });
    const { d } = await renewal(r);
    const w = widgetsOf(r)[0]!;
    const n = notesOf(r)[0]!;
    expect(w.jody).toBeUndefined();
    expect(n.jody).toBeUndefined();
    expect((w.data as { jody?: { move: string } }).jody?.move).toBe(d.moves[0]!.id);
    expect((n.data as { jody?: { move: string } }).jody?.move).toBe(d.moves[0]!.id);
    expect(n.parent).toEqual({ id: w.id });
    expect(r.w.mind.undo(d.moves[0]!.id)).toBe(true);
    expect(widgetsOf(r)).toHaveLength(0);
    expect(notesOf(r)).toHaveLength(0);
  });
  it('a first widget today is the day\'s budget: it counts as one', async () => {
    const r = rig();
    expect(r.w.mind.widgets.proposedToday(r.w.host.clock.now())).toBe(0);
    await renewal(r);
    expect(r.w.mind.widgets.proposedToday(r.w.host.clock.now())).toBe(1);
  });
});

describe('a model answer that is not offered (WG-10)', () => {
  it('widget_new:does_not_exist is no move and no throw', async () => {
    const r = rig();
    const { d } = await renewal(r, WIDGET_VERDICT('does_not_exist'));
    expect(d.moves).toHaveLength(0);
    expect(r.w.host.txns).toHaveLength(0);
    expect(d.outcome).toBe('quiet');
  });
  it('leaves a widget_unknown trace', async () => {
    const r = rig();
    await renewal(r, WIDGET_VERDICT('does_not_exist'));
    expect(r.w.host.traces.some((t) => t.step === 'widget_unknown')).toBe(true);
  });
  it('the trace holds no message text', async () => {
    const r = rig();
    await renewal(r, WIDGET_VERDICT('does_not_exist'));
    const t = JSON.stringify(r.w.host.traces.filter((x) => x.step === 'widget_unknown'));
    expect(t).not.toContain('renewal terms');
    expect(t).not.toContain(RACHEL);
  });
  it('a key that is in the catalog but was not shortlisted is also no move', async () => {
    const r = rig();
    const { d } = await renewal(r, WIDGET_VERDICT('getting_started'));
    expect(d.shortlist).not.toContain('getting_started');
    expect(d.moves).toHaveLength(0);
    expect(widgetsOf(r)).toHaveLength(0);
    expect(ofType(r, 'proposal')).toHaveLength(0);
  });
  it('the mind keeps working after a bad key', async () => {
    const r = rig();
    await renewal(r, WIDGET_VERDICT('does_not_exist'));
    const { d } = await renewal(r, WIDGET_VERDICT('pipeline'));
    expect(d.moves[0]?.kind).toBe('widget');
  });
});

describe('after the person removed a Jody widget (WG-2)', () => {
  const removeAndWait = async (r: Rig, days: number) => {
    await boardSignal(r, 'widget_removed', 'w_old', { jodys: true, detail: { recipe: 'pipeline' } });
    r.w.host.clock.advance(days * S.DAY);
  };
  it('records the removal against the key', async () => {
    const r = rig();
    await removeAndWait(r, 0);
    expect(ledger(r)).toEqual(['removed']);
  });
  it('pipeline is not in the shortlist nine days later', async () => {
    const r = rig();
    await removeAndWait(r, 9);
    const { d } = await renewal(r);
    expect(d.shortlist ?? []).not.toContain('pipeline');
    expect(d.moves).toHaveLength(0);
    expect(ofType(r, 'proposal')).toHaveLength(0);
  });
  it('is still out at 29 days', async () => {
    const r = rig();
    await removeAndWait(r, 29);
    const { d } = await renewal(r);
    expect(d.shortlist ?? []).not.toContain('pipeline');
  });
  it('is offered again after more than 30 days', async () => {
    const r = rig();
    await removeAndWait(r, 31);
    const { d } = await renewal(r);
    expect(d.shortlist).toContain('pipeline');
    expect(d.moves[0]?.kind).toBe('widget');
  });
  it('other cards are still offered in the meantime', async () => {
    const r = rig();
    await removeAndWait(r, 9);
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist?.length ?? 0).toBeGreaterThan(0);
  });
  it('removing it is counted as an outcome of the move that added it', async () => {
    const r = rig();
    const { d } = await renewal(r);
    const widgetItem = widgetsOf(r)[0]!;
    await boardSignal(r, 'widget_removed', widgetItem.id, { jodys: true, detail: { recipe: 'pipeline', move: d.moves[0]!.id } });
    expect(r.w.mind.ledgers.outcomes().some((o) => o.move_id === d.moves[0]!.id && o.outcome === 'removed')).toBe(true);
    expect(ledger(r)).toEqual(['proposed', 'removed']);
  });
});

describe('a card that needs a connection that is not there (WG-5)', () => {
  const DRIVE_CARD: WidgetCard = { ...SIM_EXTRA_CARDS[0]!, key: 'deal_room', name: 'Deal room', needs: ['gdrive'], tags: ['deal', 'customer', 'files'] };
  it('is never in the shortlist when Drive is not connected', async () => {
    const r = rig({ catalog: [DRIVE_CARD, ...CARDS] });
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist).not.toContain('deal_room');
    expect(d.shortlist).toContain('pipeline');
  });
  it('is never in the Judge prompt either', async () => {
    const calls: import('../src/index.js').ModelRequest[] = [];
    const r = rig({ catalog: [DRIVE_CARD, ...CARDS], model: false });
    const script: Record<string, unknown> = {};
    r.w.host.setModel(createScriptedModel(script, { calls }));
    const at = r.w.host.clock.now();
    const sig = S.mailSignal(S.mail('m1', 'th_d', at, RACHEL, { subject: 'Redwood renewal terms', body: 'Can you confirm the renewal terms?' }), 'sig_d');
    script[`${sig.id}:judge`] = PLACE_VERDICT;
    await r.w.mind.ingest(sig);
    expect(calls.map((c) => c.messages[0]!.content).join('\n')).not.toContain('deal_room');
  });
  it('a model that names it anyway gets no move', async () => {
    const r = rig({ catalog: [DRIVE_CARD, ...CARDS] });
    const { d } = await renewal(r, WIDGET_VERDICT('deal_room'));
    expect(d.moves).toHaveLength(0);
    expect(widgetsOf(r)).toHaveLength(0);
    expect(ofType(r, 'proposal')).toHaveLength(0);
  });
  it('is shortlisted once Drive is connected', async () => {
    const r = rig({ catalog: [DRIVE_CARD, ...CARDS], config: { access: { connected: ['mail', 'calendar', 'drive'], missing: [] } } });
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist).toContain('deal_room');
  });
  it('google as the connection name covers Drive, Mail and Calendar', async () => {
    const r = rig({ catalog: [DRIVE_CARD, ...CARDS], config: { access: { connected: ['google'], missing: [] } } });
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist).toEqual(expect.arrayContaining(['deal_room', 'pipeline']));
  });
});

describe('the daily budget and an unanswered proposal (WG-6, WG-14)', () => {
  /** A proposal of Jody's that nobody has answered, made the way Jody makes one: by a propose move. */
  const openProposal = (): Item => {
    const c = compile(mv('propose', { anchor: { zone: 'now' }, words: wordsOf('Move this to now?'), payload: { change: [], preview: 'ghost', expires_at: S.TUE + 30 * S.DAY } }), board([]), { now: S.TUE });
    return Object.values(applyOps(board([]), c.txn.ops).items).find((i) => i.type === 'proposal')!;
  };
  it('a second uninstructed widget the same day is not offered', async () => {
    const r = rig();
    await renewal(r);
    r.w.host.clock.advance(HOUR);
    const { d } = await renewal(r, WIDGET_VERDICT('hiring_loop'), undefined, 'Redwood renewal hiring candidates');
    expect(d.shortlist ?? []).toEqual([]);
    expect(widgetsOf(r)).toHaveLength(1);
    expect(ofType(r, 'proposal')).toHaveLength(0);
  });
  it('and a model that is forced to name one gets it held or dropped, never added', async () => {
    const r = rig();
    await renewal(r);
    r.w.host.clock.advance(HOUR);
    const { d } = await renewal(r, WIDGET_VERDICT('hiring_loop'));
    expect(['quiet', 'held', 'blocked']).toContain(d.outcome);
    expect(widgetsOf(r)).toHaveLength(1);
    expect(ofType(r, 'proposal')).toHaveLength(0);
  });
  it('the person keeping the widget is not needed: the budget is spent by the add itself', async () => {
    const r = rig();
    await renewal(r);
    expect(r.w.mind.widgets.proposedToday(r.w.host.clock.now())).toBe(1);
    r.w.host.clock.advance(HOUR);
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist ?? []).toEqual([]);
  });
  it('undoing it does not give the day its budget back', async () => {
    const r = rig();
    const first = await renewal(r);
    r.w.mind.undo(first.d.moves[0]!.id);
    r.w.host.clock.advance(HOUR);
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist ?? []).toEqual([]);
  });
  it('the next day the budget is open again', async () => {
    const r = rig();
    await renewal(r);
    r.w.host.clock.advance(S.DAY);
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist?.length ?? 0).toBeGreaterThan(0);
  });
  it('a widget Jody added is not an unanswered proposal: the next day offers again with it still on the board', async () => {
    const r = rig();
    await renewal(r);
    expect(widgetsOf(r)).toHaveLength(1);
    r.w.host.clock.advance(S.DAY);
    const { d } = await renewal(r, WIDGET_VERDICT('hiring_loop'), undefined, 'Redwood renewal hiring candidates');
    expect(d.shortlist ?? []).toContain('hiring_loop');
    expect(d.moves[0]?.kind).toBe('widget');
    expect(widgetsOf(r)).toHaveLength(2);
  });
  it('an unanswered Jody proposal on the board means no uninstructed widget, even the next day', async () => {
    const r = rig({ items: [openProposal()] });
    expect(ofType(r, 'proposal')).toHaveLength(1);
    r.w.host.clock.advance(S.DAY);
    const { d } = await renewal(r, WIDGET_VERDICT('hiring_loop'));
    expect(d.shortlist ?? []).toEqual([]);
    expect(d.moves).toHaveLength(0);
    expect(widgetsOf(r)).toHaveLength(0);
    expect(ofType(r, 'proposal')).toHaveLength(1);
  });
  it('once the proposal is answered, the next day offers again', async () => {
    const p = openProposal();
    const r = rig({ items: [p] });
    r.w.host.clock.advance(S.DAY);
    expect(r.w.mind.resolve(p.id, false)).toBe(true);
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist?.length ?? 0).toBeGreaterThan(0);
  });
  it('a typed request is not counted against the budget', async () => {
    const r = rig({ model: false });
    await r.w.mind.ask('add the hiring widget');
    expect(r.w.mind.widgets.proposedToday(r.w.host.clock.now())).toBe(0);
  });
});

describe('typed: add a widget (WG-3, WG-4)', () => {
  it('with no model connected the widget is added at once, with no proposal', async () => {
    const r = rig({ model: false });
    const d = await r.w.mind.ask('add the hiring widget');
    expect(widgetsOf(r)).toHaveLength(1);
    expect((widgetsOf(r)[0]!.data as { recipe: string }).recipe).toBe('hiring_loop');
    expect(widgetsOf(r)[0]!.by).toBe('jody');
    expect(ofType(r, 'proposal')).toHaveLength(0);
    expect(d.outcome).toBe('answered');
    expect(d.moves[0]).toMatchObject({ kind: 'widget', instructed: true, autonomy: 'auto' });
  });
  it('makes a toast with undo', async () => {
    const r = rig({ model: false });
    const d = await r.w.mind.ask('add the hiring widget');
    const toast = d.presence.map((p) => p.toast).find(Boolean);
    expect(toast).toBeTruthy();
    expect(toast!.undo).toBe(true);
  });
  it('undo removes it', async () => {
    const r = rig({ model: false });
    const d = await r.w.mind.ask('add the hiring widget');
    expect(r.w.mind.undo(d.moves[0]!.id)).toBe(true);
    expect(widgetsOf(r)).toHaveLength(0);
  });
  it('the ledger says added, not proposed', async () => {
    const r = rig({ model: false });
    await r.w.mind.ask('add the hiring widget');
    expect(ledger(r, 'hiring_loop')).toEqual(['added']);
  });
  it('works with a model connected too, and does not call it', async () => {
    const calls: import('../src/index.js').ModelRequest[] = [];
    const r = rig({ model: false });
    r.w.host.setModel(createScriptedModel({}, { calls }));
    await r.w.mind.ask('add the hiring widget');
    expect(widgetsOf(r)).toHaveLength(1);
    expect(calls).toHaveLength(0);
  });
  it('understands the other ways of asking', async () => {
    for (const text of ['Show the pipeline widget', 'put the pipeline widget on my board', 'can I have the weekly focus widget']) {
      const r = rig({ model: false });
      await r.w.mind.ask(text);
      expect(widgetsOf(r), text).toHaveLength(1);
    }
  });
  it('a request that names no card adds nothing', async () => {
    const r = rig({ model: false });
    await r.w.mind.ask('add the zebra widget');
    expect(widgetsOf(r)).toHaveLength(0);
  });
  it('typed again while it is on the board: nothing is added and the existing one is revealed', async () => {
    const r = rig({ model: false });
    await r.w.mind.ask('add the hiring widget');
    const existing = widgetsOf(r)[0]!;
    const d = await r.w.mind.ask('add the hiring widget');
    expect(widgetsOf(r)).toHaveLength(1);
    expect(d.outcome).toBe('answered');
    expect(d.presence.some((p) => p.reveal === existing.id)).toBe(true);
  });
  it('and a widget the person added themselves is revealed the same way', async () => {
    const r = rig({ model: false, items: [S.widget('mine', 'hiring_loop')] });
    const d = await r.w.mind.ask('add the hiring widget');
    expect(widgetsOf(r)).toHaveLength(1);
    expect(d.presence.some((p) => p.reveal === 'mine')).toBe(true);
  });
  it('a card whose connection is missing: nothing is added and one plain line is said', async () => {
    const r = rig({ model: false });
    const d = await r.w.mind.ask('add the relevant files widget');
    expect(widgetsOf(r)).toHaveLength(0);
    expect(ofType(r, 'proposal')).toHaveLength(0);
    const said = d.moves.filter((m) => m.kind === 'say');
    expect(said).toHaveLength(1);
    expect(said[0]!.words!.text).toMatch(/connection/i);
    expect(words(said[0]!.words!.text)).toBeLessThanOrEqual(25);
  });
  it('that line has no dash, exclamation mark or emoji', async () => {
    const r = rig({ model: false });
    const d = await r.w.mind.ask('add the relevant files widget');
    const t = d.moves.find((m) => m.kind === 'say')!.words!.text;
    expect(t).not.toMatch(/[–—!]/);
    expect(t).not.toMatch(/\p{Extended_Pictographic}/u);
  });
  it('after connecting the missing source, the same request adds it', async () => {
    const r = rig({ model: false, config: { access: { connected: ['mail', 'calendar', 'drive'], missing: [] } } });
    await r.w.mind.ask('add the relevant files widget');
    expect(widgetsOf(r)).toHaveLength(1);
  });
});

describe('board signals (spec 5.4)', () => {
  it('a widget the person added is wanted, and never shortlisted again, even after 40 days', async () => {
    const r = rig();
    await boardSignal(r, 'widget_added', 'w_mine', { jodys: false, detail: { recipe: 'pipeline' } });
    expect(ledger(r)).toEqual(['wanted']);
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist ?? []).not.toContain('pipeline');
    r.w.host.clock.advance(40 * S.DAY);
    await r.w.mind.tick();
    const later = await renewal(r, PLACE_VERDICT);
    expect(later.d.shortlist ?? []).not.toContain('pipeline');
    expect(later.d.shortlist?.length ?? 0).toBeGreaterThan(0);
  });
  it('a widget_added by Jody changes nothing in the ledger', async () => {
    const r = rig();
    await boardSignal(r, 'widget_added', 'w_j', { jodys: true, detail: { recipe: 'pipeline' } });
    expect(r.w.mind.widgets.events()).toEqual([]);
  });
  it('the key can come from the widget item when the signal does not say', async () => {
    const r = rig({ items: [S.widget('w_mine', 'pipeline')] });
    await boardSignal(r, 'widget_added', 'w_mine', { jodys: false });
    expect(ledger(r)).toEqual(['wanted']);
  });
  it('the signal itself is learned from, not delivered', async () => {
    const r = rig();
    const d = await boardSignal(r, 'widget_added', 'w_mine', { detail: { recipe: 'pipeline' } });
    expect(d.outcome).toBe('learned');
    expect(r.w.host.txns).toHaveLength(0);
  });
  it('removing the person\'s own widget changes nothing', async () => {
    const r = rig();
    await boardSignal(r, 'widget_removed', 'w_mine', { jodys: false, detail: { recipe: 'pipeline' } });
    expect(r.w.mind.widgets.events()).toEqual([]);
    const { d } = await renewal(r, PLACE_VERDICT);
    expect(d.shortlist).toContain('pipeline');
  });
  it('removing their own widget also drops its pin', async () => {
    const r = rig({ items: [S.widget('w1', 'today')] });
    await boardSignal(r, 'widget_pinned', 'w1', { detail: { recipe: 'today' } });
    expect(r.w.mind.widgets.pinned()).toEqual(['w1']);
    await boardSignal(r, 'widget_removed', 'w1', { detail: { recipe: 'today' } });
    expect(r.w.mind.widgets.pinned()).toEqual([]);
  });

  describe('widget_pinned (WG-11)', () => {
    it('puts the widget first in refreshOrder', async () => {
      const r = rig({ items: [S.widget('a', 'today', { x: 60, y: 20 }), S.widget('b', 'priorities', { x: 400, y: 20 }), S.widget('c', 'weekly_focus', { x: 5000, y: 5000 })] });
      expect(r.w.mind.refreshOrder()).toEqual(['a', 'b', 'c']);
      await boardSignal(r, 'widget_pinned', 'c', { detail: { recipe: 'weekly_focus' } });
      expect(r.w.mind.refreshOrder()[0]).toBe('c');
    });
    it('emits an action event of kind refresh_widget for that widget', async () => {
      const r = rig({ items: [S.widget('a', 'today')] });
      await boardSignal(r, 'widget_pinned', 'a', { detail: { recipe: 'today' } });
      const actions = r.events.filter((e): e is Extract<MindEvent, { type: 'action' }> => e.type === 'action');
      expect(actions).toHaveLength(1);
      expect(actions[0]!.action.kind).toBe('refresh_widget');
      expect(actions[0]!.item).toBe('a');
    });
    it('changes no item on the board', async () => {
      const r = rig({ items: [S.widget('a', 'today')] });
      await boardSignal(r, 'widget_pinned', 'a', { detail: { recipe: 'today' } });
      expect(r.w.host.txns).toHaveLength(0);
    });
    it('after 30 days of ticks a pinned Jody widget is still on the board, and an unpinned one is gone', async () => {
      const meta = { move: 'mv_old', why: 'It fit.', sources: [], expires_at: S.TUE + 2 * S.DAY };
      const r = rig({ items: [jodyWidget('pinned', 'today', { jody: meta }), jodyWidget('loose', 'priorities', { x: 400, jody: { ...meta, move: 'mv_old2' } })] });
      await boardSignal(r, 'widget_pinned', 'pinned', { jodys: true, detail: { recipe: 'today' } });
      for (let day = 0; day < 31; day++) { r.w.host.clock.advance(S.DAY); await r.w.mind.tick(); }
      const items = board0(r).items;
      expect(items.pinned).toBeDefined();
      expect((items.pinned!.data as { faded?: boolean }).faded).toBeFalsy();
      expect(items.loose === undefined || (items.loose.data as { faded?: boolean }).faded === true).toBe(true);
    });
    it('the pin itself does not lapse over 30 days', async () => {
      const r = rig({ items: [jodyWidget('pinned', 'today')] });
      await boardSignal(r, 'widget_pinned', 'pinned', { jodys: true, detail: { recipe: 'today' } });
      r.w.host.clock.advance(35 * S.DAY);
      await r.w.mind.tick();
      expect(r.w.mind.widgets.pinned()).toEqual(['pinned']);
    });
    it('detail.pinned false unpins', async () => {
      const r = rig({ items: [S.widget('a', 'today'), S.widget('b', 'priorities', { x: 5000, y: 5000 })] });
      await boardSignal(r, 'widget_pinned', 'b', { detail: { recipe: 'priorities' } });
      expect(r.w.mind.refreshOrder()[0]).toBe('b');
      await boardSignal(r, 'widget_pinned', 'b', { detail: { recipe: 'priorities', pinned: false } });
      expect(r.w.mind.widgets.pinned()).toEqual([]);
      expect(r.w.mind.refreshOrder()).toEqual(['a', 'b']);
    });
    it('unpinning emits no refresh action', async () => {
      const r = rig({ items: [S.widget('a', 'today')] });
      await boardSignal(r, 'widget_pinned', 'a', { detail: { recipe: 'today', pinned: false } });
      expect(r.events.filter((e) => e.type === 'action')).toHaveLength(0);
    });
    it('an unpinned Jody widget is retired like any other note', async () => {
      const meta = { move: 'mv_old', why: 'It fit.', sources: [], expires_at: S.TUE + 2 * S.DAY };
      const r = rig({ items: [jodyWidget('w', 'today', { jody: meta })] });
      await boardSignal(r, 'widget_pinned', 'w', { jodys: true, detail: { recipe: 'today' } });
      await boardSignal(r, 'widget_pinned', 'w', { jodys: true, detail: { recipe: 'today', pinned: false } });
      for (let day = 0; day < 5; day++) { r.w.host.clock.advance(S.DAY); await r.w.mind.tick(); }
      const it = board0(r).items.w;
      expect(it === undefined || (it.data as { faded?: boolean }).faded === true).toBe(true);
    });
  });

  describe('widget_row_opened', () => {
    it('records an opened outcome for the case the row belongs to', async () => {
      const r = rig();
      const { d, thread } = await renewal(r, PLACE_VERDICT);
      expect(d.outcome).toBe('delivered');
      await boardSignal(r, 'widget_row_opened', 'w_inbox', { detail: { recipe: 'flagged_inbox', row: thread } });
      const opened = r.w.mind.ledgers.outcomes().filter((o) => o.outcome === 'opened');
      expect(opened).toHaveLength(1);
      expect(opened[0]!.move_id).toBe(d.moves[0]!.id);
    });
    it('also counts as a row opened for that widget key', async () => {
      const r = rig();
      await boardSignal(r, 'widget_row_opened', 'w_inbox', { detail: { recipe: 'flagged_inbox', row: 'nothing_here' } });
      expect(ledger(r, 'flagged_inbox')).toEqual(['row_opened']);
    });
    it('a row that belongs to no case records no outcome', async () => {
      const r = rig();
      await renewal(r, PLACE_VERDICT);
      await boardSignal(r, 'widget_row_opened', 'w_inbox', { detail: { recipe: 'flagged_inbox', row: 'th_unknown' } });
      expect(r.w.mind.ledgers.outcomes().filter((o) => o.outcome === 'opened')).toHaveLength(0);
    });
    it('a case Jody said nothing about records no outcome', async () => {
      const r = rig();
      const quiet = await renewal(r, S.judgeJson('trivial', 'no', 'likely', null, { action: 'none', kind: 'none' }));
      expect(quiet.d.moves).toHaveLength(0);
      await boardSignal(r, 'widget_row_opened', 'w_inbox', { detail: { recipe: 'flagged_inbox', row: quiet.thread } });
      expect(r.w.mind.ledgers.outcomes().filter((o) => o.outcome === 'opened')).toHaveLength(0);
    });
    it('matches a calendar event id as well as a thread id', async () => {
      const t0 = S.TUE;
      const ev = S.ev('e_qbr', 'Redwood QBR', t0 + 2 * HOUR, t0 + 3 * HOUR, { others: [RACHEL], resp: 'needsAction' });
      const r = rig({ events: [ev] });
      const sig: Signal = { kind: 'calendar', id: 'sig_cal', at: t0, change: 'created', event: ev };
      r.script['sig_cal:judge'] = PLACE_VERDICT;
      r.script['sig_cal:write'] = S.writeJson({ kind: 'place', anchor: 'zone:now', text: 'Redwood QBR is on the calendar.' });
      const d = await r.w.mind.ingest(sig);
      expect(d.moves).toHaveLength(1);
      await boardSignal(r, 'widget_row_opened', 'w_today', { detail: { recipe: 'today', row: 'e_qbr' } });
      expect(r.w.mind.ledgers.outcomes().some((o) => o.outcome === 'opened')).toBe(true);
    });
  });
});

describe('refreshOrder', () => {
  const items = [
    S.widget('far1', 'priorities', { x: 5000, y: 5000 }),
    S.widget('near1', 'today', { x: 60, y: 20 }),
    S.widget('far_pin', 'weekly_focus', { x: 5000, y: 5200 }),
    S.widget('near2', 'upcoming_meetings', { x: 420, y: 20 }),
    S.widget('near_pin', 'waiting_on', { x: 800, y: 20 }),
  ];
  it('lists pinned first, then in view, then the rest', async () => {
    const r = rig({ items });
    await boardSignal(r, 'widget_pinned', 'far_pin', { detail: { recipe: 'weekly_focus' } });
    await boardSignal(r, 'widget_pinned', 'near_pin', { detail: { recipe: 'waiting_on' } });
    const order = r.w.mind.refreshOrder();
    expect(order.slice(0, 2).sort()).toEqual(['far_pin', 'near_pin']);
    expect(order.slice(2, 4)).toEqual(['near1', 'near2']);
    expect(order[4]).toBe('far1');
  });
  it('is board order within a group, so a refresh run is stable', async () => {
    const r = rig({ items });
    expect(r.w.mind.refreshOrder()).toEqual(['near1', 'near2', 'near_pin', 'far1', 'far_pin']);
    expect(r.w.mind.refreshOrder()).toEqual(r.w.mind.refreshOrder());
  });
  it('holds only widgets, never other items', () => {
    const r = rig({ items: [...items, S.sticky('s1', 'A note')] });
    expect(r.w.mind.refreshOrder()).not.toContain('s1');
    expect(r.w.mind.refreshOrder()).toHaveLength(5);
  });
  it('is empty on a board with no widget', () => {
    expect(rig().w.mind.refreshOrder()).toEqual([]);
  });
  it('lists a widget the host keys only through the widgets map', () => {
    const r = rig({ items: [S.widget('a', 'today')] });
    expect(r.w.mind.refreshOrder()).toEqual(['a']);
  });
});

describe('a row note', () => {
  const rowsDigest = (rowId: string): WidgetDigest => ({ text: '1 thread, Redwood renewal terms.', rows: [{ id: rowId, label: 'Redwood renewal terms' }], state: 'ok', fresh_at: S.TUE - MIN });
  const inbox = (): Item => ({ id: 'w_inbox', type: 'widget', x: 60, y: 20, w: 360, h: 80, by: 'you', data: { recipe: 'flagged_inbox' } });

  it('is anchored to the widget as a child sticker linked to the row, not a new sticky', async () => {
    const r = rig({ items: [inbox()], digests: { w_inbox: rowsDigest('th_row') } });
    const { d } = await renewal(r, PLACE_VERDICT, 'th_row');
    expect(d.outcome).toBe('delivered');
    const jodys = Object.values(board0(r).items).filter((i) => i.by === 'jody');
    expect(jodys).toHaveLength(1);
    expect(jodys[0]).toMatchObject({ type: 'sticker', parent: { id: 'w_inbox' } });
    expect((jodys[0]!.data as { link?: string }).link).toBe('th_row');
    expect(Object.values(board0(r).items).filter((i) => i.type === 'sticky')).toHaveLength(0);
  });
  it('the decision says why', async () => {
    const r = rig({ items: [inbox()], digests: { w_inbox: rowsDigest('th_row') } });
    const { d } = await renewal(r, PLACE_VERDICT, 'th_row');
    expect(d.steps.some((s) => s.step === 'widget_row')).toBe(true);
  });
  it('a row that is not the widget\'s makes an ordinary sticky', async () => {
    const r = rig({ items: [inbox()], digests: { w_inbox: rowsDigest('th_other') } });
    await renewal(r, PLACE_VERDICT, 'th_row');
    expect(Object.values(board0(r).items).filter((i) => i.type === 'sticky' && i.by === 'jody')).toHaveLength(1);
  });
  it('a stale digest does not take the note', async () => {
    const stale = { ...rowsDigest('th_row'), fresh_at: S.TUE - 31 * MIN };
    const r = rig({ items: [inbox()], digests: { w_inbox: stale } });
    await renewal(r, PLACE_VERDICT, 'th_row');
    expect(Object.values(board0(r).items).filter((i) => i.type === 'sticky' && i.by === 'jody')).toHaveLength(1);
    expect(Object.values(board0(r).items).some((i) => i.parent?.id === 'w_inbox')).toBe(false);
  });
  it('a widget out of view does not take the note', async () => {
    const r = rig({ items: [{ ...inbox(), x: 5000, y: 5000 }], digests: { w_inbox: rowsDigest('th_row') } });
    await renewal(r, PLACE_VERDICT, 'th_row');
    expect(Object.values(board0(r).items).some((i) => i.parent?.id === 'w_inbox')).toBe(false);
  });
  it('the note can be taken back with undo', async () => {
    const r = rig({ items: [inbox()], digests: { w_inbox: rowsDigest('th_row') } });
    const { d } = await renewal(r, PLACE_VERDICT, 'th_row');
    expect(r.w.mind.undo(d.moves[0]!.id)).toBe(true);
    expect(Object.values(board0(r).items).filter((i) => i.by === 'jody')).toHaveLength(0);
    expect(board0(r).items.w_inbox).toBeDefined();
  });
});

describe('the situation the mind builds for itself', () => {
  it('carries the widgets on the board with their digests', async () => {
    const r = rig({ items: [S.widget('w1', 'today')], digests: { w1: { text: '3 meetings.', state: 'ok', fresh_at: S.TUE - MIN } } });
    const s = await r.w.mind.situation();
    expect(s.board.widgets?.[0]).toMatchObject({ key: 'today', name: 'Today', text: '3 meetings.', in_view: true });
  });
  it('names a widget whose connection is missing', async () => {
    const r = rig({ items: [S.widget('w1', 'relevant_files')], digests: { w1: { text: '', state: 'disconnected', fresh_at: null } } });
    const s = await r.w.mind.situation();
    expect(s.board.widgets?.[0]?.needs).toEqual(['gdrive']);
  });
  it('holds nothing about widgets when the host supplies no catalog and no widgets', async () => {
    const r = rig({ catalog: undefined as unknown as WidgetCard[] });
    expect((await r.w.mind.situation()).board.widgets).toBeUndefined();
  });
});

describe('buildSituation input is not changed by reading widgets', () => {
  it('leaves the board as it was', () => {
    const b = board([widget('w1', 'today')], { digests: { w1: digest('x') } });
    const before = JSON.stringify(b);
    buildSituation(situationInput({ board: b, catalog: CARDS }));
    expect(JSON.stringify(b)).toBe(before);
  });
});
