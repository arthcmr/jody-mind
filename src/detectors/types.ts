/**
 * Detectors: code that finds things worth knowing in the calendar, the inbox and the board,
 * without a model. Each returns insights, which go through the same gates as every other signal.
 */
import type { BoardSnapshot } from '../types/board.js';
import type { CalEvent, Insight, Person, ThreadSummary } from '../types/world.js';

export interface DetectorContext {
  now: number;
  tz: string;
  /** The principal's email. */
  self: string;
  working_hours: [string, string];
  /** Events from a day back to two weeks ahead, declined and tentative included. */
  events: CalEvent[];
  /** Recent threads. Empty when the host has no mail listing. */
  threads: ThreadSummary[];
  people: Person[];
  board: BoardSnapshot;
}

export interface Detector {
  id: string;
  /** What it looks for, in one plain sentence. Shown in the dashboard. */
  about: string;
  run(ctx: DetectorContext): Insight[];
}
