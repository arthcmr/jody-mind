import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyOps, compile, metaOf, resetIds, resolveProposal, sameBoard, validate, DEFAULT_BUDGETS, isJodys,
  type BoardSnapshot, type Item, type Move, type Op,
} from '../src/index.js';
import { DAY, T0, board, item, jodyItem, mv, sit, widget, words } from './helpers.js';

const META_MODES = ['item', 'data'] as const;

/** A board with the person's items (u1, u2, far), Jody's (j1, j2) and a brief widget. */
function world(): BoardSnapshot {
  return board([
    item('u1', { x: 500, y: 200, text: 'Review pricing' }),
    item('u2', { x: 500, y: 400, text: 'Call vendor' }),
    item('far', { x: 5000, y: 5000, text: 'Far away' }),
    jodyItem('j1', { x: 700, y: 200, text: 'Rachel is waiting' }),
    jodyItem('j2', { x: 900, y: 600, text: 'Second' }),
    widget('w1', 'brief'),
  ]);
}

const scenarios: Record<string, () => Move> = {
  none: () => mv('none'),
  act: () => mv('act', { instructed: true, payload: { ops: [{ op: 'patch', id: 'u1', set: { x: 120, y: 130 } }, { op: 'add', item: jodyItem('a1', { x: 60, y: 60 }) }], label: 'Moved a note' } }),
  note: () => mv('note', { anchor: { item: 'u1' }, words: words('Thursday is free.'), payload: { link: 'x', action: { label: 'Hold it', kind: 'hold' } } }),
  place: () => mv('place', { anchor: { zone: 'now' }, words: words('Rachel needs terms.'), payload: { color: 'yellow' } }),
  refresh: () => mv('refresh', { anchor: { item: 'j1' }, payload: { data: { lines: ['new'] } } }),
  ask: () => mv('ask', { anchor: { item: 'u1' }, case_id: 'c1' }),
  prepare: () => mv('prepare', { anchor: { item: 'u1' }, payload: { title: 'Draft reply', result: 'email', stage: 'review', data: { subject: 'terms' }, send: { tool: 'gmail.create_draft', args: {} } }, words: words('Draft is ready.') }),
  propose: () => mv('propose', { anchor: { item: 'u1' }, payload: { change: [{ op: 'patch', id: 'u1', set: { x: 900, y: 300 } }], preview: 'arrow', expires_at: T0 + 7 * DAY }, words: words('Move this to now?') }),
  gather: () => mv('gather', { anchor: { item: 'u1' }, payload: { items: ['j1', 'u2', 'ghost'], layout: 'row' } }),
  page: () => mv('page', { anchor: { zone: 'to_sort' }, words: words('Notes are in a page.'), payload: { title: 'Notes', body_md: 'a few lines of text.', folder: 'jody' } }),
  say: () => mv('say', { words: words('Done.'), payload: { refs: ['j1', 'ghost'] } }),
  notify: () => mv('notify', { anchor: { surface: 'notification' }, words: words('Rachel replied.'), payload: { title: 'Rachel replied', open: 'u1' } }),
  retire: () => mv('retire', { payload: { items: ['j1', 'u1'] } }),
};

const ids = (b: BoardSnapshot) => Object.keys(b.items).sort();
const snapshot = (b: BoardSnapshot) => JSON.parse(JSON.stringify(b)) as BoardSnapshot;
const patchedOrRemoved = (ops: Op[]) => ops.filter((o): o is Extract<Op, { op: 'patch' | 'remove' }> => o.op === 'patch' || o.op === 'remove').map((o) => o.id);

beforeEach(() => resetIds());

