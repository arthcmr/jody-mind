/**
 * Lanes: which model does which job. Data, not code, so the fleet can change it without a
 * release. Defaults follow Intelligence3/docs/OPENROUTER_ARCHITECTURE.md.
 *
 * The model ids are the ones the plan names. They could not be confirmed against OpenRouter's
 * live model list when this was written, so call `verifyLanes()` once at setup and fix any id
 * it reports before going live.
 */
import type { Lane } from '../ports.js';

export interface ProviderPolicy {
  /** Zero data retention endpoints only. */
  zdr?: boolean;
  data_collection?: 'allow' | 'deny';
  allow_fallbacks?: boolean;
  require_parameters?: boolean;
  /** Pins providers. Sticky routing by session is not used when this is set, so prefer leaving it out. */
  order?: string[];
  only?: string[];
  ignore?: string[];
  sort?: 'price' | 'throughput' | 'latency';
  max_price?: { prompt?: number; completion?: number };
}

export interface LaneConfig {
  /** Tried in order. The first is the primary. */
  models: string[];
  max_tokens: number;
  /**
   * Only for lanes whose models accept it. Most current models do not list `temperature` as a
   * supported parameter, and with `require_parameters` a request that sends it finds no endpoint.
   */
  temperature?: number;
  /** `effort` or `max_tokens`, never both. */
  reasoning?: { effort?: 'minimal' | 'low' | 'medium' | 'high'; max_tokens?: number; exclude?: boolean };
  provider?: ProviderPolicy;
  /** Repair malformed JSON on the way back. Non-streaming JSON only. */
  healing?: boolean;
  /** Cache lifetime for the system prefix. */
  cache_ttl?: '5m' | '1h';
  /** Batch lanes are for background jobs: half price, results later. Never used for a live reply. */
  batch?: boolean;
}

/** Every call: no retention, no training on the data, fallbacks allowed. */
export const DEFAULT_PROVIDER: ProviderPolicy = { zdr: true, data_collection: 'deny', allow_fallbacks: true };

export const DEFAULT_LANES: Record<Lane, LaneConfig> = {
  triage: { models: ['anthropic/claude-haiku-5.5', 'openai/gpt-6-luna'], max_tokens: 300, provider: { sort: 'latency' }, healing: true },
  judge: { models: ['anthropic/claude-haiku-5.5', 'openai/gpt-6-luna'], max_tokens: 400, healing: true, cache_ttl: '1h' },
  judge_escalated: { models: ['openai/gpt-6.1-terra', 'amazon/ergo-1.0:tee'], max_tokens: 1500, reasoning: { effort: 'low', exclude: true }, healing: true },
  scout: { models: ['google/gemini-3.8-flash', 'google/gemini-4-hydrogen'], max_tokens: 800 },
  enrich: { models: ['perplexity/sonar'], max_tokens: 800, provider: { zdr: false } },
  writer: { models: ['anthropic/claude-sonnet-5.5', 'openai/gpt-6.2-sol'], max_tokens: 900, healing: true, cache_ttl: '1h' },
  batch_memory: { models: ['anthropic/claude-haiku-5.5:batch', 'openai/gpt-6-luna:batch'], max_tokens: 1200, batch: true },
  weekly_review: { models: ['google/gemini-4-carbon:batch', 'anthropic/claude-opus-5.5'], max_tokens: 4000, batch: true },
  deep: { models: ['anthropic/claude-opus-5.5', 'google/gemini-4-carbon'], max_tokens: 4000, reasoning: { effort: 'medium', exclude: true } },
};

export function mergeLanes(over: Partial<Record<Lane, Partial<LaneConfig>>> = {}): Record<Lane, LaneConfig> {
  const out = { ...DEFAULT_LANES };
  for (const k of Object.keys(over) as Lane[]) out[k] = { ...DEFAULT_LANES[k], ...over[k] };
  return out;
}
