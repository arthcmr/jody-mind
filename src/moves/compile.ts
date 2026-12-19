/**
 * compile(move, board) -> { txn, inverse, presence }.
 * A pure function: no DOM, no network, no clock but the one passed in. Every move becomes one
 * agent transaction on the kit's own primitives, with the ops that undo it.
 * EXPRESSION_LAYER_SPEC sections 2 to 4.
 */
import { isJodys, type BoardSnapshot, type Item, type JodyMeta, type Op } from '../types/board.js';
import type { Anchor, Compiled, Move, MoveOf, Presence } from '../types/move.js';
import { newId } from '../util/text.js';
import { agentTxn, applyOps, invertOps } from './ops.js';
import { SIZE, beside, freeSpot, inView, widgetSpot, zoneRect } from './placement.js';
import { DAY } from '../util/time.js';

export interface CompileOptions {
  now: number;
  /** Where Jody's meta lives. 'item' is the target (K1). 'data' works with the kit as it is today. */
  metaIn?: 'item' | 'data';
  /** Undo toast time for automatic moves. */
  toast_ms?: number;
  /** The catalog card for a recipe key, for a new widget's default size and name. */
  card?: (key: string) => { name: string; size: { w: number; h: number } } | undefined;
}

const LABEL: Record<Move['kind'], string> = {
  none: '', act: 'Jody acted', note: 'Jody left a note', place: 'Jody added a note', refresh: 'Jody updated a card',
  ask: 'Jody asked', prepare: 'Jody prepared work', propose: 'Jody proposed a change', gather: 'Jody gathered things',
  page: 'Jody wrote a page', say: 'Jody said', notify: 'Jody notified', retire: 'Jody tidied its notes',
  widget: 'Jody added a widget',
};

export function anchorItem(anchor: Anchor | undefined, board: BoardSnapshot): Item | undefined {
  if (!anchor) return undefined;
  if ('item' in anchor) return board.items[anchor.item];
  if ('widget' in anchor) { const id = board.widgets?.[anchor.widget]; return id ? board.items[id] : undefined; }
  if ('section' in anchor) return board.items[anchor.section];
  return undefined;
}