describe.each(Object.keys(scenarios))('compile %s', (kind) => {
  for (const metaIn of META_MODES) describe(`metaIn ${metaIn}`, () => {
    const run = () => { const b = world(); const m = scenarios[kind]!(); return { b, m, c: compile(m, b, { now: T0, metaIn }) }; };

    it('is undoable: applying the transaction and then its inverse gives the same board', () => {
      const { b, c } = run();
      const after = applyOps(b, c.txn.ops);
      const back = applyOps(after, c.inverse.ops);
      expect(sameBoard(back, b)).toBe(true);
    });

    it('does not change the board it is given', () => {
      const b = world();
      const before = snapshot(b);
      compile(scenarios[kind]!(), b, { now: T0, metaIn });
      expect(JSON.parse(JSON.stringify(b))).toEqual(before);
    });

    it('keeps the camera still: the view never changes and no op names it', () => {
      const { b, c } = run();
      const after = applyOps(b, c.txn.ops);
      expect(after.view).toEqual(b.view);
      expect(JSON.stringify(c.txn.ops)).not.toMatch(/"view"|camera|viewport/i);
      expect(JSON.stringify(c.presence)).not.toMatch(/camera|viewport/i);
    });

    it('is one agent transaction with a label and an undo step', () => {
      const { c } = run();
      expect(c.txn).toMatchObject({ source: 'agent', undo: 'step' });
      expect(c.inverse).toMatchObject({ source: 'agent' });
      if (kind !== 'none') expect(c.txn.label.length).toBeGreaterThan(0);
    });

    it('leaves the person\'s items alone unless the act was instructed', () => {
      const { b, m, c } = run();
      const touched = patchedOrRemoved(c.txn.ops);
      for (const id of touched) {
        const it = b.items[id];
        if (!it || isJodys(it)) continue;
        expect(m.kind === 'act' && m.instructed, `${kind} changed ${id}`).toBe(true);
      }
    });

    it('records exactly the items it created, each a new id', () => {
      const { b, c } = run();
      const added = c.txn.ops.flatMap((o) => (o.op === 'add' ? [o.item.id] : []));
      // An instructed act brings its own ops: those adds are not "created by compile".
      if (kind !== 'act') expect(c.created).toEqual(added);
      for (const id of c.created) expect(b.items[id]).toBeUndefined();
      expect(new Set(c.created).size).toBe(c.created.length);
    });

    it('marks every item it creates as Jody\'s, with the move\'s meta in the right place', () => {
      const { b, m, c } = run();
      const after = applyOps(b, c.txn.ops);
      for (const id of c.created) {
        const it = after.items[id]!;
        expect(it.by).toBe('jody');
        expect(it.born).toBe(T0);
        const meta = metaOf(it);
        expect(meta?.move).toBe(m.id);
        expect(meta?.why).toBe(m.why);
        expect(meta?.sources).toEqual(m.sources);
        if (metaIn === 'item') { expect(it.jody).toBeDefined(); expect((it.data as { jody?: unknown }).jody).toBeUndefined(); }
        else { expect(it.jody).toBeUndefined(); expect((it.data as { jody?: unknown }).jody).toBeDefined(); }
      }
    });

    it('is a pure function of its inputs', () => {
      const m = scenarios[kind]!();
      resetIds();
      const a = compile(m, world(), { now: T0, metaIn });
      resetIds();
      const b = compile(m, world(), { now: T0, metaIn });
      expect(JSON.stringify(a.txn.ops)).toBe(JSON.stringify(b.txn.ops));
    });
  });
});

