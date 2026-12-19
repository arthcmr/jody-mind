/**
 * The one shared day. The day view and the journal view both read it. Everything shown comes
 * from calling the library: this file only decides when to call it.
 */
import { createLumenDay, checkStep } from '../../src/sim/index.js';
import type { DayStep, SimDay } from '../../src/sim/index.js';
import { DEFAULT_LANES, buildBody, createOpenRouter } from '../../src/openrouter/index.js';
import type { LaneConfig } from '../../src/openrouter/index.js';
import type { Decision, Lane, MindEvent, ModelPort, ModelRequest } from '../../src/index.js';
import { MIN } from '../../src/index.js';

export type ModelMode = 'scripted' | 'none' | 'live';

export interface StepResult { step: DayStep; decisions: Decision[]; ok: boolean; why: string }
export interface ActionToast { id: number; text: string }

export interface UsageLine { lane: string; model: string; in: number; out: number; cost_usd: number }

// The key is kept in this browser's local storage, at the owner's request, so a reload does not
// lose it. It is stored as plain text for this page's origin only, is never logged, and "Remove
// the key" deletes it. It leaves the browser only as the Authorization header to OpenRouter.
const KEY_STORE = 'jody-mind.openrouter-key';
const readStored = (): string | undefined => { try { return localStorage.getItem(KEY_STORE) ?? undefined; } catch { return undefined; } };
let apiKey: string | undefined = readStored();

/** One call to a model, exactly as it was sent, for the "what was sent" panel. Kept in memory only. */
export interface RecordedCall {
  tag: string;
  lane: Lane;
  system: string;
  messages: ModelRequest['messages'];
  schema?: string;
  /** The JSON body as it goes to OpenRouter. The key is a header, so it is never in here. */
  body: string;
  reply?: string;
  model?: string;
  error?: string;
}
/** Calls by signal id: a tag is `<signal id>:judge` or `<signal id>:write`. */
export const recorded = new Map<string, RecordedCall[]>();

/** Wrap a model so every request and reply is kept for display. It changes nothing about the call. */
function recording(inner: ModelPort, lanes: Record<Lane, LaneConfig>): ModelPort {
  return {
    async complete(req) {
      const tag = req.tag ?? 'untagged';
      const signal = tag.split(':').slice(0, -1).join(':').replace(/:write$/, '') || tag;
      const call: RecordedCall = {
        tag, lane: req.lane, system: req.system, messages: req.messages,
        ...(req.schema ? { schema: req.schema.name } : {}), body: JSON.stringify(buildBody(req, lanes[req.lane]), null, 2),
      };
      recorded.set(signal, [...(recorded.get(signal) ?? []), call]);
      try {
        const r = await inner.complete(req);
        call.reply = r.text; call.model = r.model;
        return r;
      } catch (err) {
        call.error = err instanceof Error ? err.name : 'error';
        throw err;
      }
    },
  };
}

export const app = {
  day: undefined as unknown as SimDay,
  mode: 'scripted' as ModelMode,
  results: [] as StepResult[],
  /** Index of the step that runs next. */
  next: 0,
  /** Index of the step shown on the right, or -1 for none. */
  selected: -1,
  /** Ids of items that arrived in the latest step, for the gentle entrance. */
  fresh: new Set<string>(),
  playing: false,
  busy: false,
  toasts: [] as ActionToast[],
  error: '' as string,
  /** Events the mind emitted, newest last. */
  events: [] as MindEvent[],
};

const subs = new Set<() => void>();
export const subscribe = (fn: () => void): (() => void) => { subs.add(fn); return () => subs.delete(fn); };
export const notify = (): void => subs.forEach((f) => f());

export const hasKey = (): boolean => !!apiKey;
export const setKey = (k: string | undefined): void => {
  apiKey = k && k.trim() ? k.trim() : undefined;
  try { if (apiKey) localStorage.setItem(KEY_STORE, apiKey); else localStorage.removeItem(KEY_STORE); } catch { /* storage is off: the key stays in memory */ }
};
/** The mode to start in: live when a key was saved earlier. */
export const startMode = (): ModelMode => (apiKey ? 'live' : 'scripted');

let playTimer: ReturnType<typeof setTimeout> | undefined;
let toastId = 0;

