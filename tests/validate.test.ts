import { describe, expect, it } from 'vitest';
import { CAPS, DEFAULT_BUDGETS, shownText, validate, wordsCapFor, ownWords, type Move, type ValidateContext } from '../src/index.js';
import { DAY, T0, attention, board, event, item, jodyItem, mv, sit, widget, words, withSit } from './helpers.js';

const EVIDENCE = { evidence: ['Rachel Kim at Redwood, renewal terms, $420,000, due Thursday 3:00 pm', 'Your note'], computed: [] as string[], allow: ['Alex Rivera'] };

const b0 = () => board([item('u1', { text: 'Review pricing' }), jodyItem('j1', { text: 'Rachel is waiting' })]);
function ctx(over: Partial<ValidateContext> = {}): ValidateContext {
  return { board: b0(), situation: sit(), budgets: DEFAULT_BUDGETS, offered: [], evidence: EVIDENCE, ...over };
}
const run = (m: Move, over: Partial<ValidateContext> = {}) => validate(m, ctx(over));
const rules = (v: { corrections: { rule: string }[] }) => v.corrections.map((c) => c.rule);
const long = (n: number, w = 'word') => Array.from({ length: n }, () => w).join(' ');

describe('a move that needs no correction', () => {
  it('passes through unchanged with no corrections', () => {
    const m = mv('note', { anchor: { item: 'u1' }, words: words('Thursday 3:00 pm is free.') });
    const v = run(m);
    expect(v.move).toBe(m);
    expect(v.corrections).toEqual([]);
    expect(v.held).toBe(false);
  });
  it('none is never touched', () => {
    const m = mv('none', { sources: [] });
    expect(run(m)).toEqual({ move: m, corrections: [], held: false });
  });
});

describe('M1: the anchor exists and was offered', () => {
  it('a note whose item does not exist lands in To sort as a place, and the correction is recorded', () => {
    const v = run(mv('note', { anchor: { item: 'ghost' }, words: words('Thursday is free.') }));
    expect(v.move).toMatchObject({ kind: 'place', anchor: { zone: 'to_sort' } });
    expect(v.corrections).toEqual([{ rule: 'M1', from: 'note', to: 'place', detail: expect.stringMatching(/To sort/) }]);
  });
  it('a missing anchor lands in to_sort', () => {
    const v = run(mv('place', { words: words('Thursday is free.') }));
    expect(v.move?.anchor).toEqual({ zone: 'to_sort' });
    expect(rules(v)).toEqual(['M1']);
  });
  it('an ask with a missing anchor keeps its kind and moves to To sort', () => {
    const v = run(mv('ask', { anchor: { item: 'ghost' } }));
    expect(v.move).toMatchObject({ kind: 'ask', anchor: { zone: 'to_sort' } });
  });
  it('a prepare with no anchor lands in To sort', () => {
    const v = run(mv('prepare'));
    expect(v.move).toMatchObject({ kind: 'prepare', anchor: { zone: 'to_sort' } });
  });
  it('a refresh of a widget that is not there is said instead', () => {
    const v = run(mv('refresh', { anchor: { widget: 'nope' }, words: words('Thursday is free.') }));
    expect(v.move).toMatchObject({ kind: 'say', anchor: { surface: 'bubble' } });
    expect(v.corrections[0]).toMatchObject({ rule: 'M1', from: 'refresh', to: 'say' });
  });
  it('a refresh with nothing to anchor to and nothing to say is blocked', () => {
    const v = run(mv('refresh', { anchor: { widget: 'nope' }, payload: { data: {} } }));
    expect(v.move).toBeNull();
    expect(v.corrections[0]).toMatchObject({ rule: 'M1', to: 'blocked' });
  });
  it('a gather with a missing anchor is said as its words', () => {
    const v = run(mv('gather', { anchor: { item: 'ghost' }, words: words('Thursday items.') }));
    expect(v.move?.kind).toBe('say');
  });
  it('an item the judge was not offered is replaced when the item is the person\'s', () => {
    const v = run(mv('note', { anchor: { item: 'u1' }, words: words('Thursday is free.') }), { offered: ['other'] });
    expect(v.move).toMatchObject({ kind: 'place', anchor: { zone: 'to_sort' } });
  });
  it('an offered item is accepted', () => {
    const v = run(mv('note', { anchor: { item: 'u1' }, words: words('Thursday is free.') }), { offered: ['u1'] });
    expect(v.move?.kind).toBe('note');
    expect(v.corrections).toEqual([]);
  });
  it('one of Jody\'s own items does not need to have been offered', () => {
    const v = run(mv('note', { anchor: { item: 'j1' }, words: words('Thursday is free.') }), { offered: ['other'] });
    expect(v.move?.kind).toBe('note');
  });
  it('a zone anchor is always valid', () => {
    const v = run(mv('place', { anchor: { zone: 'now' }, words: words('Thursday is free.') }));
    expect(v.corrections).toEqual([]);
  });
  it('a widget anchor that resolves is valid', () => {
    const b = board([item('u1'), widget('w1', 'brief')]);
    const v = run(mv('refresh', { anchor: { widget: 'brief' }, instructed: true }), { board: b });
    expect(v.corrections).toEqual([]);
  });
  it('say, notify, act and retire do not need a board anchor', () => {
    expect(rules(run(mv('say', { words: words('Thursday.') })))).toEqual([]);
    expect(rules(run(mv('retire', { sources: [] })))).toEqual([]);
    expect(rules(run(mv('act', { instructed: true, sources: [] })))).toEqual([]);
  });
});