describe('proposed_not_applied', () => {
  for (const metaIn of META_MODES) describe(`metaIn ${metaIn}`, () => {
    const setup = () => {
      const b = world();
      const m = scenarios.propose!();
      const c = compile(m, b, { now: T0, metaIn });
      const after = applyOps(b, c.txn.ops);
      return { b, m, c, after, ghost: c.created[0]! };
    };
    it('adds a ghost and leaves the target exactly as it was', () => {
      const { b, c, after, ghost } = setup();
      expect(c.created).toHaveLength(1);
      expect(after.items[ghost]?.type).toBe('proposal');
      expect(after.items.u1).toEqual(b.items.u1);
      expect(patchedOrRemoved(c.txn.ops)).toEqual([]);
    });
    it('keeps the change on the ghost, with the preview, the state and the expiry', () => {
      const { after, ghost } = setup();
      const meta = metaOf(after.items[ghost]!);
      expect(meta).toMatchObject({ state: 'proposed', preview: 'arrow', expires_at: T0 + 7 * DAY });
      expect(meta?.change).toEqual([{ op: 'patch', id: 'u1', set: { x: 900, y: 300 } }]);
    });
    it('draws the ghost where the item would go', () => {
      const { after, ghost } = setup();
      expect(after.items[ghost]).toMatchObject({ x: 900, y: 300, w: 160, h: 112 });
    });
    it('applies the change only when accepted, and removes the ghost', () => {
      const { after, ghost } = setup();
      const ops = resolveProposal(after, ghost, true, metaIn);
      const accepted = applyOps(after, ops);
      expect(accepted.items.u1).toMatchObject({ x: 900, y: 300 });
      expect(accepted.items[ghost]).toBeUndefined();
    });
    it('declining removes the ghost and changes nothing else', () => {
      const { b, after, ghost } = setup();
      const declined = applyOps(after, resolveProposal(after, ghost, false, metaIn));
      expect(sameBoard(declined, b)).toBe(true);
    });
    it('resolving a ghost that is gone does nothing', () => {
      const { after } = setup();
      expect(resolveProposal(after, 'nope', true, metaIn)).toEqual([]);
    });
  });

  it('an uninstructed act on the person\'s item, once validated, changes nothing until accepted', () => {
    const b = world();
    const act = mv('act', { payload: { ops: [{ op: 'patch', id: 'u1', set: { x: 10 } }, { op: 'remove', id: 'u2' }], label: 'Tidied' } });
    const v = validate(act, { board: b, situation: sit(), budgets: DEFAULT_BUDGETS, offered: [], evidence: { evidence: [] } });
    expect(v.move?.kind).toBe('propose');
    const c = compile(v.move!, b, { now: T0 });
    const after = applyOps(b, c.txn.ops);
    expect(after.items.u1).toEqual(b.items.u1);
    expect(after.items.u2).toEqual(b.items.u2);
    const accepted = applyOps(after, resolveProposal(after, c.created[0]!, true));
    expect(accepted.items.u1?.x).toBe(10);
    expect(accepted.items.u2).toBeUndefined();
  });

  it('a proposal that removes an item is drawn over that item', () => {
    const b = world();
    const m = mv('propose', { anchor: { item: 'u2' }, payload: { change: [{ op: 'remove', id: 'u2' }], preview: 'strike', expires_at: T0 + DAY } });
    const c = compile(m, b, { now: T0 });
    const ghost = applyOps(b, c.txn.ops).items[c.created[0]!]!;
    expect(ghost).toMatchObject({ x: 500, y: 400 });
    expect((ghost.data as { about?: string }).about).toBe('u2');
  });
});

describe('notes', () => {
  it('a note is parented to its anchor and covers nothing else', () => {
    const b = world();
    const c = compile(scenarios.note!(), b, { now: T0 });
    const note = applyOps(b, c.txn.ops).items[c.created[0]!]!;
    expect(note.type).toBe('sticker');
    expect(note.parent).toEqual({ id: 'u1' });
    expect(note.data).toMatchObject({ kind: 'note', text: 'Thursday is free.', noteMode: 'always' });
    // It sits on the corner of the item it is about.
    expect(note.x).toBeGreaterThan(b.items.u1!.x);
    expect(note.y).toBeLessThan(b.items.u1!.y + 1);
  });
  it('a note without an anchor item becomes a sticky beside nothing, in a zone', () => {
    const c = compile(mv('note', { anchor: { zone: 'now' }, words: words('Thursday is free.') }), world(), { now: T0 });
    const it = applyOps(world(), c.txn.ops).items[c.created[0]!]!;
    expect(it.type).toBe('sticky');
    expect(it.parent).toBeUndefined();
  });
  it('a new note in a zone lands inside that zone and covers no other item', () => {
    const b = board([
      item('a', { x: 900, y: 180 }), item('b', { x: 1070, y: 180 }), item('c', { x: 900, y: 300 }),
    ]);
    const c = compile(mv('place', { anchor: { zone: 'now' }, words: words('Rachel needs terms.') }), b, { now: T0 });
    const it = applyOps(b, c.txn.ops).items[c.created[0]!]!;
    const zone = b.zones!.now!;
    expect(it.x).toBeGreaterThanOrEqual(zone.x);
    expect(it.y).toBeGreaterThanOrEqual(zone.y);
    for (const other of Object.values(b.items)) {
      const overlap = it.x < other.x + other.w && it.x + it.w > other.x && it.y < other.y + other.h && it.y + it.h > other.y;
      expect(overlap, `covers ${other.id}`).toBe(false);
    }
  });
  it('a place with no anchor lands in To sort', () => {
    const b = world();
    const c = compile(mv('place', { words: words('Rachel needs terms.') }), b, { now: T0 });
    const it = applyOps(b, c.txn.ops).items[c.created[0]!]!;
    const z = b.zones!.to_sort!;
    expect(it.x).toBeGreaterThanOrEqual(z.x);
    expect(it.x + it.w).toBeLessThanOrEqual(z.x + z.w);
  });
});

