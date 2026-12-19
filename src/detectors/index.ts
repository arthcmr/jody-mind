/** Every detector, by name, and the default set a host passes to `createMind`. */
import type { Detector } from './types.js';
import { collisions, heavyDay, needsResponse, unpreparedMeeting } from './calendar.js';
import { waitingOnThem, waitingOnYou } from './mail.js';
import { mapGaps, orgSketch, unlockQueueDetector } from './firstweek.js';

export { watchItem, namedIn, whenIn, type WatchInput } from './board.js';
export type { Detector, DetectorContext } from './types.js';
export { collisions, needsResponse, unpreparedMeeting, heavyDay } from './calendar.js';
export { waitingOnYou, waitingOnThem, workingDaysSince } from './mail.js';
export { orgSketch, mapGaps, unlockQueue, unlockQueueDetector } from './firstweek.js';

export const DEFAULT_DETECTORS: Detector[] = [
  collisions, needsResponse, unpreparedMeeting, heavyDay, waitingOnYou, waitingOnThem, orgSketch, mapGaps, unlockQueueDetector,
];
