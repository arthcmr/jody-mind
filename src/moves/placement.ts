/** Placement: where a move lands. Code decides, not the model. EXPRESSION_LAYER_SPEC section 4. */
import type { BoardSnapshot, Item, Rect, ZoneName } from '../types/board.js';

/** Items that hold others. Landing inside one is fine, so they never count as an obstacle. */
const CONTAINERS = new Set(['matrix', 'section', 'area', 'frame', 'archive', 'calendar']);
const GAP = 12;
export const SIZE = {
  sticky: { w: 160, h: 112 }, small: { w: 124, h: 88 }, note: { w: 150, h: 46 }, question: { w: 196, h: 86 },
  task: { w: 340, h: 250 }, result: { w: 308, h: 178 }, doc: { w: 200, h: 120 }, proposal: { w: 160, h: 60 },
} as const;

const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

const obstacles = (board: BoardSnapshot, ignore: string[] = []): Rect[] =>
  Object.values(board.items).filter((i) => !i.hidden && !i.parent && !CONTAINERS.has(i.type) && !ignore.includes(i.id));

const free = (r: Rect, obs: Rect[]) => !obs.some((o) => hit({ x: r.x - GAP / 2, y: r.y - GAP / 2, w: r.w + GAP, h: r.h + GAP }, o));

/** The first free slot inside a rectangle, scanning rows from the top left. */
export function freeSpot(board: BoardSnapshot, within: Rect, w: number, h: number): { x: number; y: number } {
  const obs = obstacles(board);
  for (let y = within.y + GAP; y + h <= within.y + within.h; y += 20)
    for (let x = within.x + GAP; x + w <= within.x + within.w; x += 20)
      if (free({ x, y, w, h }, obs)) return { x, y };
  // Full: stack at the top left with a small offset rather than refuse.
  const n = Object.values(board.items).filter((i) => hit(i, within)).length;
  return { x: within.x + GAP + (n % 5) * 8, y: within.y + GAP + (n % 5) * 8 };
}

/** A free spot next to an item: right, below, left, above, in that order. Never covers anything. */
export function beside(board: BoardSnapshot, anchor: Item, w: number, h: number): { x: number; y: number; side: 'right' | 'below' | 'left' | 'above' } {
  const obs = obstacles(board, [anchor.id]);
  const tries = [
    { side: 'right' as const, x: anchor.x + anchor.w + GAP, y: anchor.y },
    { side: 'below' as const, x: anchor.x, y: anchor.y + anchor.h + GAP },
    { side: 'left' as const, x: anchor.x - w - GAP, y: anchor.y },
    { side: 'above' as const, x: anchor.x, y: anchor.y - h - GAP },
  ];
  for (const t of tries) if (free({ x: t.x, y: t.y, w, h }, obs)) return t;
  // Everything near is taken: walk right until something is free.
  for (let dx = anchor.w + GAP; dx < 2400; dx += 40) {
    const t = { x: anchor.x + dx, y: anchor.y };
    if (free({ ...t, w, h }, obs)) return { ...t, side: 'right' };
  }
  return tries[0]!;
}

export function zoneRect(board: BoardSnapshot, zone: ZoneName): Rect {
  return board.zones?.[zone] ?? board.zones?.to_sort ?? { x: 40, y: 40, w: 420, h: 640 };
}

/** The section a person made that contains this point, if any. Jody does not land inside one uninvited. */
export function userSectionAt(board: BoardSnapshot, p: { x: number; y: number }): Item | undefined {
  return Object.values(board.items).find((i) => (i.type === 'section' || i.type === 'area') && i.by !== 'jody' && hit(i, { x: p.x, y: p.y, w: 1, h: 1 }));
}

export const inView = (board: BoardSnapshot, r: Rect): boolean => !!board.view && hit(r, board.view);