describe('presence: off-screen changes count instead of moving the cursor', () => {
  it('a note on an item in view sends the cursor to the new item and counts nothing', () => {
    const c = compile(scenarios.note!(), world(), { now: T0 });
    expect(c.presence.off_screen).toBe(0);
    expect(c.presence.cursor).toEqual([{ to: { item: c.created[0] } }]);
  });
  it('a note on an item out of view only adds to the count', () => {
    const c = compile(mv('note', { anchor: { item: 'far' }, words: words('Thursday is free.') }), world(), { now: T0 });
    expect(c.presence.off_screen).toBe(1);
    expect(c.presence.cursor).toEqual([]);
    expect(c.txn.ops).toHaveLength(1);
  });
  it('a refresh of an item out of view counts one and does not glide', () => {
    const b = board([jodyItem('jf', { x: 5000, y: 5000 }), item('u1')]);
    const c = compile(mv('refresh', { anchor: { item: 'jf' } }), b, { now: T0 });
    expect(c.presence.off_screen).toBe(1);
    expect(c.presence.cursor).toEqual([]);
    expect(c.presence.glide).toEqual([]);
  });
  it('with no view at all (the board is not in front) every change is off screen', () => {
    const b: BoardSnapshot = { ...world(), view: undefined as never };
    delete (b as { view?: unknown }).view;
    const c = compile(scenarios.note!(), b, { now: T0 });
    expect(c.presence.off_screen).toBe(1);
    expect(c.presence.cursor).toEqual([]);
  });
  it('a say or a notify touches nothing and counts nothing', () => {
    for (const k of ['say', 'notify'] as const) {
      const c = compile(scenarios[k]!(), world(), { now: T0 });
      expect(c.txn.ops).toEqual([]);
      expect(c.presence.off_screen).toBe(0);
      expect(c.presence.cursor).toEqual([]);
    }
  });
  it('a say keeps only the refs that exist, and a notify carries its title and target', () => {
    expect(compile(scenarios.say!(), world(), { now: T0 }).presence.bubble).toEqual({ text: 'Done.', refs: ['j1'] });
    expect(compile(scenarios.notify!(), world(), { now: T0 }).presence.notification).toEqual({ title: 'Rachel replied', body: 'Rachel replied.', open: 'u1' });
  });
  it('a toast with Undo is offered for an automatic act, and not for one that waits for a tap', () => {
    const auto = compile(mv('act', { instructed: true, autonomy: 'auto', reversibility: 'reversible', payload: { ops: [{ op: 'patch', id: 'j1', set: { x: 5 } }], label: 'Moved a note' } }), world(), { now: T0, toast_ms: 5000 });
    expect(auto.presence.toast).toEqual({ title: 'Moved a note', undo: true, ms: 5000 });
    const asks = compile(mv('act', { instructed: true, autonomy: 'ask', payload: { ops: [{ op: 'patch', id: 'j1', set: { x: 5 } }], label: 'Moved a note' } }), world(), { now: T0 });
    expect(asks.presence.toast).toBeUndefined();
  });
  it('a move on Jody\'s own board items that is only "own" shows no toast', () => {
    expect(compile(scenarios.note!(), world(), { now: T0 }).presence.toast).toBeUndefined();
  });
  it('an item that moves is reported as a glide', () => {
    const c = compile(scenarios.gather!(), world(), { now: T0 });
    expect(c.presence.glide).toEqual(['j1']);
  });
});

