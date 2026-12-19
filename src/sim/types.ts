/** The shape of a simulated day and of the scenario suite, so the dashboard and the tests agree. */
import type { Decision, DecisionOutcome, Mind } from '../mind.js';
import type { SimHost } from './host.js';

export interface DayStep {
  /** Stable id: "s01". */
  id: string;
  /** Local wall clock, "08:42". The runner sets the clock to this before running the step. */
  time: string;
  /** What happens, in one plain line: "Rachel at Redwood asks to confirm renewal terms". */
  label: string;
  /** Which channel it came through, for the icon. */
  channel: 'mail' | 'calendar' | 'chat' | 'board' | 'you' | 'clock' | 'detector';
  /** What a good chief of staff would do, in one line. Shown beside what Jody did. */
  good: string;
  /** What the step must produce. Checked by the test and shown as a tick in the dashboard. */
  expect: { outcome: DecisionOutcome | DecisionOutcome[]; rung?: number; kind?: string; none_on_board?: boolean };
  /** Set when the step cannot behave as specified yet. The expectation is then shown but not checked. */
  gap?: string;
  run(ctx: { host: SimHost; mind: Mind; at: number }): Promise<Decision[]>;
}

export interface SimDay {
  title: string;
  /** One paragraph on the company and the person, shown at the top. All of it invented. */
  about: string;
  tz: string;
  /** Midnight of the simulated day, ms. */
  day_start: number;
  host: SimHost;
  mind: Mind;
  steps: DayStep[];
  /** True when a scripted model answers instead of a real one. */
  scripted: boolean;
}

export interface ScenarioResult {
  id: string;
  group: string;
  title: string;
  /** Held out of prompts and tuning. */
  holdout: boolean;
  pass: boolean;
  /** What was expected and what happened, in plain words. */
  detail: string;
  /** True when the record is written but its check needs a part that is not built. */
  skipped?: boolean;
}
