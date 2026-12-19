import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LANES, DEFAULT_PROVIDER, OpenRouterError, buildBody, createOpenRouter, keyStatus, mergeLanes, verifyLanes,
  type LaneConfig, type OpenRouterConfig,
} from '../src/openrouter/index.js';
import type { Lane, ModelReply, ModelRequest } from '../src/ports.js';

const KEY = 'sk-or-v1-SECRETKEY0123456789';
const PROMPT = 'CONFIDENTIAL renewal figure $420,000 for Redwood';
const SCHEMA = { name: 'verdict', schema: { type: 'object', properties: { a: { type: 'number' } }, required: ['a'], additionalProperties: false } };
const LANES = Object.keys(DEFAULT_LANES) as Lane[];
const LIVE = LANES.filter((l) => !DEFAULT_LANES[l].batch);

const req = (over: Partial<ModelRequest> = {}): ModelRequest => ({ lane: 'judge', system: 'You are the judge.', messages: [{ role: 'user', content: PROMPT }], ...over });
const lane = (name: Lane = 'judge', over: Partial<LaneConfig> = {}): LaneConfig => ({ ...DEFAULT_LANES[name], ...over });

// ---------- fake fetch ----------
type Call = { url: string; init: RequestInit & { headers: Record<string, string> } };
interface FakeRes { ok: boolean; status: number; json: () => Promise<unknown> }
const okBody = (content: string | null = '{"a":1}', extra: Record<string, unknown> = {}) => ({
  model: 'anthropic/claude-haiku-5.5', choices: [{ message: { content } }],
  usage: { prompt_tokens: 120, completion_tokens: 30, cost: 0.0004, prompt_tokens_details: { cached_tokens: 100 } }, ...extra,
});
const ok = (body: unknown = okBody()): FakeRes => ({ ok: true, status: 200, json: async () => body });
const fail = (status: number): FakeRes => ({ ok: false, status, json: async () => ({ error: { message: `leaked ${KEY} ${PROMPT}` } }) });

function fakeFetch(...script: (FakeRes | Error | ((c: Call) => Promise<FakeRes>))[]) {
  const calls: Call[] = [];
  let i = 0;
  const f = (async (url: string, init: Call['init']) => {
    const call = { url, init };
    calls.push(call);
    const step = script[Math.min(i++, script.length - 1)]!;
    if (step instanceof Error) throw step;
    if (typeof step === 'function') return step(call);
    return step;
  }) as unknown as typeof fetch;
  return { f, calls };
}
const make = (f: typeof fetch, over: Partial<OpenRouterConfig> = {}) => createOpenRouter({ apiKey: KEY, fetch: f, now: () => 1000, ...over });