describe('M2: their things are theirs', () => {
  const patchTheirs = { op: 'patch' as const, id: 'u1', set: { x: 900, y: 300 } };
  it('an uninstructed act on the person\'s item becomes a proposal and nothing is applied', () => {
    const v = run(mv('act', { payload: { ops: [patchTheirs], label: 'Moved a note' } }));
    expect(v.move).toMatchObject({ kind: 'propose', autonomy: 'ask' });
    expect(v.move?.kind === 'propose' && v.move.payload.change).toEqual([patchTheirs]);
    expect(v.corrections[0]).toMatchObject({ rule: 'M2', from: 'act', to: 'propose' });
  });
  it('a move of the item is shown as an arrow, a removal as a strike, any other change as a ghost', () => {
    const prev = (op: Record<string, unknown>) => { const v = run(mv('act', { payload: { ops: [op], label: 'x' } })); return v.move?.kind === 'propose' ? v.move.payload.preview : null; };
    expect(prev(patchTheirs)).toBe('arrow');
    expect(prev({ op: 'remove', id: 'u1' })).toBe('strike');
    expect(prev({ op: 'patch', id: 'u1', set: {}, data: { text: 'New' } })).toBe('ghost');
  });
  it('the proposal expires in seven days', () => {
    const v = run(mv('act', { payload: { ops: [patchTheirs], label: 'x' } }));
    expect(v.move?.kind === 'propose' && v.move.payload.expires_at).toBe(T0 + 7 * DAY);
  });
  it('an instructed act on their item stays an act', () => {
    const v = run(mv('act', { instructed: true, payload: { ops: [patchTheirs], label: 'x' } }));
    expect(v.move?.kind).toBe('act');
    expect(v.corrections).toEqual([]);
  });
  it('an uninstructed act on Jody\'s own item stays an act', () => {
    const v = run(mv('act', { payload: { ops: [{ op: 'patch', id: 'j1', set: { x: 1 } }], label: 'x' } }));
    expect(v.move?.kind).toBe('act');
  });
  it('an act that only adds things stays an act', () => {
    const v = run(mv('act', { payload: { ops: [{ op: 'add', item: item('n9') }], label: 'x' } }));
    expect(v.move?.kind).toBe('act');
  });
  it('an act on a widget is not "their" item', () => {
    const b = board([widget('w1', 'brief')]);
    const v = run(mv('act', { payload: { ops: [{ op: 'patch', id: 'w1', set: {}, data: { a: 1 } }], label: 'x' } }), { board: b });
    expect(v.move?.kind).toBe('act');
  });
  it('a removal of the person\'s item among Jody\'s own ops still becomes a proposal', () => {
    const v = run(mv('act', { payload: { ops: [{ op: 'patch', id: 'j1', set: { x: 2 } }, { op: 'remove', id: 'u1' }], label: 'x' } }));
    expect(v.move?.kind).toBe('propose');
  });
  it('a refresh of the person\'s own card becomes a note beside it', () => {
    const v = run(mv('refresh', { anchor: { item: 'u1' }, payload: { data: { text: 'Thursday is free.' } } }));
    expect(v.move).toMatchObject({ kind: 'note', anchor: { item: 'u1' }, words: { text: 'Thursday is free.' } });
    expect(v.corrections[0]).toMatchObject({ rule: 'M2', from: 'refresh', to: 'note' });
  });
  it('a refresh of Jody\'s own card is left alone', () => {
    const v = run(mv('refresh', { anchor: { item: 'j1' }, payload: { data: { text: 'Thursday' } } }));
    expect(v.move?.kind).toBe('refresh');
  });
  it('an instructed refresh of their card is allowed', () => {
    const v = run(mv('refresh', { anchor: { item: 'u1' }, instructed: true }));
    expect(v.move?.kind).toBe('refresh');
  });
});

