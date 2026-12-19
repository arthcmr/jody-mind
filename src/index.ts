/**
 * jody-mind: the judgment and expression layer of Jody. Pure TypeScript with no DOM, storage or
 * network of its own. A host supplies ports. See docs/INTEGRATION.md.
 *
 *   import { createMind } from 'jody-mind';
 *   import { createOpenRouter } from 'jody-mind/openrouter';
 */
export * from './types/board.js';
export * from './types/world.js';
export * from './types/move.js';
export * from './types/judge.js';
export * from './types/catalog.js';
export * from './catalog/index.js';
export * from './ports.js';
export { createMind, type Mind, type MindConfig, type Decision, type DecisionOutcome, type HeldMove, type MindEvent, type DaySummary } from './mind.js';
export { buildSituation, describeSituation, describeWidgets, widgetReadings, attending, isMeeting, isExternal, boardReading } from './situation/build.js';
export { createDerivedStore, MAX_TTL_MS } from './store/derived.js';
export { alreadyKnows, rowShowing, sourceIds, type Knows, type KnowsInput, type KnowsReason, type ShownRow } from './knows/alreadyKnows.js';
export { rule, canItWait, matchWakeUp, DEFAULT_TABLE, DEFAULT_BUDGETS, type RungTable, type RuleInput } from './judge/rung.js';
export { heuristicVerdict, deadlineIn } from './judge/heuristic.js';
export { judgeRequest, writerRequest, parseVerdict, parseDraft, JUDGE_SYSTEM, WRITER_SYSTEM, JUDGE_SCHEMA, WRITER_SCHEMA } from './judge/prompt.js';
export { evidenceOf, senderOf, senderName, titleOf } from './judge/evidence.js';
export { PRIORS, priorsFor, type Prior } from './priors/priors.js';
export { signalNoise, mailNoise, askedDirectly } from './priors/noise.js';
export { createCases, keysOf, type Case, type Cases } from './cases/cases.js';
export { createLedgers, type Ledgers, type Counters, type Outcome, type OutcomeKind } from './ledgers/ledgers.js';
export { CAPS, formCap, ownWords, wordsCapFor } from './moves/caps.js';
export { checkGrounding, extract, type Grounding, type GroundingContext } from './moves/grounding.js';
export { reversibilityOf, resolveAutonomy, earned, type ToolCall, type AutonomyInput } from './moves/autonomy.js';
export { applyOps, invertOps, agentTxn, sameBoard } from './moves/ops.js';
export { SIZE, freeSpot, beside, zoneRect, userSectionAt, inView, widgetSpot } from './moves/placement.js';
export { compile, anchorItem, resolveProposal, metaOf, type CompileOptions } from './moves/compile.js';
export { validate, shownText, type ValidateContext, type Validated, type WidgetRules } from './moves/validate.js';
export { createJournal, type Journal } from './moves/journal.js';
export { watchItem, namedIn, whenIn, type WatchInput } from './detectors/board.js';
export type { Detector, DetectorContext } from './detectors/types.js';
export { MIN, HOUR, DAY, local, clock12, dayLabel, nextLocalTime } from './util/time.js';
export { wordCount, truncateWords, overlap, newId, resetIds } from './util/text.js';
export * from './learn/index.js';
export { DEFAULT_DETECTORS } from './detectors/index.js';
export * as detectors from './detectors/index.js';
export { BUILD_VERSION } from './version.js';