/** Run a call to the end under fake timers, so retry sleeps and timeouts cost nothing. */
async function settle(p: Promise<ModelReply>): Promise<{ ok: true; v: ModelReply } | { ok: false; e: unknown }> {
  const r = p.then((v) => ({ ok: true as const, v }), (e: unknown) => ({ ok: false as const, e }));
  await vi.advanceTimersByTimeAsync(120_000);
  return r;
}
const failure = async (p: Promise<ModelReply>): Promise<OpenRouterError> => {
  const r = await settle(p);
  if (r.ok) throw new Error('expected a failure');
  expect(r.e).toBeInstanceOf(OpenRouterError);
  return r.e as OpenRouterError;
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

// ---------- buildBody ----------
describe('buildBody', () => {
  it('uses the primary model, and lists the fallbacks in `models`', () => {
    const b = buildBody(req(), lane('judge'));
    expect(b.model).toBe(DEFAULT_LANES.judge.models[0]);
    expect(b.models).toEqual(DEFAULT_LANES.judge.models);
  });
  it('sends no `models` list when there is only one model', () => {
    const b = buildBody(req({ lane: 'enrich' }), lane('enrich'));
    expect(b.model).toBe('perplexity/sonar');
    expect(b).not.toHaveProperty('models');
  });
  it('asks for zero data retention and no training on every live lane that handles their content', () => {
    for (const l of LIVE.filter((x) => x !== 'enrich')) {
      const b = buildBody(req({ lane: l }), lane(l));
      expect(b.provider, l).toMatchObject({ zdr: true, data_collection: 'deny', allow_fallbacks: true });
    }
  });
  it('the default provider policy is zdr and deny', () => expect(DEFAULT_PROVIDER).toMatchObject({ zdr: true, data_collection: 'deny' }));
  it('keeps data_collection deny even where a lane turns zdr off (enrich)', () => {
    expect(buildBody(req({ lane: 'enrich' }), lane('enrich')).provider).toMatchObject({ zdr: false, data_collection: 'deny' });
  });
  it('enrich is the only lane that is not zero retention', () => {
    expect(LANES.filter((l) => DEFAULT_LANES[l].provider?.zdr === false)).toEqual(['enrich']);
  });
  it('a schema becomes strict json_schema and requires providers to honour parameters', () => {
    const b = buildBody(req({ schema: SCHEMA }), lane('judge'));
    expect(b.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'verdict', strict: true, schema: SCHEMA.schema } });
    expect(b.provider).toMatchObject({ require_parameters: true });
  });
  it('with no schema there is no response_format and no require_parameters', () => {
    const b = buildBody(req(), lane('judge'));
    expect(b).not.toHaveProperty('response_format');
    expect(b.provider).not.toHaveProperty('require_parameters');
  });
  it('response healing is added only with a schema, and only on lanes that ask for it', () => {
    expect(buildBody(req({ schema: SCHEMA }), lane('judge')).plugins).toEqual([{ id: 'response-healing' }]);
    expect(buildBody(req(), lane('judge'))).not.toHaveProperty('plugins');
    expect(buildBody(req({ lane: 'scout', schema: SCHEMA }), lane('scout'))).not.toHaveProperty('plugins');
  });
  it('passes the session id only when there is one', () => {
    expect(buildBody(req({ session_id: 'judge:9' }), lane()).session_id).toBe('judge:9');
    expect(buildBody(req(), lane())).not.toHaveProperty('session_id');
  });
  it('marks the system text as a cacheable prefix when asked, with the lane\'s lifetime', () => {
    const one = buildBody(req({ cache: true }), lane('judge')).messages as { role: string; content: unknown }[];
    expect(one[0]).toEqual({ role: 'system', content: [{ type: 'text', text: 'You are the judge.', cache_control: { type: 'ephemeral', ttl: '1h' } }] });
    const five = buildBody(req({ cache: true }), lane('judge', { cache_ttl: '5m' })).messages as { content: { cache_control: unknown }[] }[];
    expect(five[0]!.content[0]!.cache_control).toEqual({ type: 'ephemeral' });
    const none = buildBody(req({ cache: true }), lane('triage')).messages as { content: { cache_control: unknown }[] }[];
    expect(none[0]!.content[0]!.cache_control).toEqual({ type: 'ephemeral' });
  });
  it('without cache the system text is a plain string', () => {
    expect((buildBody(req(), lane()).messages as { content: unknown }[])[0]!.content).toBe('You are the judge.');
  });
  it('the system message is first and the conversation follows in order', () => {
    const m = buildBody(req({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }] }), lane()).messages as { role: string }[];
    expect(m.map((x) => x.role)).toEqual(['system', 'user', 'assistant', 'user']);
  });
  it('limits output with max_tokens, the request winning over the lane (the one parameter every endpoint lists)', () => {
    expect(buildBody(req(), lane('judge')).max_tokens).toBe(400);
    expect(buildBody(req({ max_tokens: 123 }), lane('judge')).max_tokens).toBe(123);
    expect(buildBody(req(), lane('judge'))).not.toHaveProperty('max_completion_tokens');
  });
  it('temperature is sent only when the lane opts in: most current models refuse it', () => {
    expect(buildBody(req({ temperature: 0.7 }), lane('judge'))).not.toHaveProperty('temperature');
    for (const l of Object.keys(DEFAULT_LANES) as Lane[]) expect(buildBody(req({ lane: l }), lane(l)), l).not.toHaveProperty('temperature');
    expect(buildBody(req(), { ...lane('judge'), temperature: 0.2 }).temperature).toBe(0.2);
  });
  it('never streams and sends no parameter outside the documented set', () => {
    const b = buildBody(req(), lane());
    expect(b).not.toHaveProperty('usage');
    expect(b.stream).toBe(false);
  });
  it('reasoning never has both effort and max_tokens, on any default lane', () => {
    for (const l of LANES) {
      const r = buildBody(req({ lane: l }), lane(l)).reasoning as { effort?: string; max_tokens?: number } | undefined;
      if (r) expect(Boolean(r.effort) && r.max_tokens != null, l).toBe(false);
    }
  });
  it('some lanes have no reasoning and send none', () => expect(buildBody(req({ lane: 'writer' }), lane('writer'))).not.toHaveProperty('reasoning'));
  it('does not put the key anywhere in the body', () => expect(JSON.stringify(buildBody(req(), lane()))).not.toContain(KEY));
  it('is a pure function of its input', () => expect(buildBody(req({ schema: SCHEMA, cache: true }), lane())).toEqual(buildBody(req({ schema: SCHEMA, cache: true }), lane())));
});