describe('M3: one live item per case', () => {
  it('a second item on a case becomes a note on the first', () => {
    const v = run(mv('place', { case_id: 'c1', anchor: { zone: 'now' }, words: words('Thursday is free.') }), { case_item: 'u1' });
    expect(v.move).toMatchObject({ kind: 'note', anchor: { item: 'u1' } });
    expect(v.corrections[0]).toMatchObject({ rule: 'M3', from: 'place', to: 'note' });
  });
  it.each(['ask', 'prepare', 'page'] as const)('a %s elsewhere is re-anchored to the case item', (kind) => {
    const v = run(mv(kind, { anchor: { zone: 'now' }, words: words('thursday') }), { case_item: 'u1' });
    expect(v.move?.kind).toBe(kind);
    expect(v.move?.anchor).toEqual({ item: 'u1' });
    expect(rules(v)).toContain('M3');
  });
  it('an ask already on the case item is left alone', () => {
    const v = run(mv('ask', { anchor: { item: 'u1' } }), { case_item: 'u1' });
    expect(v.corrections).toEqual([]);
  });
  it('a case item that has left the board is ignored', () => {
    const v = run(mv('place', { anchor: { zone: 'now' }, words: words('Thursday is free.') }), { case_item: 'gone' });
    expect(v.move?.kind).toBe('place');
  });
  it('a note on another item is left alone', () => {
    const v = run(mv('note', { anchor: { item: 'u1' }, words: words('Thursday is free.') }), { case_item: 'j1' });
    expect(v.move?.kind).toBe('note');
  });
});

