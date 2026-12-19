/** The outside world as the mind sees it: people, events, mail, signals. Host adapters produce these. */

export type Role = 'self' | 'report' | 'board' | 'customer' | 'investor' | 'peer' | 'vendor' | 'unknown';

export interface Person {
  id: string;
  name: string;
  email?: string;
  role: Role;
  /** Areas this person owns ("security", "renewals"). Used to route "not yours". */
  owns?: string[];
  /** True once the principal confirmed it. Unconfirmed facts expire with the derived store. */
  confirmed?: boolean;
  org?: string;
}

export type Response = 'accepted' | 'declined' | 'tentative' | 'needsAction';

export interface Attendee { email: string; name?: string; response: Response; self?: boolean; organizer?: boolean }

export interface CalEvent {
  id: string;
  title: string;
  /** ms */
  start: number;
  end: number;
  all_day?: boolean;
  attendees: Attendee[];
  /** The principal created or last changed it. */
  by_self?: boolean;
  recurring_id?: string;
  description?: string;
  attachments?: string[];
  kind?: 'default' | 'focus' | 'out_of_office' | 'working_location';
  cancelled?: boolean;
  /** Personal entries are never read by a detector. */
  personal?: boolean;
  updated_at?: number;
}

export interface MailMessage {
  id: string;
  thread_id: string;
  at: number;
  from: { name?: string; email: string };
  to: string[];
  cc: string[];
  subject: string;
  snippet?: string;
  /** Only present when the scope allows message text. */
  body?: string;
  /** Gmail-style labels: UNREAD, SENT, CATEGORY_PROMOTIONS, IMPORTANT. */
  labels: string[];
  list_unsubscribe?: boolean;
  auto_reply?: boolean;
}

export interface ChatMessage {
  id: string;
  channel: string;
  at: number;
  from: { name?: string; id: string };
  text: string;
  mentions_self?: boolean;
  dm?: boolean;
}

/** A semantic event from a gesture on the board (K9). */
export type BoardSignalKind =
  | 'handed_to_jody' | 'moved_to_zone' | 'removed' | 'opened' | 'edited' | 'answered'
  | 'accepted' | 'declined' | 'undone' | 'marked_wrong' | 'sent_unchanged' | 'sent_edited'
  | 'autonomy_changed' | 'kept' | 'linked' | 'created' | 'ticked' | 'grouped'
  /** Widget gestures (Phase I). `detail.recipe` carries the recipe key, `detail.row` the row id. */
  | 'widget_added' | 'widget_removed' | 'widget_pinned' | 'widget_row_opened';

export interface BoardSignal {
  kind: BoardSignalKind;
  at: number;
  item: string;
  /** True when the item was made by Jody. */
  jodys: boolean;
  /** Free detail: zone name, answer index, edit distance, autonomy mode, how it was handed over. */
  detail?: Record<string, unknown>;
}

export type Signal =
  | { kind: 'mail'; id: string; at: number; message: MailMessage }
  | { kind: 'calendar'; id: string; at: number; change: 'created' | 'updated' | 'starting' | 'ended' | 'cancelled'; event: CalEvent }
  | { kind: 'chat'; id: string; at: number; source: 'slack' | 'connector'; message: ChatMessage }
  | { kind: 'board'; id: string; at: number; signal: BoardSignal }
  /** The principal asked or told Jody something. Never scored: it is answered. */
  | { kind: 'ask'; id: string; at: number; text: string; item?: string }
  /** A finding from a code detector. Goes through the same gates as everything else. */
  | { kind: 'insight'; id: string; at: number; insight: Insight };

export interface Insight {
  /** Detector id: `collisions`, `waiting_on_you`, `board.note_names_person`. */
  detector: string;
  /** Stable key so the same finding is one case. */
  key: string;
  /** The fact, already within the line cap, built only from evidence. */
  line: string;
  sources: import('./board.js').SourceRef[];
  /** Item or widget row it belongs beside, if any. */
  anchor?: import('./move.js').Anchor;
  /** How strongly the evidence supports it. */
  sure: 'guess' | 'likely' | 'sure';
  stakes?: import('./judge.js').Stakes;
  needs_them?: import('./judge.js').NeedsThem;
  deadline?: number | null;
  /** An action the person can take in one tap. */
  action?: { label: string; kind: 'draft' | 'hold' | 'forward' | 'open' | 'confirm' };
  model: 'none' | 'small' | 'medium';
}

/** What the mind knows about a mail thread without reading its text. */
export interface ThreadState {
  thread_id: string;
  /** No UNREAD label on any message. */
  read: boolean;
  last_from_self: boolean;
  last_at: number;
  /** Latest message sent by the principal, ms, or null. */
  self_replied_at: number | null;
  /** Someone other than the principal and the original sender replied after `since`. */
  others_replied_after: (since: number) => boolean;
  participants: string[];
}

/** One row of the inbox as a detector sees it: who, when, and who spoke last. No message text. */
export interface ThreadSummary {
  thread_id: string;
  subject: string;
  participants: string[];
  /** Email of whoever sent the latest message. */
  last_from: string;
  last_from_self: boolean;
  last_at: number;
  /** When the thread started, ms. */
  first_at: number;
  unread: boolean;
  message_count: number;
  /** The principal is in To on the latest message. */
  to_self: boolean;
  /** Bulk or automated mail. */
  bulk?: boolean;
  snippet?: string;
}