describe('the lane table', () => {
  it('every lane has at least one model, written as vendor/name', () => {
    for (const l of LANES) { expect(DEFAULT_LANES[l].models.length, l).toBeGreaterThan(0); for (const m of DEFAULT_LANES[l].models) expect(m, l).toMatch(/^[a-z0-9-]+\/[\w.:-]+$/); }
  });
  it('only the background lanes are batch lanes', () => expect(LANES.filter((l) => DEFAULT_LANES[l].batch).sort()).toEqual(['batch_memory', 'weekly_review']));
  it('mergeLanes overrides one field and keeps the rest', () => {
    const l = mergeLanes({ judge: { max_tokens: 50 } });
    expect(l.judge).toEqual({ ...DEFAULT_LANES.judge, max_tokens: 50 });
    expect(l.writer).toEqual(DEFAULT_LANES.writer);
  });
  it('mergeLanes does not change the defaults', () => {
    mergeLanes({ judge: { models: ['x/y'] } });
    expect(DEFAULT_LANES.judge.models).not.toEqual(['x/y']);
  });
});

// ---------- the client ----------
describe('createOpenRouter: the request', () => {
  it('posts to chat/completions with the key in the Authorization header only', async () => {
    const { f, calls } = fakeFetch(ok());
    await settle(make(f).complete(req()));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(calls[0]!.init.headers['Content-Type']).toBe('application/json');
    expect(String(calls[0]!.init.body)).not.toContain(KEY);
    expect(calls[0]!.url).not.toContain(KEY);
  });
  it('names the app but never a person, and adds the referer only when given', () => {
    return (async () => {
      const a = fakeFetch(ok());
      await settle(make(a.f).complete(req()));
      expect(a.calls[0]!.init.headers['X-OpenRouter-Title']).toBe('Jody');
      expect(a.calls[0]!.init.headers).not.toHaveProperty('HTTP-Referer');
      const b = fakeFetch(ok());
      await settle(make(b.f, { app: { title: 'Jody Test', referer: 'https://jody.example' } }).complete(req()));
      expect(b.calls[0]!.init.headers['X-OpenRouter-Title']).toBe('Jody Test');
      expect(b.calls[0]!.init.headers['HTTP-Referer']).toBe('https://jody.example');
    })();
  });
  it('sends the body that buildBody makes', async () => {
    const { f, calls } = fakeFetch(ok());
    const r = req({ schema: SCHEMA, session_id: 's1', cache: true });
    await settle(make(f).complete(r));
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual(JSON.parse(JSON.stringify(buildBody(r, DEFAULT_LANES.judge))));
  });
  it('uses a different base URL when given', async () => {
    const { f, calls } = fakeFetch(ok());
    await settle(make(f, { baseUrl: 'https://proxy.example/v1' }).complete(req()));
    expect(calls[0]!.url).toBe('https://proxy.example/v1/chat/completions');
  });
  it('reads the key from a function on every call, so storage can rotate it', async () => {
    const { f, calls } = fakeFetch(ok());
    let n = 0;
    const m = make(f, { apiKey: async () => `key-${++n}` });
    await settle(m.complete(req()));
    await settle(m.complete(req()));
    expect(calls.map((c) => c.init.headers.Authorization)).toEqual(['Bearer key-1', 'Bearer key-2']);
  });
  it('lane overrides in the config change the model', async () => {
    const { f, calls } = fakeFetch(ok());
    await settle(make(f, { lanes: { judge: { models: ['acme/tiny'] } } }).complete(req()));
    expect(JSON.parse(String(calls[0]!.init.body)).model).toBe('acme/tiny');
  });
  it('exposes the merged lanes', () => expect(make(fakeFetch(ok()).f).lanes.judge.models).toEqual(DEFAULT_LANES.judge.models));
});