describe('retire: fade first, remove second', () => {
  const retire = (b: BoardSnapshot) => compile(mv('retire', { payload: { items: ['j1'] } }), b, { now: T0 });
  it('the first pass fades the item and leaves it on the board', () => {
    const b = world();
    const c = retire(b);
    expect(c.txn.ops).toEqual([{ op: 'patch', id: 'j1', set: {}, data: { faded: true } }]);
    const after = applyOps(b, c.txn.ops);
    expect(after.items.j1).toBeDefined();
    expect((after.items.j1!.data as { faded?: boolean }).faded).toBe(true);
  });
  it('the second pass removes the faded item', () => {
    const b1 = applyOps(world(), retire(world()).txn.ops);
    const c2 = retire(b1);
    expect(c2.txn.ops).toEqual([{ op: 'remove', id: 'j1' }]);
    expect(applyOps(b1, c2.txn.ops).items.j1).toBeUndefined();
  });
  it('both passes can be undone', () => {
    const b0 = world();
    const c1 = retire(b0);
    const b1 = applyOps(b0, c1.txn.ops);
    expect(sameBoard(applyOps(b1, c1.inverse.ops), b0)).toBe(true);
    const c2 = retire(b1);
    const b2 = applyOps(b1, c2.txn.ops);
    expect(sameBoard(applyOps(b2, c2.inverse.ops), b1)).toBe(true);
  });
  it('never touches an item the person made, or one that is not there', () => {
    const c = compile(mv('retire', { payload: { items: ['u1', 'ghost'] } }), world(), { now: T0 });
    expect(c.txn.ops).toEqual([]);
  });
});

