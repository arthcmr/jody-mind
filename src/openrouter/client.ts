/**
 * The stock ModelPort: OpenRouter over fetch. This and `server/` are the only places in the
 * package that touch the network.
 *
 * Where it runs: on the client (the extension's offscreen document), with the person's own
 * OpenRouter key. Message content goes from their browser to OpenRouter and nowhere else, which
 * keeps the rule that Jody's server never sees content. The key is held in memory by the caller,
 * sent only in the Authorization header, and never logged, traced or put in an error.
 */
import type { Lane, ModelPort, ModelReply, ModelRequest } from '../ports.js';
import { DEFAULT_PROVIDER, mergeLanes, type LaneConfig } from './lanes.js';

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1';

export interface OpenRouterConfig {
  /** The key, or a function that returns it (so the host can read it from its own secure storage each call). */
  apiKey: string | (() => string | Promise<string>);
  lanes?: Partial<Record<Lane, Partial<LaneConfig>>>;
  /** Shown on OpenRouter's dashboards. Never a person's name. */
  app?: { title?: string; referer?: string };
  fetch?: typeof fetch;
  baseUrl?: string;
  timeout_ms?: number;
  /** One retry on 429 and 5xx by default. */
  retries?: number;
  /** Called after every call with counts only: lane, model, tokens, cost, time. */
  onUsage?: (u: { lane: Lane; model: string; in: number; out: number; cached: number; cost_usd: number; ms: number; tag?: string }) => void;
  now?: () => number;
}

/** Why a request was refused, in fixed words. Derived from OpenRouter's message, which is never kept. */
export type OpenRouterReason = 'no_endpoint_for_parameters' | 'no_endpoint_for_data_policy' | 'model_not_found' | 'invalid_parameter' | 'context_too_long' | 'unknown';

export type OpenRouterErrorCode = 'no_key' | 'unauthorized' | 'no_credits' | 'rate_limited' | 'moderation' | 'timeout' | 'unavailable' | 'bad_request' | 'bad_reply' | 'aborted' | 'batch_lane';

/** An error with a code and nothing else: no request text, no key. */
export class OpenRouterError extends Error {
  constructor(public readonly code: OpenRouterErrorCode, public readonly status: number, public readonly lane: Lane, public readonly reason?: OpenRouterReason) {
    super(`OpenRouter ${code}${status ? ` (${status})` : ''}${reason ? `: ${reason}` : ''} on lane ${lane}`);
    this.name = `OpenRouterError:${code}${reason && reason !== 'unknown' ? `:${reason}` : ''}`;
  }
}

const codeFor = (status: number): OpenRouterErrorCode =>
  status === 401 ? 'unauthorized' : status === 402 ? 'no_credits' : status === 403 ? 'moderation' : status === 408 ? 'timeout'
  : status === 429 ? 'rate_limited' : status >= 500 ? 'unavailable' : 'bad_request';