describe('M4: a real, closed question', () => {
  const q = (options: string[], question = 'Hold Thursday 3:00 pm?') => ({ question, options: options.map((label) => ({ label })), default_index: 0, default_at: null });
  it('an ask with two options passes', () => {
    const v = run(mv('ask', { anchor: { item: 'u1' }, payload: q(['Yes', 'No']) }));
    expect(v.move?.kind).toBe('ask');
    expect(v.corrections).toEqual([]);
  });
  it('an ask with one option loses its buttons and becomes a note on its item', () => {
    const v = run(mv('ask', { anchor: { item: 'u1' }, words: words('Hold Thursday?'), payload: q(['Yes']) }));
    expect(v.move).toMatchObject({ kind: 'note', words: { text: 'Hold Thursday?' } });
    expect(v.corrections[0]).toMatchObject({ rule: 'M4', from: 'ask', to: 'note' });
  });
  it('an ask with no options anchored to a zone is said instead', () => {
    const v = run(mv('ask', { anchor: { zone: 'now' }, payload: q([]) }));
    expect(v.move).toMatchObject({ kind: 'say', anchor: { surface: 'bubble' } });
    expect(v.corrections[0]).toMatchObject({ rule: 'M4', to: 'say' });
  });
  it('blank option labels do not count', () => {
    const v = run(mv('ask', { anchor: { item: 'u1' }, payload: q(['Yes', '  ']) }));
    expect(v.move?.kind).toBe('note');
  });
  it('an ask with no question and no words is blocked', () => {
    const v = run(mv('ask', { anchor: { item: 'u1' }, payload: q(['Yes', 'No'], '  ') }));
    expect(v.move).toBeNull();
    expect(v.corrections[0]).toMatchObject({ rule: 'M4', to: 'blocked' });
  });
  it('four options are cut to three, keeping the first as the recommendation', () => {
    const v = run(mv('ask', { anchor: { item: 'u1' }, payload: q(['Yes', 'Later', 'No', 'Never']) }));
    const p = v.move?.kind === 'ask' ? v.move.payload : null;
    expect(p?.options.map((o) => o.label)).toEqual(['Yes', 'Later', 'No']);
    expect(rules(v)).toEqual(['M4']);
  });
  it('an option label of more than three words is trimmed to three', () => {
    const v = run(mv('ask', { anchor: { item: 'u1' }, payload: q(['Yes hold it now please', 'No']) }));
    const p = v.move?.kind === 'ask' ? v.move.payload : null;
    expect(p?.options[0]?.label).toBe('Yes hold it');
  });
  it('a question over 15 words is trimmed and still ends as a question', () => {
    const v = run(mv('ask', { anchor: { item: 'u1' }, payload: q(['Yes', 'No'], `${long(20)}?`) }));
    const p = v.move?.kind === 'ask' ? v.move.payload : null;
    expect(p?.question.split(' ')).toHaveLength(CAPS.question);
    expect(p?.question.endsWith('?')).toBe(true);
  });
});

describe('M5: words within caps', () => {
  it('a note a little over its cap is trimmed to 12 words', () => {
    const v = run(mv('note', { anchor: { item: 'u1' }, words: words(long(15)) }));
    expect(v.move?.words?.text.split(' ')).toHaveLength(CAPS.note);
    expect(v.corrections[0]).toMatchObject({ rule: 'M5', from: 'note', to: 'note' });
  });
  it('exactly 12 words is untouched', () => {
    expect(run(mv('note', { anchor: { item: 'u1' }, words: words(long(12)) })).corrections).toEqual([]);
  });
  it('a note far over its cap becomes a page, with one line pointing to it', () => {
    const text = `${long(5)}. ${long(30)}.`;
    const v = run(mv('note', { anchor: { item: 'u1' }, words: words(text) }));
    expect(v.move?.kind).toBe('page');
    expect(v.move?.kind === 'page' && v.move.payload.body_md).toBe(text);
    expect(v.move?.words?.text.split(' ').length).toBeLessThanOrEqual(CAPS.line);
    expect(v.move?.anchor).toEqual({ item: 'u1' });
    expect(v.corrections[0]).toMatchObject({ rule: 'M5', from: 'note', to: 'page' });
  });
  it('a say a little over 25 words is trimmed, a lot over becomes a page in To sort', () => {
    const trimmed = run(mv('say', { words: words(long(30)) }));
    expect(trimmed.move?.kind).toBe('say');
    expect(trimmed.move?.words?.text.split(' ')).toHaveLength(CAPS.line);
    const page = run(mv('say', { words: words(`${long(5)}. ${long(45)}.`) }));
    expect(page.move?.kind).toBe('page');
    expect(page.move?.anchor).toEqual({ zone: 'to_sort' });
  });
  it('a long act or notification is trimmed, never turned into a page', () => {
    const act = run(mv('act', { instructed: true, words: words(long(80)), payload: { ops: [], label: 'x' } }));
    expect(act.move?.kind).toBe('act');
    expect(act.move?.words?.text.split(' ').length).toBeLessThanOrEqual(CAPS.line);
  });
  it('a word form is one word', () => {
    const v = run(mv('act', { instructed: true, sources: [], words: words('done and done', 'word'), payload: { ops: [], label: 'x' } }));
    expect(v.move?.words?.text).toBe('done.');
  });
  it('more than 40 words of Jody\'s own before a tap are trimmed', () => {
    const m = mv('prepare', { anchor: { item: 'u1' }, words: words(long(36), 'prose'), payload: { title: long(8), result: 'email', stage: 'review', data: { a: 'b' } } });
    expect(ownWords(m)).toBeGreaterThan(CAPS.surface);
    const v = run(m);
    expect(v.move && ownWords(v.move)).toBeLessThanOrEqual(CAPS.surface);
    expect(rules(v)).toContain('M5');
  });
  it('wordsCapFor follows the kind: a note and a place are tighter than a line', () => {
    expect(wordsCapFor(mv('note', { words: words('a') }))).toBe(12);
    expect(wordsCapFor(mv('place', { words: words('a') }))).toBe(12);
    expect(wordsCapFor(mv('say', { words: words('a') }))).toBe(25);
    expect(wordsCapFor(mv('say', { words: words('a', 'prose') }))).toBe(40);
    expect(wordsCapFor(mv('say'))).toBe(0);
  });
  it('a why of more than 12 words is cut to 12', () => {
    const v = run(mv('note', { anchor: { item: 'u1' }, words: words('Thursday is free.'), why: long(20) }));
    expect(v.move?.why.split(' ')).toHaveLength(CAPS.why);
  });
  // EXPRESSION_LAYER_SPEC section 11 correction_logged: every correction appears in the trace.
  it('a why trimmed to 12 words leaves no Correction in the trace', () => {
    const v = run(mv('note', { anchor: { item: 'u1' }, words: words('Thursday is free.'), why: long(20) }));
    expect(v.corrections.length).toBeGreaterThan(0);
  });
});