describe('createOpenRouter: the reply', () => {
  it('returns the text, the model and the usage', async () => {
    const { f } = fakeFetch(ok());
    const r = await settle(make(f).complete(req()));
    expect(r).toMatchObject({ ok: true, v: { text: '{"a":1}', model: 'anthropic/claude-haiku-5.5', usage: { in: 120, out: 30, cached: 100, cost_usd: 0.0004 }, ms: 0 } });
  });
  it('parses JSON only when a schema was asked for', async () => {
    const withSchema = await settle(make(fakeFetch(ok()).f).complete(req({ schema: SCHEMA })));
    expect(withSchema.ok && withSchema.v.json).toEqual({ a: 1 });
    const without = await settle(make(fakeFetch(ok()).f).complete(req()));
    expect(without.ok && without.v.json).toBeUndefined();
  });
  it('recovers JSON wrapped in prose or a code fence', async () => {
    for (const content of ['Here you go: {"a":1} hope it helps', '```json\n{"a":1}\n```']) {
      const r = await settle(make(fakeFetch(ok(okBody(content))).f).complete(req({ schema: SCHEMA })));
      expect(r.ok && r.v.json, content).toEqual({ a: 1 });
    }
  });
  it('missing usage and model fall back to zero and the lane\'s first model', async () => {
    const r = await settle(make(fakeFetch(ok({ choices: [{ message: { content: 'hi' } }] })).f).complete(req()));
    expect(r).toMatchObject({ ok: true, v: { text: 'hi', model: DEFAULT_LANES.judge.models[0], usage: { in: 0, out: 0, cached: 0, cost_usd: 0 } } });
  });
  it('null content is an empty string', async () => {
    const r = await settle(make(fakeFetch(ok(okBody(null))).f).complete(req()));
    expect(r.ok && r.v.text).toBe('');
  });
  it('measures its own time with the injected clock', async () => {
    let t = 1000;
    const { f } = fakeFetch(async () => { t += 250; return ok(); });
    const r = await settle(make(f, { now: () => t }).complete(req()));
    expect(r.ok && r.v.ms).toBe(250);
  });
  it('reports counts after each call, never text, and carries the tag', async () => {
    const seen: unknown[] = [];
    await settle(make(fakeFetch(ok()).f, { onUsage: (u) => seen.push(u) }).complete(req({ tag: 's1:judge' })));
    expect(seen).toEqual([{ lane: 'judge', model: 'anthropic/claude-haiku-5.5', in: 120, out: 30, cached: 100, cost_usd: 0.0004, ms: 0, tag: 's1:judge' }]);
    expect(JSON.stringify(seen)).not.toContain('CONFIDENTIAL');
    expect(JSON.stringify(seen)).not.toContain(KEY);
  });
  it('leaves the tag out of usage when there is none', async () => {
    const seen: Record<string, unknown>[] = [];
    await settle(make(fakeFetch(ok()).f, { onUsage: (u) => seen.push(u) }).complete(req()));
    expect(seen[0]).not.toHaveProperty('tag');
  });
});

