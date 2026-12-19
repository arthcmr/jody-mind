import { describe, expect, it } from 'vitest';
import { createDerivedStore, createMind, applyOps, type BoardSnapshot, type Ports, type Signal, type Txn } from '../src/index.js';

const T0 = Date.UTC(2026, 11, 15, 18, 0); // Tue Dec 15 2026, 10:00 in Los Angeles
function host(now = T0) {
  let t = now;
  let board: BoardSnapshot = { items: {}, order: [], view: { x: 0, y: 0, w: 2000, h: 1200 }, zones: { to_sort: { x: 40, y: 40, w: 400, h: 700 }, now: { x: 900, y: 100, w: 400, h: 300 } } };
  const txns: Txn[] = [];
  const clock = { now: () => t };
  const ports: Ports = {
    clock, store: createDerivedStore(clock),
    board: { snapshot: () => board, apply: (txn) => { txns.push(txn); board = applyOps(board, txn.ops); } },
    calendar: { events: async () => [] }, mail: { threadState: async () => null },
    people: { all: () => [{ id: 'p1', name: 'Rachel Kim', email: 'rachel@redwood.com', role: 'customer' }], byEmail: () => undefined },
    attention: { read: () => ({ tab_in_front: true, last_seen_at: t, typing_to_jody: false, meeting_tab_in_front: false }) },
  };
  return { ports, txns, get board() { return board; }, set board(b) { board = b; }, advance: (ms: number) => { t += ms; } };
}
const cfg = { principal: { name: 'Alex Rivera', role: 'COO', email: 'alex@lumengrid.com' }, tz: 'America/Los_Angeles' };

describe('mind, end to end without a model', () => {
  it('drops a newsletter and never touches the board', async () => {
    const h = host();
    const mind = createMind(h.ports, cfg);
    const s: Signal = { kind: 'mail', id: 's1', at: T0, message: { id: 'm1', thread_id: 't1', at: T0, from: { email: 'news@substack.com' }, to: ['alex@lumengrid.com'], cc: [], subject: 'Weekly digest', labels: ['UNREAD'], list_unsubscribe: true } };
    const d = await mind.ingest(s);
    expect(d.outcome).toBe('noise');
    expect(h.txns).toHaveLength(0);
  });

  it('puts a customer request on the board with a source, and takes it back', async () => {
    const h = host();
    const mind = createMind(h.ports, cfg);
    const s: Signal = { kind: 'mail', id: 's2', at: T0, message: { id: 'm2', thread_id: 't2', at: T0, from: { name: 'Rachel Kim', email: 'rachel@redwood.com' }, to: ['alex@lumengrid.com'], cc: [], subject: 'Renewal terms', snippet: 'Can you confirm the renewal terms by 3pm?', labels: ['UNREAD'] } };
    const d = await mind.ingest(s);
    expect(d.outcome).toBe('delivered');
    const made = Object.values(h.board.items);
    expect(made.length).toBeGreaterThan(0);
    expect(made[0]!.by).toBe('jody');
    expect(d.moves[0]!.sources[0]!.kind).toBe('mail');
    expect(mind.undo(d.moves[0]!.id)).toBe(true);
    expect(Object.keys(h.board.items)).toHaveLength(0);
  });

  it('reacts once to a note that names a day and a time', async () => {
    const h = host();
    const mind = createMind(h.ports, { ...cfg, settle_ms: 1000 });
    h.board = applyOps(h.board, [{ op: 'add', item: { id: 'n1', type: 'sticky', x: 500, y: 200, w: 160, h: 112, by: 'you', data: { text: 'Review pricing Thursday 3pm' } } }]);
    await mind.ingest({ kind: 'board', id: 'b1', at: T0, signal: { kind: 'created', at: T0, item: 'n1', jodys: false } });
    expect(await mind.tick()).toHaveLength(0);
    h.advance(2000);
    const out = await mind.tick();
    expect(out).toHaveLength(1);
    expect(out[0]!.outcome).toBe('delivered');
    const note = Object.values(h.board.items).find((i) => i.by === 'jody')!;
    expect(note.parent?.id).toBe('n1');
    expect((note.data as { text: string }).text).toBe('Thursday 3:00 pm is free.');
  });
});