describe('M13: a list has three to five items', () => {
  const list = (items: string[]) => ({ form: 'list' as const, text: 'Open', items });
  it('three to five items stay a list', () => {
    for (const n of [3, 4, 5]) {
      const v = run(mv('say', { words: list(['red', 'blue', 'green', 'pink', 'grey'].slice(0, n)) }));
      expect(v.move?.words?.form, `${n} items`).toBe('list');
    }
  });
  it('a 2-item list becomes a sentence, in a line', () => {
    const v = run(mv('say', { words: list(['first thing', 'second thing']) }));
    expect(v.move?.words).toEqual({ form: 'line', text: 'Open first thing second thing' });
    expect(v.corrections[0]).toMatchObject({ rule: 'M13', from: 'say', to: 'say' });
  });
  it('a 1-item list becomes a sentence too', () => {
    const v = run(mv('say', { words: list(['only thing']) }));
    expect(v.move?.words?.form).toBe('line');
  });
  it('a 6-item list becomes a page with a bullet per item', () => {
    const items = ['one', 'two', 'three', 'four', 'five', 'six'];
    const v = run(mv('say', { words: list(items) }));
    expect(v.move?.kind).toBe('page');
    expect(v.move?.kind === 'page' && v.move.payload.body_md).toBe(items.map((i) => `- ${i}`).join('\n'));
    expect(v.move?.words?.form).toBe('line');
    expect(v.corrections[0]).toMatchObject({ rule: 'M13', from: 'say', to: 'page' });
  });
  it('a page made from a list on a note keeps the note\'s item as its anchor', () => {
    const v = run(mv('note', { anchor: { item: 'u1' }, words: list(['a', 'b', 'c', 'd', 'e', 'f']) }));
    expect(v.move?.anchor).toEqual({ item: 'u1' });
  });
});