describe('createOpenRouter: retries', () => {
  it('retries once on 429 and succeeds', async () => {
    const { f, calls } = fakeFetch(fail(429), ok());
    const r = await settle(make(f).complete(req()));
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(2);
  });
  it.each([500, 502, 503, 504])('retries once on %i and succeeds', async (status) => {
    const { f, calls } = fakeFetch(fail(status), ok());
    expect((await settle(make(f).complete(req()))).ok).toBe(true);
    expect(calls).toHaveLength(2);
  });
  it('gives up after one retry: two calls, then the error', async () => {
    const { f, calls } = fakeFetch(fail(429), fail(429), ok());
    const e = await failure(make(f).complete(req()));
    expect(calls).toHaveLength(2);
    expect(e.code).toBe('rate_limited');
  });
  it('retries 5xx once, then reports unavailable', async () => {
    const { f, calls } = fakeFetch(fail(503), fail(500));
    const e = await failure(make(f).complete(req()));
    expect(calls).toHaveLength(2);
    expect(e).toMatchObject({ code: 'unavailable', status: 500 });
  });
  it.each([400, 401, 402, 403, 404])('does not retry %i', async (status) => {
    const { f, calls } = fakeFetch(fail(status), ok());
    await failure(make(f).complete(req()));
    expect(calls).toHaveLength(1);
  });
  it('the number of retries is configurable', async () => {
    const none = fakeFetch(fail(429), ok());
    await failure(make(none.f, { retries: 0 }).complete(req()));
    expect(none.calls).toHaveLength(1);
    const three = fakeFetch(fail(500), fail(500), fail(500), ok());
    expect((await settle(make(three.f, { retries: 3 }).complete(req()))).ok).toBe(true);
    expect(three.calls).toHaveLength(4);
  });
  it('retries a network failure once', async () => {
    const { f, calls } = fakeFetch(new TypeError('fetch failed'), ok());
    expect((await settle(make(f).complete(req()))).ok).toBe(true);
    expect(calls).toHaveLength(2);
  });
  it('backs off before the retry', async () => {
    const { f, calls } = fakeFetch(fail(429), ok());
    const p = make(f).complete(req()).then((v) => v);
    await vi.advanceTimersByTimeAsync(399);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(calls).toHaveLength(2);
    await p;
  });
});

