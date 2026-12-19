/**
 * Ports: everything the mind needs from its host. The mind has no DOM, storage, clock or network
 * of its own. A host (the extension's offscreen document, a test, the dashboard, a server job)
 * supplies these. `docs/INTEGRATION.md` shows the jody-app adapters.
 */
import type { BoardSnapshot, Txn } from './types/board.js';
import type { Attention } from './types/judge.js';
import type { CalEvent, Person, ThreadState, ThreadSummary } from './types/world.js';
import type { WidgetCard } from './types/catalog.js';

export interface Clock { now(): number }

/** Read-only calendar. `calendar.readonly` is enough. */
export interface CalendarPort {
  /** Events overlapping [from, to), including declined and tentative ones. */
  events(from: number, to: number): Promise<CalEvent[]>;
}

/** Read-only mail. Read-state comes from labels and the sent folder under `gmail.readonly`. */
export interface MailPort {
  threadState(thread_id: string): Promise<ThreadState | null>;
  /** Threads with activity since `since`, for the detectors. Optional: without it, mail detectors stay quiet. */
  recent?(since: number): Promise<ThreadSummary[]>;
}

/** The board as the host holds it. The mind never touches the store directly. */
export interface BoardPort {
  snapshot(): BoardSnapshot;
  /** Apply an agent transaction. Hosts route this to `store.apply` with source 'agent'. */
  apply(txn: Txn): void;
}

export interface AttentionPort { read(): Attention }

/**
 * The widget library as data (Phase I). The mind reads it, never writes it. A new widget in the
 * host is a new record here, with no change in the mind.
 */
export interface CatalogPort {
  /** The whole library. Called at start and when `version` changes. */
  widgets(): WidgetCard[];
  /** Changes whenever the library changes. Lets the mind cache its index. */
  version(): string;
}

/** The org map: who people are to the principal. */
export interface PeoplePort {
  all(): Person[];
  byEmail(email: string): Person | undefined;
}

/**
 * Key-value storage for derived data. Every record has a time to live, and everything derived
 * from a connected account is deleted when that account disconnects (the 30-day rule).
 */
export interface DerivedStore {
  get<T>(kind: string, id: string): T | undefined;
  list<T>(kind: string): T[];
  put<T>(kind: string, id: string, value: T, opts: { ttl_ms: number; source?: string; confirmed?: boolean }): void;
  delete(kind: string, id: string): void;
  /** Remove expired records. Returns how many went. */
  sweep(now: number): number;
  /** Remove everything derived from one source ("google", "slack"), confirmed facts excepted. */
  forget(source: string): number;
}

export type Lane =
  | 'triage' | 'judge' | 'judge_escalated' | 'scout' | 'enrich' | 'writer'
  | 'batch_memory' | 'weekly_review' | 'deep';

export interface ModelRequest {
  lane: Lane;
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  /** A JSON Schema. When set, the reply is parsed JSON. */
  schema?: { name: string; schema: Record<string, unknown> };
  max_tokens?: number;
  temperature?: number;
  /** Keeps provider routing sticky so the cached prefix is reused. */
  session_id?: string;
  /** Mark the system text as a cacheable prefix. */
  cache?: boolean;
  signal?: AbortSignal;
  /** What this call is for (a signal or case id). For traces and scripted models. Never content. */
  tag?: string;
}

export interface ModelReply {
  text: string;
  json?: unknown;
  model: string;
  usage: { in: number; out: number; cached: number; cost_usd: number };
  ms: number;
}

/** The only way the mind reaches a model. `jody-mind/openrouter` is the stock implementation. */
export interface ModelPort {
  complete(req: ModelRequest): Promise<ModelReply>;
}

export interface Ports {
  clock: Clock;
  board: BoardPort;
  calendar: CalendarPort;
  mail: MailPort;
  people: PeoplePort;
  attention: AttentionPort;
  store: DerivedStore;
  /** Absent means the mind refreshes widgets it finds on the board and never proposes a new one. */
  catalog?: CatalogPort;
  /** Absent means model-free: detectors, gates and moves still work, nothing is written by a model. */
  model?: ModelPort;
  /** Trace sink. Never receives message text or keys. */
  trace?: (event: { at: number; step: string; detail: Record<string, unknown> }) => void;
}