/** Sort a refusal into fixed words. The message itself may quote the request, so it is dropped. */
function reasonOf(message: unknown): OpenRouterReason {
  const m = typeof message === 'string' ? message.toLowerCase() : '';
  if (/data policy|privacy|zdr|data retention/.test(m)) return 'no_endpoint_for_data_policy';
  if (/no endpoints found|support the requested parameters|no allowed providers/.test(m)) return 'no_endpoint_for_parameters';
  if (/not a valid model|model not found|no such model/.test(m)) return 'model_not_found';
  if (/context length|too many tokens|maximum context/.test(m)) return 'context_too_long';
  if (/invalid|unsupported|unrecognized|must be|required/.test(m)) return 'invalid_parameter';
  return 'unknown';
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The request body for one call. Exported so it can be tested and shown without sending anything. */
export function buildBody(req: ModelRequest, lane: LaneConfig): Record<string, unknown> {
  const [primary, ...rest] = lane.models;
  const system = req.cache
    // A cache breakpoint on the stable system text. Providers that cache automatically ignore it.
    ? [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral', ...(lane.cache_ttl === '1h' ? { ttl: '1h' } : {}) } }]
    : req.system;
  return {
    model: primary,
    ...(rest.length ? { models: lane.models } : {}),
    messages: [{ role: 'system', content: system }, ...req.messages],
    // `max_tokens` is the one every endpoint lists. `max_completion_tokens` is accepted by few.
    max_tokens: req.max_tokens ?? lane.max_tokens,
    // Temperature only when the lane opts in: most current models do not accept it.
    ...(lane.temperature != null ? { temperature: lane.temperature } : {}),
    ...(lane.reasoning ? { reasoning: lane.reasoning } : {}),
    ...(req.schema ? { response_format: { type: 'json_schema', json_schema: { name: req.schema.name, strict: true, schema: req.schema.schema } } } : {}),
    ...(req.schema && lane.healing ? { plugins: [{ id: 'response-healing' }] } : {}),
    provider: { ...DEFAULT_PROVIDER, ...lane.provider, ...(req.schema ? { require_parameters: true } : {}) },
    // Keeps calls with the same prefix on the same provider so the cache is hit.
    ...(req.session_id ? { session_id: req.session_id } : {}),
    stream: false,
  };
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { /* fall through */ }
  const m = /\{[\s\S]*\}/.exec(text);
  if (m) { try { return JSON.parse(m[0]); } catch { /* not JSON */ } }
  return undefined;
}

export function createOpenRouter(config: OpenRouterConfig): ModelPort & { lanes: Record<Lane, LaneConfig> } {
  const lanes = mergeLanes(config.lanes);
  const doFetch = config.fetch ?? fetch;
  const base = config.baseUrl ?? OPENROUTER_URL;
  const now = config.now ?? (() => Date.now());
  const key = async () => (typeof config.apiKey === 'function' ? await config.apiKey() : config.apiKey);

  return {
    lanes,
    async complete(req: ModelRequest): Promise<ModelReply> {
      const lane = lanes[req.lane];
      if (lane.batch) throw new OpenRouterError('batch_lane', 0, req.lane);
      const apiKey = await key();
      if (!apiKey) throw new OpenRouterError('no_key', 0, req.lane);
      const body = JSON.stringify(buildBody(req, lane));
      const started = now();
      const tries = 1 + (config.retries ?? 1);
      let last: OpenRouterError = new OpenRouterError('unavailable', 0, req.lane);

      for (let attempt = 0; attempt < tries; attempt++) {
        const ctl = new AbortController();
        const onAbort = () => ctl.abort();
        req.signal?.addEventListener('abort', onAbort);
        const timer = setTimeout(() => ctl.abort(), config.timeout_ms ?? 30_000);
        try {
          const res = await doFetch(`${base}/chat/completions`, {
            method: 'POST', signal: ctl.signal, body,
            headers: {
              'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
              ...(config.app?.referer ? { 'HTTP-Referer': config.app.referer } : {}),
              'X-OpenRouter-Title': config.app?.title ?? 'Jody',
            },
          });
          if (!res.ok) {
            let why: OpenRouterReason | undefined;
            if (res.status === 400 || res.status === 404) {
              try { why = reasonOf(((await res.json()) as { error?: { message?: unknown } }).error?.message); } catch { why = 'unknown'; }
            }
            last = new OpenRouterError(codeFor(res.status), res.status, req.lane, why);
            if ((res.status === 429 || res.status >= 500) && attempt + 1 < tries) { await sleep(400 * (attempt + 1)); continue; }
            throw last;
          }
          const data = (await res.json()) as {
            model?: string; error?: { code?: number };
            choices?: { message?: { content?: string | null }; error?: { code?: number } }[];
            usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number; prompt_tokens_details?: { cached_tokens?: number } };
          };
          // OpenRouter can return 200 with an error in the body when the provider fails mid-way.
          const inner = data.error?.code ?? data.choices?.[0]?.error?.code;
          if (inner) { last = new OpenRouterError(codeFor(inner), inner, req.lane); if (attempt + 1 < tries) continue; throw last; }
          const text = data.choices?.[0]?.message?.content ?? '';
          const json = req.schema ? parseJson(text) : undefined;
          if (req.schema && json === undefined) { last = new OpenRouterError('bad_reply', 200, req.lane); if (attempt + 1 < tries) continue; throw last; }
          const usage = { in: data.usage?.prompt_tokens ?? 0, out: data.usage?.completion_tokens ?? 0, cached: data.usage?.prompt_tokens_details?.cached_tokens ?? 0, cost_usd: data.usage?.cost ?? 0 };
          const reply: ModelReply = { text, ...(json !== undefined ? { json } : {}), model: data.model ?? lane.models[0]!, usage, ms: now() - started };
          config.onUsage?.({ lane: req.lane, model: reply.model, ...usage, ms: reply.ms, ...(req.tag ? { tag: req.tag } : {}) });
          return reply;
        } catch (err) {
          if (err instanceof OpenRouterError) throw err;
          // A network failure or an abort. The original error may carry the URL, never the key, but nothing of it is kept.
          last = new OpenRouterError(req.signal?.aborted ? 'aborted' : ctl.signal.aborted ? 'timeout' : 'unavailable', 0, req.lane);
          if (req.signal?.aborted || attempt + 1 >= tries) throw last;
          await sleep(400 * (attempt + 1));
        } finally {
          clearTimeout(timer);
          req.signal?.removeEventListener('abort', onAbort);
        }
      }
      throw last;
    },
  };
}

export interface LaneCheck { lane: Lane; model: string; ok: boolean; zdr?: boolean }

/**
 * Check every lane's model ids against OpenRouter's live list. Run once at setup and in CI.
 * The model list is public, so no key is needed. Suffixes like `:batch` and `:tee` are stripped
 * before the lookup.
 */
export async function verifyLanes(opts: { lanes?: Partial<Record<Lane, Partial<LaneConfig>>>; fetch?: typeof fetch; baseUrl?: string } = {}): Promise<{ ok: boolean; checks: LaneCheck[]; missing: string[] }> {
  const lanes = mergeLanes(opts.lanes);
  const res = await (opts.fetch ?? fetch)(`${opts.baseUrl ?? OPENROUTER_URL}/models`);
  if (!res.ok) throw new OpenRouterError(codeFor(res.status), res.status, 'triage');
  const data = (await res.json()) as { data?: { id: string }[] };
  const known = new Set((data.data ?? []).map((m) => m.id));
  const checks: LaneCheck[] = [];
  for (const lane of Object.keys(lanes) as Lane[])
    for (const model of lanes[lane].models) checks.push({ lane, model, ok: known.has(model) || known.has(model.replace(/:(batch|nitro|floor|exacto|free|tee|extended)$/, '')) });
  const missing = [...new Set(checks.filter((c) => !c.ok).map((c) => c.model))];
  return { ok: missing.length === 0, checks, missing };
}

/** What a key can still spend. Used to warn before the cap is hit. Returns counts only. */
export async function keyStatus(apiKey: string, opts: { fetch?: typeof fetch; baseUrl?: string } = {}): Promise<{ limit: number | null; remaining: number | null; usage: number; is_free_tier: boolean }> {
  const res = await (opts.fetch ?? fetch)(`${opts.baseUrl ?? OPENROUTER_URL}/key`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!res.ok) throw new OpenRouterError(codeFor(res.status), res.status, 'triage');
  const d = ((await res.json()) as { data?: { limit?: number | null; limit_remaining?: number | null; usage?: number; is_free_tier?: boolean } }).data ?? {};
  return { limit: d.limit ?? null, remaining: d.limit_remaining ?? null, usage: d.usage ?? 0, is_free_tier: !!d.is_free_tier };
}