describe('the other kinds', () => {
  it('none changes nothing', () => {
    const b = world();
    const c = compile(mv('none'), b, { now: T0 });
    expect(c.txn.ops).toEqual([]);
    expect(c.created).toEqual([]);
  });
  it('an act applies its own ops as given', () => {
    const ops: Op[] = [{ op: 'patch', id: 'j1', set: { x: 5 } }];
    expect(compile(mv('act', { payload: { ops, label: 'Moved a note' } }), world(), { now: T0 }).txn.ops).toEqual(ops);
  });
  it('a refresh patches the data of its target and stamps the time', () => {
    const b = world();
    const c = compile(scenarios.refresh!(), b, { now: T0 });
    expect(c.txn.ops).toEqual([{ op: 'patch', id: 'j1', set: {}, data: { ai: { lines: ['new'] }, updated: T0 } }]);
  });
  it('a refresh of a widget by recipe key patches the widget', () => {
    const c = compile(mv('refresh', { anchor: { widget: 'brief' } }), world(), { now: T0 });
    expect(c.txn.ops[0]).toMatchObject({ op: 'patch', id: 'w1' });
  });
  it('a refresh with no target does nothing', () => {
    expect(compile(mv('refresh', { anchor: { item: 'ghost' } }), world(), { now: T0 }).txn.ops).toEqual([]);
  });
  it('an ask puts a question on its item and carries the options and the default', () => {
    const b = world();
    const c = compile(scenarios.ask!(), b, { now: T0 });
    const q = applyOps(b, c.txn.ops).items[c.created[0]!]!;
    expect(q.parent).toEqual({ id: 'u1' });
    expect(q.data).toMatchObject({ kind: 'question', pulse: true, question: { text: 'Hold it?', options: ['Yes', 'No'], answered: null, default_index: 0, default_at: null } });
    expect(metaOf(q)?.case).toBe('c1');
  });
  it('an ask with no item to sit on brings its own note', () => {
    const b = world();
    const c = compile(mv('ask', { anchor: { zone: 'now' }, words: words('Hold Thursday?') }), b, { now: T0 });
    expect(c.created).toHaveLength(2);
    const after = applyOps(b, c.txn.ops);
    const [host, q] = c.created.map((id) => after.items[id]!);
    expect(host!.type).toBe('sticky');
    expect(q!.parent).toEqual({ id: host!.id });
  });
  it('a prepare makes a task section with a result card inside it, and points at the card they handed over', () => {
    const b = world();
    const c = compile(scenarios.prepare!(), b, { now: T0 });
    const after = applyOps(b, c.txn.ops);
    const [section, result] = c.created.map((id) => after.items[id]!);
    expect(section).toMatchObject({ type: 'section', data: { variant: 'task', title: 'Draft reply', stage: 'review', sticky: 'u1' } });
    expect(result).toMatchObject({ type: 'result', parent: { id: section!.id }, data: { kind: 'email', state: 'ready', subject: 'terms', pointer: 'Draft is ready.', send: { tool: 'gmail.create_draft' } } });
  });
  it('a working task shows as loading and a done one as done', () => {
    const state = (stage: 'working' | 'done') => {
      const m = mv('prepare', { anchor: { zone: 'now' }, payload: { title: 'Draft reply', result: 'email', stage, data: {} } });
      const c = compile(m, world(), { now: T0 });
      return (applyOps(world(), c.txn.ops).items[c.created[1]!]!.data as { state: string }).state;
    };
    expect(state('working')).toBe('loading');
    expect(state('done')).toBe('done');
  });
  it('a gather links items with edges and moves only Jody\'s own', () => {
    const b = world();
    const c = compile(scenarios.gather!(), b, { now: T0 });
    const after = applyOps(b, c.txn.ops);
    expect(c.created.map((id) => after.items[id]!.type)).toEqual(['edge', 'edge']);
    expect(c.created.map((id) => (after.items[id]!.data as { to: string }).to)).toEqual(['j1', 'u2']);
    expect(after.items.u2).toEqual(b.items.u2);
    expect(after.items.j1!.x).not.toBe(b.items.j1!.x);
    expect(patchedOrRemoved(c.txn.ops)).toEqual(['j1']);
  });
  it('a page makes a doc item holding the text and a pointer line', () => {
    const b = world();
    const c = compile(scenarios.page!(), b, { now: T0 });
    const doc = applyOps(b, c.txn.ops).items[c.created[0]!]!;
    expect(doc).toMatchObject({ type: 'doc', data: { title: 'Notes', body_md: 'a few lines of text.', folder: 'jody', pointer: 'Notes are in a page.' } });
  });
  it('a private move marks its items private', () => {
    const b = world();
    const c = compile(mv('note', { anchor: { item: 'u1' }, words: words('Thursday is free.'), private: true }), b, { now: T0 });
    expect(metaOf(applyOps(b, c.txn.ops).items[c.created[0]!]!)?.private).toBe(true);
  });
  it('a move with no case leaves the case out of its meta', () => {
    const b = world();
    const c = compile(scenarios.note!(), b, { now: T0 });
    expect(metaOf(applyOps(b, c.txn.ops).items[c.created[0]!]!)).not.toHaveProperty('case');
  });
});

// EXPRESSION_LAYER_SPEC section 3: a compiled item is one of the kit's own primitives. The spot helper's `side` leaks onto it.
describe('item shape', () => {
  it('an item placed beside an anchor carries a stray `side` field that is not on Item', () => {
    const b = world();
    const c = compile(mv('prepare', { anchor: { item: 'u1' } }), b, { now: T0 });
    const section = applyOps(b, c.txn.ops).items[c.created[0]!]!;
    expect(Object.keys(section).sort()).toEqual(['born', 'by', 'data', 'h', 'id', 'jody', 'type', 'w', 'x', 'y']);
  });
});

describe('metaOf', () => {
  it('reads the meta from either place', () => {
    const j = { move: 'm1' };
    expect(metaOf({ ...item('a'), jody: j } as Item)).toEqual(j);
    expect(metaOf({ ...item('a'), data: { jody: j } } as Item)).toEqual(j);
    expect(metaOf(item('a'))).toBeUndefined();
  });
});
