/**
 * Board types. A structural mirror of the subset of `jody-kit/src/board/core/types.ts` the mind
 * needs, so a kit `Item`, `Op` and `Txn` are assignable here without importing the kit.
 * Keep this file in step with the kit; `docs/INTEGRATION.md` lists the mapping.
 *
 * Brought in step with the kit on 2026-12-19 (MD-23): `rot` is gone, `glue`, `dock`, `tab` and
 * `sized` are here, and `ParentRef.slot` may be a number. The mind does not read the four new
 * fields; they are mirrored so a kit item passes in whole and `applyOps` and `invertOps` carry
 * them through untouched. The host (jody-app) has a type test that fails when the two drift.
 */
import type { WidgetDigest } from './catalog.js';

export interface Rect { x: number; y: number; w: number; h: number }

/** Parent and children relation. A numeric `slot` is a template frame or Kanban cell. */
export interface ParentRef { id: string; slot?: string | number; order?: number; free?: boolean }

/** Peer relation: cards linked side by side as one group. Mirrored, not read by the mind. */
export interface GlueRef { g: string; ax: 'row' | 'col'; cross?: boolean }

/** A card docked to a sidebar, in screen space. Mirrored, not read by the mind. */
export interface DockRef { side: 'left' | 'right'; col: number; row: number; w: number; h?: number; prevView?: string }

/** A card shown as a tab of another. Mirrored, not read by the mind. */
export interface TabRef { host: string; index: number; active?: boolean }

/** What a source is, in plain words, so a person can check where a claim came from. */
export interface SourceRef {
  kind: 'calendar' | 'mail' | 'sent_mail' | 'drive' | 'slack' | 'connector' | 'board' | 'ledger' | 'org_map' | 'said_by_you';
  /** Event id, thread id, file id, item id. */
  id: string;
  /** Plain words: "Dana, Mon 9:14". */
  label: string;
  /** 20 words at most, only from content the scope allows. */
  quote?: string;
  at?: number;
}

/** K1 of the expression spec: what Jody attaches to an item it made or proposed. */
export interface JodyMeta {
  move: string;
  case?: string;
  state?: 'writing' | 'proposed';
  why?: string;
  sources?: SourceRef[];
  /** For a proposal: the ops Accept will apply. */
  change?: Op[];
  /** For a proposal: how it is drawn. */
  preview?: 'ghost' | 'arrow' | 'strike';
  private?: boolean;
  expires_at?: number;
}

export interface Item<D = Record<string, unknown>> {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  parent?: ParentRef;
  glue?: GlueRef;
  dock?: DockRef;
  tab?: TabRef;
  fold?: boolean;
  /** Dimensions the person set by hand. */
  sized?: { w?: boolean; h?: boolean };
  locked?: boolean;
  hidden?: boolean;
  /** Who made it: 'you', 'jody', or a name. */
  by?: string;
  /** Creation time, ms. */
  born?: number;
  /** Not in the kit yet (K1). Until it is, hosts can keep it under `data.jody`: see `metaIn`. */
  jody?: JodyMeta;
  data: D;
}

export type Op =
  | { op: 'patch'; id: string; set: Partial<Omit<Item, 'id' | 'data'>>; data?: Record<string, unknown> }
  | { op: 'add'; item: Item; index?: number }
  | { op: 'remove'; id: string }
  | { op: 'reorder'; ids: string[]; to?: 'top' | 'bottom' | 'replace' };

export interface Txn {
  ops: Op[];
  label: string;
  undo: 'step' | 'merge' | 'none';
  source: 'user' | 'agent' | 'remote';
}

export type ZoneName = 'to_sort' | 'now' | 'later' | 'delegate' | 'eliminate';

/** Everything the mind reads from a board. Plain data, so it can cross a worker boundary. */
export interface BoardSnapshot {
  items: Record<string, Item>;
  /** Z-order, bottom first. */
  order: string[];
  /** World rectangle currently on screen. Absent when the board is not in front. */
  view?: Rect;
  /** Where the planning zones are, in world units. The host owns this geometry. */
  zones?: Partial<Record<ZoneName, Rect>>;
  /** Item id of each widget by recipe key, for `{ widget }` anchors. */
  widgets?: Record<string, string>;
  /** What each widget shows now, by widget item id. Absent for hosts that cannot supply it. */
  digests?: Record<string, WidgetDigest>;
}

export const isJodys = (item: Item | undefined): boolean => item?.by === 'jody';

/** The words a person would read on an item, whatever its type. */
export function textOf(item: Item): string {
  const d = item.data as Record<string, unknown>;
  const parts = [d.text, d.title, d.headline, (d.question as { text?: string } | undefined)?.text];
  return parts.filter((p): p is string => typeof p === 'string' && p.length > 0).join(' ');
}
