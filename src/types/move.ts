/** The move: Jody's unit of expression. See Intelligence3/docs/EXPRESSION_LAYER_SPEC.md. */
import type { Op, SourceRef, ZoneName } from './board.js';

export type MoveKind =
  | 'none' | 'act' | 'note' | 'place' | 'refresh' | 'ask' | 'prepare' | 'propose'
  | 'gather' | 'page' | 'say' | 'notify'
  /** Adds a widget from the catalog. Uninstructed, it is added too, with a note on it, at most one a day. */
  | 'widget'
  /** Housekeeping. Never chosen by the Judge, only by the aging rule. */
  | 'retire';

export const JUDGE_MOVE_KINDS: readonly MoveKind[] = [
  'none', 'act', 'note', 'place', 'refresh', 'ask', 'prepare', 'propose', 'gather', 'page', 'say', 'notify', 'widget',
];

export type Anchor =
  | { item: string }
  | { zone: ZoneName }
  | { section: string }
  | { widget: string }
  | { surface: 'bubble' | 'chat' | 'notification' };

export type WordForm = 'word' | 'line' | 'prose' | 'list';
export interface Words { form: WordForm; text: string; items?: string[] }

export type Reversibility = 'own' | 'reversible' | 'outward';
export type Autonomy = 'auto' | 'ask' | 'suggest';
export type Rung = 0 | 1 | 2 | 3 | 4 | 5;

export type ResultKind = 'email' | 'schedule' | 'options' | 'plan' | 'delegate' | 'summary' | 'answer';
export type Stage = 'working' | 'needs' | 'review' | 'done';

export interface Payloads {
  none: undefined;
  act: { ops: Op[]; label: string };
  note: { link?: string; action?: { label: string; kind: string } };
  place: { color?: string; size?: 'main' | 'small'; links?: string[] };
  refresh: { data: Record<string, unknown> };
  ask: {
    question: string;
    /** The first option is the recommended one. */
    options: { label: string; then?: Move | null }[];
    default_index: 0;
    /** After this time the default happens. Null waits forever. */
    default_at: number | null;
  };
  prepare: {
    title: string;
    result: ResultKind;
    stage: Stage;
    /** The result card's own data. */
    data: Record<string, unknown>;
    /** What the send row will run. */
    send?: { tool: string; args: Record<string, unknown> };
  };
  propose: { change: Op[]; preview: 'ghost' | 'arrow' | 'strike'; expires_at: number };
  gather: { items: string[]; layout: 'row' | 'col' | 'section'; title?: string };
  page: { title: string; body_md: string; folder: 'jody' };
  say: { refs: string[] };
  notify: { title: string; open: string };
  retire: { items: string[] };
  widget: {
    /** A key from the catalog. */
    recipe: string;
    /** Checked against WidgetCard.params. */
    params?: Record<string, unknown>;
    /** Override of the default size. Rare. */
    size?: { w: number; h: number };
  };
}

export interface MoveBase {
  id: string;
  /** One live item per case. */
  case_id: string | null;
  /** Where it lands. Required for every kind but none. */
  anchor?: Anchor;
  words?: Words;
  /** About a person, or from a private source. Held for a private moment. */
  private?: boolean;
  /** The principal asked for this, by typing or by a gesture. Set by code. */
  instructed: boolean;
  /** 12 words at most. Shown on hover. */
  why: string;
  /** At least one for any claim about the world. */
  sources: SourceRef[];
  /** Set by code from the tool, never by the model. */
  reversibility: Reversibility;
  /** Resolved by code. */
  autonomy: Autonomy;
  rung: Rung;
  /** Held until this time when set. */
  deliver_at: number | null;
}

export type Move = { [K in MoveKind]: MoveBase & { kind: K; payload: Payloads[K] } }[MoveKind];
export type MoveOf<K extends MoveKind> = Extract<Move, { kind: K }>;

/** What the writer returns: a move before code has resolved the fields it owns. */
export interface MoveDraft {
  kind: MoveKind;
  anchor?: Anchor;
  words?: Words;
  payload?: unknown;
  why?: string;
  private?: boolean;
  /** The tool the move would run, when it acts outside the board. Decides reversibility. */
  tool?: string;
}

/** A correction or a block from a validator, written to the trace. */
export interface Correction {
  rule: string;
  from: MoveKind;
  to: MoveKind | 'blocked' | 'held';
  detail: string;
}

/** How the agent cursor should show the change. The host plays it. */
export interface Presence {
  cursor: { to: Anchor; say?: string }[];
  glide: string[];
  toast?: { title: string; undo: boolean; ms: number };
  /** Off-screen changes add to the dock count instead of moving anything. */
  off_screen: number;
  /** One line in Jody's bubble or the chat, with chips for the items it touched. */
  bubble?: { text: string; refs: string[] };
  notification?: { title: string; body: string; open: string };
  /** An item that is already there and should be brought into view. */
  reveal?: string;
}

export interface Compiled {
  move: Move;
  txn: import('./board.js').Txn;
  inverse: import('./board.js').Txn;
  presence: Presence;
  /** Ids of items this move created. */
  created: string[];
}

export interface JournalEntry {
  id: string;
  move_id: string;
  case_id: string | null;
  kind: MoveKind;
  at: number;
  label: string;
  why: string;
  rung: Rung;
  sources: { kind: SourceRef['kind']; id: string; label: string }[];
  inverse: import('./board.js').Txn;
  created: string[];
  undone_at: number | null;
  /** Follows the 30-day rule when any source points at Google data. */
  expires_at: number | null;
}