export function compile(move: Move, board: BoardSnapshot, opts: CompileOptions): Compiled {
  const metaIn = opts.metaIn ?? 'item';
  const meta = (extra: Partial<JodyMeta> = {}): JodyMeta => ({
    move: move.id, ...(move.case_id ? { case: move.case_id } : {}), why: move.why, sources: move.sources,
    ...(move.private ? { private: true } : {}), ...extra,
  });
  const mk = (type: string, geom: { x: number; y: number; w: number; h: number }, data: Record<string, unknown>, extra: Partial<Item> = {}, m: Partial<JodyMeta> = {}): Item => {
    const j = meta(m);
    return { id: newId('it'), type, ...geom, by: 'jody', born: opts.now, ...extra, ...(metaIn === 'item' ? { jody: j } : {}), data: metaIn === 'data' ? { ...data, jody: j } : data };
  };

  const ops: Op[] = [];
  const created: string[] = [];
  const add = (item: Item) => { ops.push({ op: 'add', item }); created.push(item.id); return item; };
  const target = anchorItem(move.anchor, board);
  const text = move.words?.text ?? '';
  let presence: Presence = { cursor: [], glide: [], off_screen: 0 };

  /** A spot for something new: beside its anchor item, or the first free slot of a zone. */
  const spot = (w: number, h: number): { x: number; y: number } => {
    const a = move.anchor;
    if (target && a && 'section' in a) return freeSpot(board, target, w, h);
    if (target) { const at = beside(board, target, w, h); return { x: at.x, y: at.y }; }
    return freeSpot(board, zoneRect(board, a && 'zone' in a ? a.zone : 'to_sort'), w, h);
  };
  const sticky = (t: string, extra: Record<string, unknown> = {}) => {
    const size = (extra.size === 'small' ? SIZE.small : SIZE.sticky);
    return add(mk('sticky', { ...spot(size.w, size.h), ...size }, { text: t, ...extra }));
  };

  switch (move.kind) {
    case 'none': break;
    case 'say': presence.bubble = { text, refs: move.payload.refs.filter((id) => board.items[id]) }; break;
    case 'notify': presence.notification = { title: move.payload.title, body: text, open: move.payload.open }; break;
    case 'act': ops.push(...move.payload.ops); break;
    case 'note': {
      if (target) {
        // A note rides on the item it is about: a child sticker, so it moves with it and covers nothing else.
        add(mk('sticker', { x: target.x + target.w - 28, y: target.y - 20, ...SIZE.note }, { kind: 'note', text, noteMode: 'always', ...move.payload }, { parent: { id: target.id } }));
      } else sticky(text, move.payload.link ? { link: move.payload.link } : {});
      break;
    }
    case 'place': sticky(text, { ...(move.payload.color ? { color: move.payload.color } : {}), ...(move.payload.size ? { size: move.payload.size } : {}), ...(move.payload.links ? { links: move.payload.links } : {}) }); break;
    case 'refresh': {
      if (target) ops.push({ op: 'patch', id: target.id, set: {}, data: { ai: move.payload.data, updated: opts.now } });
      break;
    }
    case 'ask': {
      const p = move.payload;
      const question = { text: p.question, options: p.options.map((o) => o.label), answered: null, default_index: p.default_index, default_at: p.default_at };
      // A question sits on the item it is about. With nothing to sit on, it brings its own note.
      const host = target ?? sticky(text || p.question);
      add(mk('sticker', { x: host.x + host.w - 40, y: host.y + host.h - 24, ...SIZE.question }, { kind: 'question', question, pulse: true, noteMode: 'always' }, { parent: { id: host.id } }));
      break;
    }
    case 'prepare': {
      const p = move.payload;
      const at = spot(SIZE.task.w, SIZE.task.h);
      const section = add(mk('section', { ...at, ...SIZE.task }, {
        variant: 'task', title: p.title, stage: p.stage, aut: move.autonomy,
        // The card they handed over stays where it is. The task points at it.
        ...(target && !isJodys(target) ? { sticky: target.id } : {}),
      }));
      add(mk('result', { x: at.x + 16, y: at.y + 52, ...SIZE.result }, {
        kind: p.result, state: p.stage === 'working' ? 'loading' : p.stage === 'done' ? 'done' : 'ready',
        ...p.data, ...(p.send ? { send: p.send } : {}), ...(text ? { pointer: text } : {}),
      }, { parent: { id: section.id } }));
      break;
    }
    case 'propose': {
      const p = move.payload;
      const first = p.change[0];
      let geom: { x: number; y: number; w: number; h: number } = { ...spot(SIZE.proposal.w, SIZE.proposal.h), ...SIZE.proposal };
      let about: string | undefined;
      if (first?.op === 'add') geom = { x: first.item.x, y: first.item.y, w: first.item.w, h: first.item.h };
      else if (first?.op === 'patch' || first?.op === 'remove') {
        const it = board.items[first.id];
        about = first.id;
        if (it) {
          const set = first.op === 'patch' ? first.set : {};
          // A ghost at the destination, or over the item for a removal or a change in place.
          geom = { x: set.x ?? it.x, y: set.y ?? it.y, w: set.w ?? it.w, h: set.h ?? it.h };
        }
      }
      add(mk('proposal', geom, { text, about, preview: p.preview }, {}, { state: 'proposed', change: p.change, preview: p.preview, expires_at: p.expires_at }));
      break;
    }
    case 'gather': {
      const p = move.payload;
      const ids = p.items.filter((id) => board.items[id]);
      if (target) {
        let scratch = board;
        for (const id of ids) {
          const it = board.items[id]!;
          // Their things stay put: a link shows they belong together. Only Jody's own items move.
          if (isJodys(it) && !it.parent) {
            const at = beside(scratch, target, it.w, it.h);
            const op: Op = { op: 'patch', id, set: { x: at.x, y: at.y } };
            ops.push(op); scratch = applyOps(scratch, [op]);
          }
          add(mk('edge', { x: 0, y: 0, w: 0, h: 0 }, { from: target.id, to: id }));
        }
      }
      break;
    }
    case 'page': {
      const p = move.payload;
      add(mk('doc', { ...spot(SIZE.doc.w, SIZE.doc.h), ...SIZE.doc }, { title: p.title, body_md: p.body_md, folder: p.folder, ...(text ? { pointer: text } : {}) }));
      break;
    }
    case 'widget': {
      const p = move.payload;
      const card = opts.card?.(p.recipe);
      const size = p.size ?? card?.size ?? SIZE.widget;
      const a = move.anchor;
      const at = widgetSpot(board, size, a && 'section' in a ? { ...(target ? { section: target } : {}) } : target ? { item: target } : a && 'zone' in a ? { zone: a.zone } : {});
      const item = mk('widget', { ...at, w: size.w, h: size.h }, { recipe: p.recipe, ...(p.params ? { params: p.params } : {}) });
      if (move.autonomy === 'auto') add(item);
      // Not asked for: a ghost where the widget would go. Accept applies the stored add.
      else add(mk('proposal', { ...at, w: size.w, h: size.h }, { text, preview: 'ghost', widget: p.recipe, ...(card ? { title: card.name } : {}) }, {},
        { state: 'proposed', change: [{ op: 'add', item }], preview: 'ghost', expires_at: opts.now + 7 * DAY }));
      break;
    }
    case 'retire': {
      for (const id of move.payload.items) {
        const it = board.items[id];
        if (!it || !isJodys(it)) continue;
        // Two steps: fade first, go on the next pass. Nothing of Jody's vanishes without warning.
        if ((it.data as { faded?: boolean }).faded) ops.push({ op: 'remove', id });
        else ops.push({ op: 'patch', id, set: {}, data: { faded: true } });
      }
      break;
    }
  }

  // Presence: the cursor is seen only where the person is looking. Out of view, the dock count goes up.
  const after = applyOps(board, ops);
  const touched = [...new Set(ops.flatMap((o) => (o.op === 'add' ? [o.item.id] : o.op === 'reorder' ? [] : [o.id])))];
  for (const id of touched) {
    const it = after.items[id] ?? board.items[id];
    if (!it || it.type === 'edge') continue;
    const seen = inView(board, it.parent ? (after.items[it.parent.id] ?? it) : it);
    if (!seen) { presence.off_screen++; continue; }
    presence.cursor.push({ to: { item: id } });
    const before = board.items[id];
    if (before && (before.x !== it.x || before.y !== it.y)) presence.glide.push(id);
  }
  // An act anchored to an item it does not change points at it: "it is already here".
  if (move.kind === 'act' && target && !touched.includes(target.id)) {
    presence.reveal = target.id;
    if (inView(board, target)) presence.cursor.push({ to: { item: target.id } });
  }
  if (move.autonomy === 'auto' && ops.length && (move.kind === 'act' || move.kind === 'widget' || move.reversibility !== 'own'))
    presence.toast = { title: move.kind === 'act' ? (text || (move as MoveOf<'act'>).payload.label) : move.kind === 'widget' ? (text || LABEL.widget) : LABEL[move.kind], undo: true, ms: opts.toast_ms ?? 8000 };

  const label = move.kind === 'act' ? move.payload.label : move.kind === 'widget' && move.autonomy !== 'auto' ? 'Jody proposed a widget' : LABEL[move.kind];
  const txn = agentTxn(ops, label);
  return { move, txn, inverse: agentTxn(invertOps(board, ops), `Undo: ${label}`), presence, created };
}

/** Accept or decline a proposal. Accept applies the stored change and removes the ghost. */
export function resolveProposal(board: BoardSnapshot, ghostId: string, accept: boolean, metaIn: 'item' | 'data' = 'item'): Op[] {
  const ghost = board.items[ghostId];
  if (!ghost) return [];
  const meta = (metaIn === 'item' ? ghost.jody : (ghost.data as { jody?: JodyMeta }).jody) ?? ghost.jody ?? (ghost.data as { jody?: JodyMeta }).jody;
  const change = accept ? (meta?.change ?? []) : [];
  return [...change, { op: 'remove', id: ghostId }];
}

export const metaOf = (item: Item): JodyMeta | undefined => item.jody ?? (item.data as { jody?: JodyMeta }).jody;