describe('M12: the payload has its primitive\'s shape', () => {
  it('a prepare without a title is blocked', () => {
    const v = run(mv('prepare', { anchor: { item: 'u1' }, payload: { title: '', result: 'email', stage: 'review', data: {} } }));
    expect(v.move).toBeNull();
    expect(v.corrections.at(-1)).toMatchObject({ rule: 'M12', to: 'blocked' });
  });
  it('a prepare without a result kind is blocked', () => {
    expect(run(mv('prepare', { anchor: { item: 'u1' }, payload: { title: 'Draft reply', result: '', stage: 'review', data: {} } })).move).toBeNull();
  });
  it('a proposal with no change is blocked', () => {
    const v = run(mv('propose', { anchor: { item: 'u1' }, payload: { change: [], preview: 'ghost', expires_at: T0 + DAY } }));
    expect(v.move).toBeNull();
    expect(rules(v)).toContain('M12');
  });
  it('a page with no body is blocked', () => {
    expect(run(mv('page', { anchor: { item: 'u1' }, payload: { title: 'Notes', body_md: '  ', folder: 'jody' } })).move).toBeNull();
  });
  it.each(['note', 'place', 'say'] as const)('a %s with no words is blocked', (kind) => {
    const v = run(mv(kind, { anchor: kind === 'say' ? { surface: 'bubble' } : { item: 'u1' } }));
    expect(v.move).toBeNull();
    expect(rules(v)).toContain('M12');
  });
});

describe('M7: a claim has a source', () => {
  it('a move with no source is blocked', () => {
    const v = run(mv('note', { anchor: { item: 'u1' }, words: words('Thursday is free.'), sources: [] }));
    expect(v.move).toBeNull();
    expect(v.corrections.at(-1)).toMatchObject({ rule: 'M7', to: 'blocked' });
  });
  it('a retire needs none', () => {
    expect(run(mv('retire', { sources: [] })).move?.kind).toBe('retire');
  });
  it('an instructed act needs none, an uninstructed one does', () => {
    expect(run(mv('act', { instructed: true, sources: [], payload: { ops: [], label: 'x' } })).move?.kind).toBe('act');
    expect(run(mv('act', { sources: [], payload: { ops: [], label: 'x' } })).move).toBeNull();
  });
});

describe('M6: grounding', () => {
  it('a figure that is in the evidence passes', () => {
    expect(run(mv('note', { anchor: { item: 'u1' }, words: words('Renewal is $420k.') })).move?.kind).toBe('note');
  });
  it('an ungrounded figure blocks, names the token in `missing`, and logs the correction', () => {
    const v = run(mv('note', { anchor: { item: 'u1' }, words: words('Renewal is $430k.') }));
    expect(v.move).toBeNull();
    expect(v.missing).toEqual(['$430k']);
    expect(v.corrections.at(-1)).toMatchObject({ rule: 'M6', to: 'blocked', detail: expect.stringContaining('$430k') });
  });
  it('an ungrounded time blocks', () => {
    expect(run(mv('note', { anchor: { item: 'u1' }, words: words('Call at 5 pm.') })).missing).toEqual(['5 pm']);
  });
  it('an ungrounded name blocks', () => {
    expect(run(mv('note', { anchor: { item: 'u1' }, words: words('Zephyr wrote.') })).missing).toEqual(['Zephyr']);
  });
  it('the allow list lets the principal be named', () => {
    expect(run(mv('note', { anchor: { item: 'u1' }, words: words('Alex has a call.') })).move?.kind).toBe('note');
  });
  it('card data counts: a wrong figure in prepare data blocks', () => {
    const m = mv('prepare', { anchor: { item: 'u1' }, payload: { title: 'Draft reply', result: 'email', stage: 'review', data: { body: 'Terms are $999,000.' } } });
    expect(run(m).missing).toEqual(['$999,000']);
  });
  it('a tool name and its arguments are not read as claims', () => {
    const m = mv('prepare', { anchor: { item: 'u1' }, payload: { title: 'Draft reply', result: 'email', stage: 'review', data: { tool: 'gmail.create_draft', args: { n: 12345 }, note: 'plain' } } });
    expect(run(m).move?.kind).toBe('prepare');
  });
  it('the words of a list item are checked too', () => {
    const m = mv('say', { words: { form: 'list', text: 'Open', items: ['costs $77', 'two', 'three'] } });
    expect(run(m).missing).toEqual(['$77']);
  });
  it('a question and its options are checked', () => {
    const m = mv('ask', { anchor: { item: 'u1' }, payload: { question: 'Hold 4pm?', options: [{ label: 'Yes' }, { label: 'No' }], default_index: 0, default_at: null } });
    expect(run(m).missing).toEqual(['4pm']);
  });
});

