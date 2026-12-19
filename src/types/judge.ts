/** Judgment types. See Intelligence3/docs/COMMON_SENSE_SPEC.md. */
import type { Anchor, MoveKind, Rung } from './move.js';
import type { CalEvent } from './world.js';

export type Stakes = 'trivial' | 'routine' | 'matters' | 'serious' | 'critical';
export type NeedsThem = 'no' | 'fyi' | 'their_call' | 'only_they_can';
export type Sure = 'guess' | 'likely' | 'sure';
export type Action = 'do' | 'stage' | 'ask' | 'tell' | 'hold' | 'none';
export type CanWait = 'must_now' | 'before_next_break' | 'today' | 'this_week' | 'whenever';

/** What the small model returns. Words and choices, no decimals. */
export interface Verdict {
  situation: string;
  stakes: Stakes;
  needs_them: NeedsThem;
  /** ms, or null. */
  deadline: number | null;
  sure: Sure;
  action: Action;
  /** `recipe` is set only for kind 'widget': the catalog key from `widget_new:<key>`. */
  intent: { kind: MoveKind; anchor: Anchor | 'new'; recipe?: string };
  reason: string;
}

/** What code adds. Every field here is computed, never guessed. */
export interface Ruling {
  verdict: Verdict;
  can_wait: CanWait;
  /** Step 1: the cell in the stakes by needs table. */
  table_rung: Rung;
  rung: Rung;
  deliver_at: number | null;
  /** Each step that changed the rung, in order, for "why am I seeing this". */
  trail: string[];
  wake_up?: string;
}

export interface StyleProfile { preferred_length: number; list_tolerance: number; explanation_appetite: number }

export type DayKind = 'workday' | 'weekend' | 'holiday' | 'out_of_office' | 'travel';
export type DayPart = 'before_work' | 'morning' | 'midday' | 'afternoon' | 'evening' | 'night';

export interface EventRef { id: string; title: string; start: number; end: number; external: boolean }

/** The present moment, built by code before any model runs. */
export interface Situation {
  now: {
    at: number; tz: string; local: string; weekday: string;
    day_kind: DayKind; working_hours: [string, string]; part: DayPart; working: boolean;
  };
  calendar: {
    in_meeting: EventRef | null; next: EventRef | null; minutes_to_next: number | null;
    just_ended: EventRef | null; back_to_back: boolean; focus_block: boolean; sterile: boolean;
    week_kind: 'normal' | 'board_week' | 'offsite' | 'launch';
  };
  attention: {
    tab_in_front: boolean; minutes_since_last_seen: number; typing_to_jody: boolean;
    meeting_tab_in_front: boolean; breakpoint: boolean; looking_at: string[];
  };
  board: {
    jody_items_in_view: number; needs_you: number; open_questions: number;
    last_outputs: { kind: string; at: number; skeleton: string }[];
    /** Widgets on the board, in view first. Empty when the board has none. */
    widgets?: import('./catalog.js').WidgetReading[];
  };
  budgets: { nudges_today: number; minutes_since_nudge: number | null; questions_today: number; reactions_today: number };
  principal: { name: string; role: string; style: StyleProfile };
  access: { connected: string[]; missing: string[] };
  /** The next moment the principal can be reached without interrupting. */
  next_reachable: { at: number; kind: 'now' | 'breakpoint' | 'brief' };
  /** When the next morning brief goes out, ms. Rung 2 rides with it. */
  next_brief_at: number;
}

export interface WakeUpRule {
  id: string;
  label: string;
  match: { keywords?: string[]; from_roles?: string[]; min_stakes?: Stakes };
  confirmed: boolean;
}

export interface Budgets {
  nudges_per_day: number;
  nudges_per_day_depleted: number;
  nudge_gap_min: number;
  needs_you_max: number;
  jody_items_in_view_max: number;
  open_questions_max: number;
  unrequested_questions_per_day: number;
  board_reactions_per_day: number;
  moves_per_run: number;
}

export interface Attention {
  tab_in_front: boolean;
  last_seen_at: number;
  typing_to_jody: boolean;
  meeting_tab_in_front: boolean;
  /** When the tab came to the front, ms. */
  front_since?: number;
}

export interface SituationInput {
  now: number;
  tz: string;
  events: CalEvent[];
  attention: Attention;
  board: import('./board.js').BoardSnapshot;
  principal: { name: string; role: string; email: string; style?: StyleProfile; working_hours?: [string, string]; brief_at?: string };
  counters: { nudges_today: number; last_nudge_at: number | null; questions_today: number; reactions_today: number };
  last_outputs: { kind: string; at: number; skeleton: string }[];
  access: { connected: string[]; missing: string[] };
  holidays?: string[];
  /** The widget library, for names and needs. Optional. */
  catalog?: import('./catalog.js').WidgetCard[];
}