describe('createOpenRouter: error codes', () => {
  const cases: [number, string][] = [[401, 'unauthorized'], [402, 'no_credits'], [403, 'moderation'], [408, 'timeout'], [429, 'rate_limited'], [500, 'unavailable'], [502, 'unavailable'], [400, 'bad_request'], [404, 'bad_request'], [422, 'bad_request']];
  it.each(cases)('HTTP %i is %s', async (status, code) => {
    const e = await failure(make(fakeFetch(fail(status)).f, { retries: 0 }).complete(req()));
    expect(e).toMatchObject({ code, status, lane: 'judge' });
  });
  it('401 says unauthorized, 402 says no credits, 429 says rate limited, in the message', async () => {
    expect((await failure(make(fakeFetch(fail(401)).f).complete(req()))).message).toBe('OpenRouter unauthorized (401) on lane judge');
    expect((await failure(make(fakeFetch(fail(402)).f).complete(req()))).message).toBe('OpenRouter no_credits (402) on lane judge');
    expect((await failure(make(fakeFetch(fail(429), fail(429)).f).complete(req()))).message).toBe('OpenRouter rate_limited (429) on lane judge');
  });
  it('the error carries the lane it was on', async () => {
    expect((await failure(make(fakeFetch(fail(401)).f).complete(req({ lane: 'writer' })))).lane).toBe('writer');
  });
  it('the error name carries the code, so a caller that keeps only the name still learns why', async () => {
    const e = await failure(make(fakeFetch(fail(402)).f).complete(req()));
    expect(e.name).toBe('OpenRouterError:no_credits');
    expect(e).toBeInstanceOf(Error);
  });
  it('a 200 with an error in the body is an error, with the code from the body', async () => {
    const e = await failure(make(fakeFetch(ok({ error: { code: 402, message: PROMPT } })).f, { retries: 0 }).complete(req()));
    expect(e).toMatchObject({ code: 'no_credits', status: 402 });
  });
  it('a 200 with an error inside the first choice is an error too', async () => {
    const e = await failure(make(fakeFetch(ok({ choices: [{ error: { code: 429 }, message: { content: null } }] })).f, { retries: 0 }).complete(req()));
    expect(e).toMatchObject({ code: 'rate_limited', status: 429 });
  });
  it('a mid-stream provider error is retried once and can recover', async () => {
    const { f, calls } = fakeFetch(ok({ error: { code: 502 } }), ok());
    expect((await settle(make(f).complete(req()))).ok).toBe(true);
    expect(calls).toHaveLength(2);
  });
  it('a body with an error code of zero is not an error', async () => {
    expect((await settle(make(fakeFetch(ok(okBody('hi', { error: { code: 0 } }))).f).complete(req()))).ok).toBe(true);
  });
  it('bad JSON from a model asked for JSON is bad_reply, after one retry', async () => {
    const { f, calls } = fakeFetch(ok(okBody('I am sorry, I cannot do that.')), ok(okBody('{broken')));
    const e = await failure(make(f).complete(req({ schema: SCHEMA })));
    expect(calls).toHaveLength(2);
    expect(e).toMatchObject({ code: 'bad_reply', status: 200 });
  });
  it('bad JSON that fixes itself on the retry succeeds', async () => {
    const r = await settle(make(fakeFetch(ok(okBody('nope')), ok()).f).complete(req({ schema: SCHEMA })));
    expect(r.ok && r.v.json).toEqual({ a: 1 });
  });
  it('bad JSON is fine when no schema was asked for', async () => {
    expect((await settle(make(fakeFetch(ok(okBody('just words'))).f).complete(req()))).ok).toBe(true);
  });
  it('a response that is not JSON at all is unavailable', async () => {
    const bad: FakeRes = { ok: true, status: 200, json: async () => { throw new SyntaxError(`Unexpected token in ${PROMPT}`); } };
    const e = await failure(make(fakeFetch(bad).f, { retries: 0 }).complete(req()));
    expect(e.code).toBe('unavailable');
  });
  it('a call that takes too long is a timeout', async () => {
    const hang = (c: Call) => new Promise<FakeRes>((_res, rej) => { c.init.signal!.addEventListener('abort', () => rej(new DOMException(`aborted ${PROMPT}`, 'AbortError'))); });
    const e = await failure(make(fakeFetch(hang).f, { timeout_ms: 1000 }).complete(req()));
    expect(e).toMatchObject({ code: 'timeout', status: 0 });
  });
  it('a timeout is retried once, and the second try can succeed', async () => {
    const hang = (c: Call) => new Promise<FakeRes>((_res, rej) => { c.init.signal!.addEventListener('abort', () => rej(new DOMException('x', 'AbortError'))); });
    const { f, calls } = fakeFetch(hang, ok());
    expect((await settle(make(f, { timeout_ms: 1000 }).complete(req()))).ok).toBe(true);
    expect(calls).toHaveLength(2);
  });
  it('a caller that cancels gets "aborted" and no retry', async () => {
    const ctl = new AbortController();
    const hang = (c: Call) => new Promise<FakeRes>((_res, rej) => { c.init.signal!.addEventListener('abort', () => rej(new DOMException('x', 'AbortError'))); });
    const { f, calls } = fakeFetch(hang);
    const p = make(f).complete(req({ signal: ctl.signal })).then(() => null, (e: unknown) => e as OpenRouterError);
    await vi.advanceTimersByTimeAsync(10);
    ctl.abort();
    await vi.advanceTimersByTimeAsync(5000);
    const e = await p;
    expect(e).toBeInstanceOf(OpenRouterError);
    expect(e!.code).toBe('aborted');
    expect(calls).toHaveLength(1);
  });
  it('a network failure is unavailable', async () => {
    const e = await failure(make(fakeFetch(new TypeError(`fetch failed for Bearer ${KEY}`)).f, { retries: 0 }).complete(req()));
    expect(e).toMatchObject({ code: 'unavailable', status: 0 });
  });
});

describe('createOpenRouter: refusals before anything is sent', () => {
  it.each(['batch_memory', 'weekly_review'] as const)('the %s batch lane refuses and sends nothing', async (l) => {
    const { f, calls } = fakeFetch(ok());
    const e = await failure(make(f).complete(req({ lane: l })));
    expect(e).toMatchObject({ code: 'batch_lane', lane: l });
    expect(calls).toHaveLength(0);
  });
  it('a lane the host marks as batch refuses too', async () => {
    const { f, calls } = fakeFetch(ok());
    const e = await failure(make(f, { lanes: { judge: { batch: true } } }).complete(req()));
    expect(e.code).toBe('batch_lane');
    expect(calls).toHaveLength(0);
  });
  it('no key means no call', async () => {
    const { f, calls } = fakeFetch(ok());
    const e = await failure(make(f, { apiKey: '' }).complete(req()));
    expect(e.code).toBe('no_key');
    expect(calls).toHaveLength(0);
    const e2 = await failure(make(f, { apiKey: () => '' }).complete(req()));
    expect(e2.code).toBe('no_key');
  });
});

