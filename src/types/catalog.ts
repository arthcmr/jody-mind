/**
 * The widget catalog and widget digests: what the mind knows about the widget library and about
 * what each widget on the board is showing. Host-owned data, read only here. Phase I,
 * docs/PHASE_I_BOARD_FLUENCY.md section 5.
 */

/** The fixed tag vocabulary shared with the host, in three groups. Scoring ranks the groups in this order. */
export const CASE_TAGS = ['customer', 'deal', 'hiring', 'board_meeting', 'fundraise', 'launch', 'incident', 'people'] as const;
export const RHYTHM_TAGS = ['daily', 'weekly', 'meeting_prep', 'follow_up', 'first_week'] as const;
export const CONTENT_TAGS = ['calendar', 'mail', 'files', 'tasks', 'goals', 'metrics', 'links'] as const;
export const WIDGET_TAGS: readonly string[] = [...CASE_TAGS, ...RHYTHM_TAGS, ...CONTENT_TAGS];
export type WidgetTag = (typeof CASE_TAGS)[number] | (typeof RHYTHM_TAGS)[number] | (typeof CONTENT_TAGS)[number];

/** One widget in the library, as the mind needs to know it. */
export interface WidgetCard {
  /** The recipe key. `^[a-z0-9_]{1,40}$`, same as the kit's WidgetRecipe.key. */
  key: string;
  /** Title a person sees. 60 characters at most. */
  name: string;
  /** When it earns its place, in plain words. 20 words at most. Shown to the Judge. */
  use_when: string;
  /** What it shows, 12 words at most. */
  shows: string;
  /** Connections it needs: 'gcal', 'gmail', 'gdrive', 'page', later 'slack' and others. */
  needs: string[];
  /** Matching vocabulary: `WIDGET_TAGS`. Unknown tags are ignored. */
  tags: string[];
  /** Default size in world units. */
  size: { w: number; h: number };
  /** At most one of these on a board. Default true. */
  singleton: boolean;
  /** True when filling it runs a model on the host. Counts toward the spend the person sees. */
  uses_model: boolean;
  /** What a `refresh` may set. A JSON Schema for `payload.data`. Absent means the mind may not refresh it. */
  accepts?: Record<string, unknown>;
  /** Parameters an add may pass (for example an account name). A JSON Schema. Absent means none. */
  params?: Record<string, unknown>;
}

/** What a widget on the board is showing now. Derived content: used for the current call, never stored. */
export interface WidgetDigest {
  /** What it shows now. 20 words at most. "3 meetings, next Redwood QBR at 1:00." */
  text: string;
  /** Up to 8 rows a note can point at. `id` is stable for the row (an event id, a thread id). */
  rows?: { id: string; label: string }[];
  state: 'ok' | 'empty' | 'disconnected' | 'loading';
  /** When its data was last fetched, ms. */
  fresh_at: number | null;
}

/** One widget on the board as the situation describes it. */
export interface WidgetReading {
  key: string;
  item: string;
  /** The card's name, or the key when the catalog does not list it. */
  name: string;
  in_view: boolean;
  /** The digest text, when the host supplied one. */
  text?: string;
  state?: WidgetDigest['state'];
  fresh_at?: number | null;
  /** What it needs that is not connected, for the "not connected" line. */
  needs?: string[];
}
