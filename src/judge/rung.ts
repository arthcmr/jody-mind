/**
 * From a verdict to a rung, in three readable steps. COMMON_SENSE_SPEC section 4.
 * The model supplies words (stakes, who it needs, how sure). Code supplies everything else.
 */
import type { Budgets, CanWait, NeedsThem, Ruling, Situation, Stakes, Verdict, WakeUpRule } from '../types/judge.js';
import type { Rung } from '../types/move.js';
import { DAY, HOUR } from '../util/time.js';

/** Step 1. How much it deserves. Ships as data so the Studio can publish a change. */
export type RungTable = Record<Stakes, Record<NeedsThem, Rung>>;
export const DEFAULT_TABLE: RungTable = {
  trivial:  { no: 0, fyi: 0, their_call: 0, only_they_can: 1 },
  routine:  { no: 0, fyi: 1, their_call: 2, only_they_can: 3 },
  matters:  { no: 0, fyi: 2, their_call: 3, only_they_can: 3 },
  serious:  { no: 1, fyi: 2, their_call: 3, only_they_can: 4 },
  critical: { no: 2, fyi: 3, their_call: 4, only_they_can: 4 },
};

export const DEFAULT_BUDGETS: Budgets = {
  nudges_per_day: 5, nudges_per_day_depleted: 2, nudge_gap_min: 20, needs_you_max: 3,
  jody_items_in_view_max: 12, open_questions_max: 3, unrequested_questions_per_day: 5,
  board_reactions_per_day: 3, moves_per_run: 3,
};

/** When the principal is reachable right now, a push is only worth it inside this window. */
const NOW_GRACE = HOUR;

/** Can it wait? A subtraction, not a guess. */
export function canItWait(deadline: number | null, s: Situation): CanWait {
  if (deadline == null) return 'whenever';
  const now = s.now.at;
  const reach = s.next_reachable;
  if (reach.kind === 'now' ? deadline <= now + NOW_GRACE : deadline <= reach.at) return 'must_now';
  if (deadline <= now + 4 * HOUR) return 'before_next_break';
  if (deadline <= now + DAY) return 'today';
  if (deadline <= now + 7 * DAY) return 'this_week';
  return 'whenever';
}

const ORDER: Stakes[] = ['trivial', 'routine', 'matters', 'serious', 'critical'];

export function matchWakeUp(rules: WakeUpRule[], v: Verdict, ctx: { text: string; from_role?: string }): WakeUpRule | undefined {
  const text = ctx.text.toLowerCase();
  return rules.find((r) => {
    if (!r.confirmed) return false;
    const m = r.match;
    if (m.min_stakes && ORDER.indexOf(v.stakes) < ORDER.indexOf(m.min_stakes)) return false;
    if (m.from_roles && !(ctx.from_role && m.from_roles.includes(ctx.from_role))) return false;
    if (m.keywords && !m.keywords.some((k) => text.includes(k.toLowerCase()))) return false;
    return !!(m.keywords || m.from_roles || m.min_stakes);
  });
}

export interface RuleInput {
  verdict: Verdict;
  situation: Situation;
  table?: RungTable;
  budgets?: Budgets;
  wake_ups?: WakeUpRule[];
  /** Text and sender role of the signal, for wake-up rules only. */
  signal?: { text: string; from_role?: string };
  /** Per-person learning: a shift for this kind of case, at most one rung either way. */
  shift?: -1 | 0 | 1;
}

const clamp = (n: number): Rung => Math.max(0, Math.min(5, n)) as Rung;

export function rule(input: RuleInput): Ruling {
  const { verdict: v, situation: s } = input;
  const table = input.table ?? DEFAULT_TABLE;
  const budgets = input.budgets ?? DEFAULT_BUDGETS;
  const trail: string[] = [];
  const can_wait = canItWait(v.deadline, s);

  if (v.action === 'none') {
    return { verdict: v, can_wait, table_rung: 0, rung: 0, deliver_at: null, trail: ['The judge said nobody needs this.'] };
  }

  // Step 1: the table.
  const table_rung = table[v.stakes][v.needs_them];
  let rung: number = table_rung;
  trail.push(`${v.stakes}, ${v.needs_them.replace(/_/g, ' ')}: rung ${rung}.`);
  if (input.shift) {
    // Learning can make a kind quieter, or bring it to the board sooner. It never earns an interruption.
    const shifted = input.shift > 0 ? Math.min(rung + 1, Math.max(rung, 3)) : rung - 1;
    if (shifted !== rung) { rung = clamp(shifted); trail.push(`Learned for this kind: ${input.shift > 0 ? 'sooner' : 'quieter'}, rung ${rung}.`); }
  }

  // Step 2: when.
  let deliver_at: number | null = null;
  const reach = s.next_reachable;
  let wake_up: string | undefined;
  if (rung >= 4 && can_wait !== 'must_now') {
    rung = 3; trail.push('It can wait for the next breakpoint: rung 3.');
  }
  if (rung === 3 && (can_wait === 'this_week' || can_wait === 'whenever') && v.needs_them !== 'only_they_can') {
    rung = 2; trail.push('No deadline before the next brief: rung 2.');
  }
  if (rung === 3 && reach.kind === 'brief') {
    rung = 2; deliver_at = reach.at; trail.push('Outside working hours and it can wait: first line of the next brief.');
  } else if (rung === 3 && reach.kind === 'breakpoint') {
    deliver_at = reach.at; trail.push('Held until the current meeting or focus block ends.');
  }
  if (rung >= 4 && s.calendar.sterile) {
    rung = 3; deliver_at = reach.at; trail.push('A meeting that is never interrupted: held until it ends.');
  }
  if (rung === 2 && deliver_at == null) deliver_at = s.next_brief_at;

  // Rung 5 only through a rule the principal agreed to, and only if it cannot wait.
  const wake = input.wake_ups?.length && input.signal ? matchWakeUp(input.wake_ups, v, input.signal) : undefined;
  if (wake && can_wait === 'must_now') {
    rung = 5; deliver_at = null; wake_up = wake.id; trail.push(`Wake-up rule "${wake.label}" matched and it cannot wait: rung 5.`);
  } else if (wake) trail.push(`Wake-up rule "${wake.label}" matched but it can wait, so it waits.`);

  // Step 3: modifiers.
  if (v.sure === 'guess' && rung > 0 && rung < 5) { rung -= 1; trail.push('Only a guess: one rung lower, stated as an assumption.'); }
  if (rung === 4) {
    const cap = s.now.day_kind === 'workday' ? budgets.nudges_per_day : budgets.nudges_per_day_depleted;
    const gap = s.budgets.minutes_since_nudge;
    if (s.budgets.nudges_today >= cap) { rung = 3; trail.push(`Nudge budget used (${cap} today): rung 3.`); }
    else if (gap != null && gap < budgets.nudge_gap_min) { rung = 3; trail.push(`A nudge went out ${gap} minutes ago: rung 3.`); }
  }
  if (rung === 3 && s.board.needs_you >= budgets.needs_you_max) {
    rung = 2; deliver_at = s.next_brief_at; trail.push(`${budgets.needs_you_max} things already wait on them: rides with the brief.`);
  }
  if (rung === 2 && deliver_at == null) deliver_at = s.next_brief_at;
  if (rung <= 1) deliver_at = null;

  return { verdict: v, can_wait, table_rung, rung: clamp(rung), deliver_at, trail, ...(wake_up ? { wake_up } : {}) };
}