describe('M8: private moves wait for a private moment', () => {
  const inMeeting = () => sit({ events: [event('m1', T0 - 600_000, T0 + 600_000)] });
  const meetingTab = () => withSit(sit(), { attention: { meeting_tab_in_front: true } });
  const priv = () => mv('note', { anchor: { item: 'u1' }, words: words('Rachel is leaving Redwood.'), private: true });
  it('a private move is held while they are in a meeting', () => {
    const v = run(priv(), { situation: inMeeting() });
    expect(v.held).toBe(true);
    expect(v.move?.kind).toBe('note');
    expect(v.corrections.at(-1)).toMatchObject({ rule: 'M8', to: 'held' });
  });
  it('a private move is held while a meeting tab is in front', () => {
    expect(run(priv(), { situation: meetingTab() }).held).toBe(true);
  });
  it('a private move is delivered at a private moment', () => {
    const v = run(priv());
    expect(v.held).toBe(false);
    expect(v.move?.kind).toBe('note');
  });
  it('a move that is not private is delivered in a meeting', () => {
    const v = run(mv('note', { anchor: { item: 'u1' }, words: words('Thursday is free.') }), { situation: inMeeting() });
    expect(v.held).toBe(false);
  });
  it('a private notification is blocked, not held', () => {
    const v = run(mv('notify', { anchor: { surface: 'notification' }, words: words('Rachel replied.'), private: true }));
    expect(v.move).toBeNull();
    expect(v.corrections.at(-1)).toMatchObject({ rule: 'M8', to: 'blocked' });
  });
});

describe('M9: an outward move that was not instructed waits for a tap', () => {
  it('is forced to ask', () => {
    const v = run(mv('prepare', { anchor: { item: 'u1' }, reversibility: 'outward', autonomy: 'auto' }));
    expect(v.move?.autonomy).toBe('ask');
    expect(v.corrections[0]).toMatchObject({ rule: 'M9' });
  });
  it('an instructed outward move keeps its autonomy', () => {
    const v = run(mv('prepare', { anchor: { item: 'u1' }, reversibility: 'outward', autonomy: 'auto', instructed: true }));
    expect(v.move?.autonomy).toBe('auto');
  });
  it('an outward move already at ask or suggest is left alone', () => {
    expect(run(mv('prepare', { anchor: { item: 'u1' }, reversibility: 'outward', autonomy: 'suggest' })).corrections).toEqual([]);
  });
});

describe('M10: a notification is one line and opens something', () => {
  it('passes with a line and an item that exists', () => {
    expect(run(mv('notify', { anchor: { surface: 'notification' }, words: words('Rachel replied.') })).move?.kind).toBe('notify');
  });
  it('is blocked without words', () => {
    const v = run(mv('notify', { anchor: { surface: 'notification' } }));
    expect(v.move).toBeNull();
    expect(v.corrections.at(-1)).toMatchObject({ rule: 'M10', to: 'blocked' });
  });
  it('is blocked when the item it opens is not on the board', () => {
    const v = run(mv('notify', { anchor: { surface: 'notification' }, words: words('Rachel replied.'), payload: { title: 'Rachel replied', open: 'gone' } }));
    expect(v.move).toBeNull();
    expect(rules(v)).toContain('M10');
  });
});

