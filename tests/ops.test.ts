import { describe, expect, it } from 'vitest';
import { agentTxn, applyOps, invertOps, sameBoard, type BoardSnapshot, type Op } from '../src/index.js';
import { board, item } from './helpers.js';

const b3 = () => board([item('a', { text: 'A', x: 10 }), item('b', { text: 'B', x: 20 }), item('c', { text: 'C', x: 30 })]);
const order = (b: BoardSnapshot) => b.order.join(',');

describe('applyOps', () => {
  it('add appends to the top of the order', () => {
    const r = applyOps(b3(), [{ op: 'add', item: item('d') }]);
    expect(order(r)).toBe('a,b,c,d');
    expect(r.items.d).toBeDefined();
  });
  it('add with an index inserts there', () => expect(order(applyOps(b3(), [{ op: 'add', item: item('d'), index: 1 }]))).toBe('a,d,b,c'));
  it('add with an index past the end appends', () => expect(order(applyOps(b3(), [{ op: 'add', item: item('d'), index: 99 }]))).toBe('a,b,c,d'));
  it('add with a negative index goes to the bottom', () => expect(order(applyOps(b3(), [{ op: 'add', item: item('d'), index: -5 }]))).toBe('d,a,b,c'));
  it('add of an id that exists is ignored', () => {
    const r = applyOps(b3(), [{ op: 'add', item: item('a', { text: 'other' }) }]);
    expect((r.items.a!.data as { text: string }).text).toBe('A');
    expect(order(r)).toBe('a,b,c');
  });
  it('remove deletes the item and its place in the order', () => {
    const r = applyOps(b3(), [{ op: 'remove', id: 'b' }]);
    expect(r.items.b).toBeUndefined();
    expect(order(r)).toBe('a,c');
  });
  it('remove of a missing id is a no-op', () => expect(sameBoard(applyOps(b3(), [{ op: 'remove', id: 'zz' }]), b3())).toBe(true));
  it('patch merges set into the item and leaves the rest', () => {
    const r = applyOps(b3(), [{ op: 'patch', id: 'a', set: { x: 99, locked: true } }]);
    expect(r.items.a).toMatchObject({ x: 99, y: 200, locked: true, by: 'you' });
  });
  it('patch with a key set to undefined removes that key', () => {
    const r = applyOps(b3(), [{ op: 'patch', id: 'a', set: { by: undefined } }]);
    expect('by' in r.items.a!).toBe(false);
  });
  it('patch merges data and removes a data key set to undefined', () => {
    const r = applyOps(b3(), [{ op: 'patch', id: 'a', set: {}, data: { extra: 1, text: undefined } }]);
    expect(r.items.a!.data).toEqual({ extra: 1 });
    const r2 = applyOps(r, [{ op: 'patch', id: 'a', set: {}, data: { more: 2 } }]);
    expect(r2.items.a!.data).toEqual({ extra: 1, more: 2 });
  });
  it('patch of a missing id is a no-op', () => expect(sameBoard(applyOps(b3(), [{ op: 'patch', id: 'zz', set: { x: 1 } }]), b3())).toBe(true));
  it('reorder to top moves the listed ids to the end, in the order given', () => expect(order(applyOps(b3(), [{ op: 'reorder', ids: ['a', 'b'], to: 'top' }]))).toBe('c,a,b'));
  it('reorder with no direction goes to the top', () => expect(order(applyOps(b3(), [{ op: 'reorder', ids: ['a'] }]))).toBe('b,c,a'));
  it('reorder to bottom moves them to the front', () => expect(order(applyOps(b3(), [{ op: 'reorder', ids: ['c'], to: 'bottom' }]))).toBe('c,a,b'));
  it('reorder to replace puts the listed ids first and keeps the rest after', () => expect(order(applyOps(b3(), [{ op: 'reorder', ids: ['c', 'a'], to: 'replace' }]))).toBe('c,a,b'));
  it('reorder ignores ids that are not on the board', () => expect(order(applyOps(b3(), [{ op: 'reorder', ids: ['zz', 'a'], to: 'top' }]))).toBe('b,c,a'));
  it('applies ops in order, so a later op sees an earlier one', () => {
    const r = applyOps(b3(), [{ op: 'add', item: item('d') }, { op: 'patch', id: 'd', set: { x: 5 } }, { op: 'remove', id: 'a' }]);
    expect(r.items.d!.x).toBe(5);
    expect(order(r)).toBe('b,c,d');
  });
  it('never changes the board it is given', () => {
    const b = b3();
    const copy = JSON.stringify(b);
    applyOps(b, [{ op: 'patch', id: 'a', set: { x: 1 }, data: { z: 1 } }, { op: 'remove', id: 'b' }, { op: 'add', item: item('d') }, { op: 'reorder', ids: ['c'], to: 'bottom' }]);
    expect(JSON.stringify(b)).toBe(copy);
  });
  it('keeps the view, the zones and the widgets', () => {
    const r = applyOps(b3(), [{ op: 'remove', id: 'a' }]);
    expect(r.view).toEqual(b3().view);
    expect(r.zones).toEqual(b3().zones);
  });
});