describe('no error ever carries the key or the request text', () => {
  const leaky = (msg: string) => Object.assign(new Error(msg), { cause: { key: KEY, body: PROMPT }, config: { headers: { Authorization: `Bearer ${KEY}` }, body: PROMPT } });
  const scenarios: [string, () => ReturnType<typeof fakeFetch>, Partial<ModelRequest>][] = [
    ['401', () => fakeFetch(fail(401)), {}],
    ['402', () => fakeFetch(fail(402)), {}],
    ['429 twice', () => fakeFetch(fail(429), fail(429)), {}],
    ['500 twice', () => fakeFetch(fail(500), fail(500)), {}],
    ['a 200 with an error body', () => fakeFetch(ok({ error: { code: 402, message: `${KEY} ${PROMPT}` } }), ok({ error: { code: 402, message: `${KEY} ${PROMPT}` } })), {}],
    ['bad JSON', () => fakeFetch(ok(okBody(`${PROMPT} ${KEY}`)), ok(okBody(`${PROMPT} ${KEY}`))), { schema: SCHEMA }],
    ['a network error that echoes the request', () => fakeFetch(leaky(`request to https://openrouter.ai failed: Bearer ${KEY} body ${PROMPT}`), leaky(`again ${KEY} ${PROMPT}`)), {}],
    ['an unreadable body', () => fakeFetch({ ok: true, status: 200, json: async () => { throw leaky(`bad body ${KEY} ${PROMPT}`); } }), {}],
  ];
  it.each(scenarios)('after %s', async (_name, build, over) => {
    const e = await failure(make(build().f).complete(req(over)));
    const everything = [
      e.message, e.name, String(e), e.stack ?? '', JSON.stringify(e), JSON.stringify(e, Object.getOwnPropertyNames(e)), JSON.stringify({ ...e }),
      Object.values(e).map(String).join(' '), String((e as { cause?: unknown }).cause ?? ''),
    ].join('\n');
    expect(everything).not.toContain(KEY);
    expect(everything).not.toContain('SECRETKEY');
    expect(everything).not.toContain('CONFIDENTIAL');
    expect(everything).not.toContain('420,000');
    expect(everything).not.toContain('Redwood');
    expect((e as { cause?: unknown }).cause).toBeUndefined();
  });
  it('the JSON form is only the name, the code, the status and the lane', async () => {
    const e = await failure(make(fakeFetch(fail(402)).f).complete(req()));
    expect(JSON.parse(JSON.stringify(e))).toEqual({ name: 'OpenRouterError:no_credits', code: 'no_credits', status: 402, lane: 'judge' });
  });
  it('the refusals carry nothing either', async () => {
    const e = await failure(make(fakeFetch(ok()).f).complete(req({ lane: 'weekly_review' })));
    expect(JSON.stringify(e) + e.message).not.toContain('CONFIDENTIAL');
  });
});