describe('M11: board budgets', () => {
  const full = () => withSit(sit(), { board: { jody_items_in_view: DEFAULT_BUDGETS.jody_items_in_view_max } });
  const bWithBrief = () => board([item('u1'), widget('w1', 'brief')]);
  it('a full board folds a quiet new item into the brief', () => {
    const v = run(mv('place', { anchor: { zone: 'now' }, words: words('Thursday is free.'), rung: 2 }), { situation: full(), board: bWithBrief() });
    expect(v.move).toMatchObject({ kind: 'refresh', anchor: { widget: 'brief' }, payload: { data: { lines: ['Thursday is free.'] } } });
    expect(v.corrections[0]).toMatchObject({ rule: 'M11', from: 'place', to: 'refresh' });
  });
  it('a full board with no brief widget holds it', () => {
    const v = run(mv('place', { anchor: { zone: 'now' }, words: words('Thursday is free.'), rung: 2 }), { situation: full() });
    expect(v.held).toBe(true);
    expect(v.corrections[0]).toMatchObject({ rule: 'M11', to: 'held' });
  });
  it('a full board does not hold rung 3 and above', () => {
    const v = run(mv('place', { anchor: { zone: 'now' }, words: words('Thursday is free.'), rung: 3 }), { situation: full(), board: bWithBrief() });
    expect(v.move?.kind).toBe('place');
  });
  it('a full board does not hold what the person asked for', () => {
    const v = run(mv('place', { anchor: { zone: 'now' }, words: words('Thursday is free.'), rung: 2, instructed: true }), { situation: full(), board: bWithBrief() });
    expect(v.move?.kind).toBe('place');
  });
  it('one under the limit is fine', () => {
    const s = withSit(sit(), { board: { jody_items_in_view: DEFAULT_BUDGETS.jody_items_in_view_max - 1 } });
    expect(run(mv('place', { anchor: { zone: 'now' }, words: words('Thursday is free.'), rung: 2 }), { situation: s }).corrections).toEqual([]);
  });
  it('a fourth open question is held', () => {
    const s = withSit(sit(), { board: { open_questions: DEFAULT_BUDGETS.open_questions_max } });
    const v = run(mv('ask', { anchor: { item: 'u1' }, rung: 3 }), { situation: s });
    expect(v.held).toBe(true);
    expect(v.corrections.at(-1)).toMatchObject({ rule: 'M11', to: 'held' });
  });
  it('an instructed question is never held for the budget', () => {
    const s = withSit(sit(), { board: { open_questions: 9 } });
    expect(run(mv('ask', { anchor: { item: 'u1' }, instructed: true }), { situation: s }).held).toBe(false);
  });
  it('custom budgets are respected', () => {
    const s = withSit(sit(), { board: { jody_items_in_view: 2 } });
    const v = run(mv('place', { anchor: { zone: 'now' }, words: words('Thursday is free.'), rung: 2 }), { situation: s, budgets: { ...DEFAULT_BUDGETS, jody_items_in_view_max: 2 } });
    expect(v.held).toBe(true);
  });
});

describe('shownText', () => {
  it('lists every string a person will read', () => {
    expect(shownText(mv('say', { words: { form: 'list', text: 'Open', items: ['a', 'b', 'c'] } }))).toEqual(['Open', 'a', 'b', 'c']);
    expect(shownText(mv('ask', { words: words('Pick'), payload: { question: 'Which?', options: [{ label: 'One' }, { label: 'Two' }], default_index: 0, default_at: null } }))).toEqual(['Pick', 'Which?', 'One', 'Two']);
    expect(shownText(mv('page', { payload: { title: 'T', body_md: 'Body', folder: 'jody' } }))).toEqual(['T', 'Body']);
    expect(shownText(mv('notify', { words: words('Line'), payload: { title: 'Head', open: 'u1' } }))).toEqual(['Line', 'Head']);
  });
  it('skips tool and args inside card data', () => {
    const m = mv('prepare', { payload: { title: 'T', result: 'email', stage: 'review', data: { subject: 'S', tool: 'gmail.send', send: { tool: 'x', args: { a: 'secret' } } } } });
    expect(shownText(m)).toEqual(['T', 'S']);
  });
  it('a none shows nothing', () => expect(shownText(mv('none'))).toEqual([]));
});