describe('invertOps', () => {
  const roundTrip = (b: BoardSnapshot, ops: Op[]) => {
    const after = applyOps(b, ops);
    return applyOps(after, invertOps(b, ops));
  };
  it('the inverse of an add is a remove', () => expect(invertOps(b3(), [{ op: 'add', item: item('d') }])).toEqual([{ op: 'remove', id: 'd' }]));
  it('the inverse of a remove adds the item back at its old place', () => {
    const b = b3();
    const inv = invertOps(b, [{ op: 'remove', id: 'b' }]);
    expect(inv).toEqual([{ op: 'add', item: b.items.b, index: 1 }]);
    expect(sameBoard(roundTrip(b, [{ op: 'remove', id: 'b' }]), b)).toBe(true);
  });
  it('the inverse of a patch restores the old values and drops keys that were new', () => {
    const b = b3();
    const ops: Op[] = [{ op: 'patch', id: 'a', set: { x: 99, locked: true }, data: { text: 'changed', extra: 1 } }];
    const inv = invertOps(b, ops);
    expect(inv).toEqual([{ op: 'patch', id: 'a', set: { x: 10, locked: undefined }, data: { text: 'A', extra: undefined } }]);
    expect(sameBoard(roundTrip(b, ops), b)).toBe(true);
  });
  it('the inverse of a reorder restores the order', () => {
    const b = b3();
    expect(sameBoard(roundTrip(b, [{ op: 'reorder', ids: ['c'], to: 'bottom' }]), b)).toBe(true);
    expect(sameBoard(roundTrip(b, [{ op: 'reorder', ids: ['a', 'b'], to: 'top' }]), b)).toBe(true);
  });
  it('inverts a sequence in reverse, so a later op that depends on an earlier one still undoes', () => {
    const b = b3();
    const ops: Op[] = [{ op: 'add', item: item('d') }, { op: 'patch', id: 'd', set: { x: 5 } }, { op: 'remove', id: 'a' }, { op: 'patch', id: 'b', set: { y: 1 } }];
    expect(sameBoard(roundTrip(b, ops), b)).toBe(true);
  });
  it('an add then a remove of the same id round-trips', () => {
    const b = b3();
    const ops: Op[] = [{ op: 'add', item: item('d') }, { op: 'remove', id: 'd' }];
    expect(sameBoard(roundTrip(b, ops), b)).toBe(true);
  });
  it('an add of an id that exists is not inverted (it did nothing)', () => {
    expect(invertOps(b3(), [{ op: 'add', item: item('a') }])).toEqual([]);
  });
  it('ops on missing ids have no inverse', () => {
    expect(invertOps(b3(), [{ op: 'remove', id: 'zz' }, { op: 'patch', id: 'zz', set: { x: 1 } }])).toEqual([]);
  });
  it('removing several items restores their order', () => {
    const b = b3();
    const ops: Op[] = [{ op: 'remove', id: 'a' }, { op: 'remove', id: 'c' }];
    expect(sameBoard(roundTrip(b, ops), b)).toBe(true);
  });
  it('holds for a few hundred random sequences of ops', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let run = 0; run < 300; run++) {
      const b = board(['a', 'b', 'c', 'd'].map((id, i) => item(id, { x: i * 50, text: id.toUpperCase() })));
      const pool = ['a', 'b', 'c', 'd', 'e', 'f'];
      const ops: Op[] = [];
      for (let k = rnd(6) + 1; k > 0; k--) {
        const id = pool[rnd(pool.length)]!;
        switch (rnd(5)) {
          case 0: ops.push({ op: 'add', item: item(id, { x: rnd(100) }), ...(rnd(2) ? { index: rnd(6) } : {}) }); break;
          case 1: ops.push({ op: 'remove', id }); break;
          case 2: ops.push({ op: 'patch', id, set: { x: rnd(500), ...(rnd(2) ? { locked: true } : {}) } }); break;
          case 3: ops.push({ op: 'patch', id, set: {}, data: { text: `t${rnd(9)}`, ...(rnd(2) ? { extra: rnd(3) } : {}) } }); break;
          default: ops.push({ op: 'reorder', ids: [pool[rnd(pool.length)]!, pool[rnd(pool.length)]!], to: (['top', 'bottom', 'replace'] as const)[rnd(3)]! });
        }
      }
      expect(sameBoard(roundTrip(b, ops), b), JSON.stringify(ops)).toBe(true);
    }
  });
});

describe('agentTxn and sameBoard', () => {
  it('agentTxn is an agent transaction with a single undo step', () => {
    const t = agentTxn([{ op: 'remove', id: 'a' }], 'Removed');
    expect(t).toEqual({ ops: [{ op: 'remove', id: 'a' }], label: 'Removed', undo: 'step', source: 'agent' });
  });
  it('sameBoard is true for equal boards and ignores the view', () => {
    expect(sameBoard(b3(), b3())).toBe(true);
    expect(sameBoard(b3(), { ...b3(), view: { x: 1, y: 1, w: 1, h: 1 } })).toBe(true);
  });
  it('sameBoard sees a changed item', () => expect(sameBoard(b3(), applyOps(b3(), [{ op: 'patch', id: 'a', set: { x: 11 } }]))).toBe(false));
  it('sameBoard sees a changed order', () => expect(sameBoard(b3(), applyOps(b3(), [{ op: 'reorder', ids: ['a'], to: 'top' }]))).toBe(false));
  it('sameBoard sees a missing item', () => expect(sameBoard(b3(), applyOps(b3(), [{ op: 'remove', id: 'c' }]))).toBe(false));
});