export function pushToast(text: string): void {
  const t = { id: ++toastId, text };
  app.toasts = [...app.toasts.slice(-2), t];
  notify();
  setTimeout(() => { app.toasts = app.toasts.filter((x) => x.id !== t.id); notify(); }, 4200);
}

export function buildDay(mode: ModelMode): void {
  stopPlay();
  app.mode = mode;
  if (mode === 'live' && apiKey) {
    const port = createOpenRouter({ apiKey, app: { title: 'Jody mind dashboard' } });
    recorded.clear();
    app.day = createLumenDay({ model: recording(port, port.lanes) });
  } else {
    if (mode === 'live') app.mode = 'scripted';
    recorded.clear();
    app.day = createLumenDay({ model: app.mode === 'none' ? 'none' : 'scripted' });
    // The scripted model is recorded too, so the prompts can be read without spending anything.
    const scripted = app.day.host.ports.model;
    if (scripted) app.day.host.setModel(recording(scripted, DEFAULT_LANES));
  }
  app.results = [];
  app.next = 0;
  app.selected = -1;
  app.fresh = new Set();
  app.error = '';
  app.events = [];
  app.day.mind.on((e) => {
    app.events.push(e);
    if (e.type === 'action') pushToast(`Host would now ${actionWords(e.action.kind, e.action.label)}`);
  });
  notify();
}

const actionWords = (kind: string, label: string): string => {
  switch (kind) {
    case 'draft': return 'draft this';
    case 'hold': return 'hold the time on the calendar';
    case 'forward': return 'forward this';
    case 'open': return 'open this';
    case 'confirm': return 'look for times';
    default: return `run "${label.toLowerCase()}"`;
  }
};

export const clockFor = (day: SimDay, hhmm: string): number => {
  const [h, m] = hhmm.split(':');
  return day.day_start + (Number(h) * 60 + Number(m ?? 0)) * MIN;
};

const boardIds = (): Set<string> => new Set(Object.keys(app.day.host.board().items));

export async function nextStep(): Promise<boolean> {
  if (app.busy || app.next >= app.day.steps.length) return false;
  app.busy = true;
  notify();
  const day = app.day;
  const step = day.steps[app.next]!;
  const before = boardIds();
  try {
    day.host.clock.set(clockFor(day, step.time));
    const decisions = await step.run({ host: day.host, mind: day.mind, at: day.host.clock.now() });
    const res = checkStep(step, decisions, day.host);
    app.results.push({ step, decisions, ...res });
    app.fresh = new Set([...boardIds()].filter((id) => !before.has(id)));
    app.selected = app.next;
    app.next++;
  } catch (e) {
    // A real model can fail mid-day. Say so plainly and stop.
    app.error = `Step ${step.id} could not finish: ${e instanceof Error ? e.name : 'error'}.`;
    stopPlay();
  }
  app.busy = false;
  notify();
  return app.next < day.steps.length && !app.error;
}

export async function runAll(): Promise<void> {
  stopPlay();
  while (app.next < app.day.steps.length && !app.error) {
    const more = await nextStep();
    if (!more) break;
    await new Promise((r) => setTimeout(r, 0));
  }
  app.fresh = new Set();
  notify();
}

export function play(): void {
  if (app.playing) { stopPlay(); notify(); return; }
  app.playing = true;
  notify();
  const tick = async () => {
    if (!app.playing) return;
    const more = await nextStep();
    if (more && app.playing) playTimer = setTimeout(tick, 900);
    else { app.playing = false; notify(); }
  };
  void tick();
}

export function stopPlay(): void {
  app.playing = false;
  if (playTimer) clearTimeout(playTimer);
}

export function select(i: number): void { if (i < app.results.length) { app.selected = i; app.fresh = new Set(); notify(); } }

/** All decisions made so far, for the journal and the funnel. */
export const decisionsSoFar = (): Decision[] => app.day.mind.decisions();

export const modelBadge = (): { text: string; kind: 'scripted' | 'none' | 'live' } =>
  app.mode === 'live' ? { text: 'Live model', kind: 'live' } : app.mode === 'none' ? { text: 'No model', kind: 'none' } : { text: 'Scripted model', kind: 'scripted' };

export type { SimDay, DayStep };
export const usageOf = (d: Decision): UsageLine[] => d.model_calls.map((c) => ({ lane: c.lane, model: c.model, in: c.in, out: c.out, cost_usd: c.cost_usd }));