// ---------- verifyLanes and keyStatus ----------
describe('verifyLanes', () => {
  const allModels = () => [...new Set(LANES.flatMap((l) => DEFAULT_LANES[l].models.map((m) => m.replace(/:(batch|nitro|floor|exacto|free|tee|extended)$/, ''))))];
  const list = (ids: string[]): FakeRes => ({ ok: true, status: 200, json: async () => ({ data: ids.map((id) => ({ id })) }) });

  it('is ok when every model of every lane is on the list, and sends no key', async () => {
    const { f, calls } = fakeFetch(list(allModels()));
    const r = await verifyLanes({ fetch: f });
    expect(r.ok).toBe(true);
    expect(r.missing).toEqual([]);
    expect(calls[0]!.url).toBe('https://openrouter.ai/api/v1/models');
    expect(JSON.stringify(calls[0]!.init ?? {})).not.toMatch(/Authorization|Bearer/);
  });
  it('checks one row per model per lane', async () => {
    const r = await verifyLanes({ fetch: fakeFetch(list(allModels())).f });
    expect(r.checks).toHaveLength(LANES.reduce((n, l) => n + DEFAULT_LANES[l].models.length, 0));
    expect(r.checks[0]).toMatchObject({ lane: 'triage', model: DEFAULT_LANES.triage.models[0], ok: true });
  });
  it('reports a model that is not on the list, once, even when two lanes use it', async () => {
    const ids = allModels().filter((m) => m !== 'anthropic/claude-haiku-5.5');
    const r = await verifyLanes({ fetch: fakeFetch(list(ids)).f });
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(['anthropic/claude-haiku-5.5', 'anthropic/claude-haiku-5.5:batch']);
    expect(r.checks.filter((c) => !c.ok).map((c) => c.lane)).toEqual(expect.arrayContaining(['triage', 'judge', 'batch_memory']));
  });
  it('strips a routing suffix before looking a model up', async () => {
    const r = await verifyLanes({ fetch: fakeFetch(list(['amazon/ergo-1.0'])).f, lanes: { judge_escalated: { models: ['amazon/ergo-1.0:tee'] } } });
    expect(r.checks.find((c) => c.lane === 'judge_escalated')!.ok).toBe(true);
  });
  it('an id on the list with the suffix is also fine', async () => {
    const r = await verifyLanes({ fetch: fakeFetch(list(['x/y:free'])).f, lanes: { scout: { models: ['x/y:free'] } } });
    expect(r.checks.find((c) => c.lane === 'scout')!.ok).toBe(true);
  });
  it('uses the lanes given, not the defaults', async () => {
    const r = await verifyLanes({ fetch: fakeFetch(list(['x/y'])).f, lanes: { triage: { models: ['x/y'] }, judge: { models: ['x/y'] } } });
    expect(r.checks.find((c) => c.lane === 'triage')!.model).toBe('x/y');
  });
  it('an empty list means everything is missing', async () => {
    const r = await verifyLanes({ fetch: fakeFetch({ ok: true, status: 200, json: async () => ({}) }).f });
    expect(r.ok).toBe(false);
    expect(r.missing.length).toBeGreaterThan(0);
  });
  it('a failing list call is an OpenRouterError with a code', async () => {
    await expect(verifyLanes({ fetch: fakeFetch(fail(500)).f })).rejects.toMatchObject({ code: 'unavailable', status: 500 });
    await expect(verifyLanes({ fetch: fakeFetch(fail(429)).f })).rejects.toBeInstanceOf(OpenRouterError);
  });
  it('a different base URL is used', async () => {
    const { f, calls } = fakeFetch(list(allModels()));
    await verifyLanes({ fetch: f, baseUrl: 'https://proxy.example/v1' });
    expect(calls[0]!.url).toBe('https://proxy.example/v1/models');
  });
});

describe('keyStatus', () => {
  it('returns counts only and sends the key as a bearer token', async () => {
    const { f, calls } = fakeFetch({ ok: true, status: 200, json: async () => ({ data: { limit: 5, limit_remaining: 3.5, usage: 1.5, is_free_tier: false, label: 'jody-user123', name: 'secret name' } }) });
    const s = await keyStatus(KEY, { fetch: f });
    expect(s).toEqual({ limit: 5, remaining: 3.5, usage: 1.5, is_free_tier: false });
    expect(calls[0]!.url).toBe('https://openrouter.ai/api/v1/key');
    expect(calls[0]!.init.headers.Authorization).toBe(`Bearer ${KEY}`);
  });
  it('an unlimited key has null limits', async () => {
    const { f } = fakeFetch({ ok: true, status: 200, json: async () => ({ data: { usage: 2 } }) });
    expect(await keyStatus(KEY, { fetch: f })).toEqual({ limit: null, remaining: null, usage: 2, is_free_tier: false });
  });
  it('a rejected key is unauthorized, and the error does not carry the key', async () => {
    const e = await keyStatus(KEY, { fetch: fakeFetch(fail(401)).f }).catch((x: unknown) => x as OpenRouterError);
    expect(e).toMatchObject({ code: 'unauthorized', status: 401 });
    expect(JSON.stringify(e) + (e as Error).message).not.toContain(KEY);
  });
});
