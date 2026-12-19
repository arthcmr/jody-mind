/**
 * Applying and inverting ops on a snapshot. The reference semantics the kit's store follows:
 * `patch.set` merges fields, `patch.data` merges into `data` and a key set to `undefined` is removed.
 * Pure: a new snapshot is returned, the input is never changed.
 */
import type { BoardSnapshot, Item, Op, Txn } from '../types/board.js';

export function applyOps(board: BoardSnapshot, ops: readonly Op[]): BoardSnapshot {
  const items: Record<string, Item> = { ...board.items };
  let order = [...board.order];
  for (const op of ops) {
    if (op.op === 'add') {
      if (items[op.item.id]) continue;
      items[op.item.id] = op.item;
      if (op.index == null || op.index >= order.length) order.push(op.item.id);
      else order.splice(Math.max(0, op.index), 0, op.item.id);
    } else if (op.op === 'remove') {
      if (!items[op.id]) continue;
      delete items[op.id];
      order = order.filter((id) => id !== op.id);
    } else if (op.op === 'patch') {
      const cur = items[op.id];
      if (!cur) continue;
      const next: Item = { ...cur, ...op.set } as Item;
      for (const k of Object.keys(op.set) as (keyof typeof op.set)[]) if (op.set[k] === undefined) delete (next as unknown as Record<string, unknown>)[k as string];
      if (op.data) {
        const data: Record<string, unknown> = { ...cur.data };
        for (const [k, v] of Object.entries(op.data)) { if (v === undefined) delete data[k]; else data[k] = v; }
        next.data = data;
      }
      items[op.id] = next;
    } else if (op.op === 'reorder') {
      const ids = op.ids.filter((id) => items[id]);
      if (op.to === 'replace') order = [...ids, ...order.filter((id) => !ids.includes(id))];
      else {
        const rest = order.filter((id) => !ids.includes(id));
        order = op.to === 'bottom' ? [...ids, ...rest] : [...rest, ...ids];
      }
    }
  }
  return { ...board, items, order };
}

/** The ops that undo `ops` when applied to the board that results from them. */
export function invertOps(before: BoardSnapshot, ops: readonly Op[]): Op[] {
  const inverse: Op[] = [];
  let cur = before;
  for (const op of ops) {
    if (op.op === 'add') {
      if (!cur.items[op.item.id]) inverse.unshift({ op: 'remove', id: op.item.id });
    } else if (op.op === 'remove') {
      const it = cur.items[op.id];
      if (it) inverse.unshift({ op: 'add', item: it, index: cur.order.indexOf(op.id) });
    } else if (op.op === 'patch') {
      const it = cur.items[op.id];
      if (it) {
        const set: Record<string, unknown> = {};
        for (const k of Object.keys(op.set)) set[k] = (it as unknown as Record<string, unknown>)[k];
        const inv: Op = { op: 'patch', id: op.id, set: set as Partial<Omit<Item, 'id' | 'data'>> };
        if (op.data) { const data: Record<string, unknown> = {}; for (const k of Object.keys(op.data)) data[k] = it.data[k]; inv.data = data; }
        inverse.unshift(inv);
      }
    } else if (op.op === 'reorder') {
      inverse.unshift({ op: 'reorder', ids: [...cur.order], to: 'replace' });
    }
    cur = applyOps(cur, [op]);
  }
  return inverse;
}

export const agentTxn = (ops: Op[], label: string): Txn => ({ ops, label, undo: 'step', source: 'agent' });

/** Two snapshots hold the same items in the same order. For the `undoable` property. */
export function sameBoard(a: BoardSnapshot, b: BoardSnapshot): boolean {
  return JSON.stringify([a.order, a.order.map((id) => a.items[id])]) === JSON.stringify([b.order, b.order.map((id) => b.items[id])]);
}
