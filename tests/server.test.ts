import { describe, expect, it } from 'vitest';
import { DEFAULT_TABLE, type NeedsThem, type Outcome, type Rung, type Stakes } from '../src/index.js';
import { KeyError, aggregateOutcomes, mintStarterKey, reportOutcomes, revokeKey, sanitizeReport, type OutcomeReport } from '../src/server/index.js';

const MGMT = 'sk-or-v1-MANAGEMENT-SECRET-0123456789';
const USER = 'u_8f3a91c2';

// ---------- fake fetch ----------
interface Call { url: string; init: { method?: string; headers: Record<string, string>; body?: string } }
function fake(status: number, body: unknown = { key: 'sk-or-v1-user-key', data: { hash: 'h_abc123' } }) {
  const calls: Call[] = [];
  const f = (async (url: string, init: Call['init']) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('mintStarterKey', () => {
  const mint = (over: Partial<Parameters<typeof mintStarterKey>[0]> = {}, f = fake(200).f) => mintStarterKey({ managementKey: MGMT, userId: USER, fetch: f, ...over });

  describe('the user id must be opaque', () => {
    const bad = ['alex@lumengrid.com', 'alex.rivera', 'Alex Rivera', 'alex rivera', 'alex+tag', 'alex@x', 'ünïcode_user', 'a/b/c/d/e', '', 'abc', 'ab_12', 'x'.repeat(65), '../../keys', 'user id'];
    it.each(bad)('rejects %j without calling the network', async (userId) => {
      const { f, calls } = fake(200);
      await expect(mint({ userId }, f)).rejects.toThrow(TypeError);
      expect(calls).toHaveLength(0);
    });
    it('the rejection does not echo the id back (it may be an email)', async () => {
      const e = await mint({ userId: 'alex@lumengrid.com' }).catch((x: Error) => x);
      expect((e as Error).message).not.toContain('alex@lumengrid.com');
    });
    it.each([USER, 'abcdef', 'A1_b2-c3', 'x'.repeat(64), '0123456789'])('accepts %j', async (userId) => {
      await expect(mint({ userId })).resolves.toBeDefined();
    });
  });

  it('posts to /keys with the management key as the bearer token and nothing else in the headers', async () => {
    const { f, calls } = fake(200);
    await mint({}, f);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://openrouter.ai/api/v1/keys');
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: `Bearer ${MGMT}` });
  });
  it('names the key after the opaque id and caps it at five dollars by default', async () => {
    const { f, calls } = fake(200);
    await mint({}, f);
    expect(JSON.parse(calls[0]!.init.body!)).toEqual({ name: `jody-${USER}`, limit: 5 });
  });
  it('sends the limit, the reset period and the expiry when given, with the expiry as plain seconds', async () => {
    const { f, calls } = fake(200);
    await mint({ limit_usd: 12.5, limit_reset: 'monthly', expires_at: new Date(Date.UTC(2027, 0, 15, 12, 30, 45, 123)) }, f);
    expect(JSON.parse(calls[0]!.init.body!)).toEqual({ name: `jody-${USER}`, limit: 12.5, limit_reset: 'monthly', expires_at: '2027-01-15T12:30:45Z' });
  });
  it('leaves the reset and expiry out when not asked for', async () => {
    const { f, calls } = fake(200);
    await mint({}, f);
    const b = JSON.parse(calls[0]!.init.body!);
    expect(b).not.toHaveProperty('limit_reset');
    expect(b).not.toHaveProperty('expires_at');
  });
  it('sends nothing about the person in the body or the URL', async () => {
    const { f, calls } = fake(200);
    await mint({}, f);
    const sent = JSON.stringify(calls[0]);
    expect(sent).not.toMatch(/@|email|name"?:"?[A-Z]/);
  });
  it('returns the user key and the hash to revoke it with, and never the management key', async () => {
    const r = await mint();
    expect(r).toEqual({ key: 'sk-or-v1-user-key', hash: 'h_abc123', limit_usd: 5, expires_at: null });
    expect(JSON.stringify(r)).not.toContain(MGMT);
  });
  it('echoes the expiry it asked for', async () => {
    expect((await mint({ expires_at: new Date(Date.UTC(2027, 0, 1)) })).expires_at).toBe('2027-01-01T00:00:00Z');
  });
  it('the hash is empty when the reply has none', async () => {
    expect((await mint({}, fake(200, { key: 'k' }).f)).hash).toBe('');
  });
  it('a different base URL is used', async () => {
    const { f, calls } = fake(200);
    await mint({ baseUrl: 'https://proxy.example/v1' }, f);
    expect(calls[0]!.url).toBe('https://proxy.example/v1/keys');
  });
  it.each([401, 403, 429, 500])('a %i from OpenRouter is a KeyError with that status', async (status) => {
    const e = await mint({}, fake(status, { error: { message: `bad ${MGMT}` } }).f).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(KeyError);
    expect(e).toMatchObject({ status });
  });
  it('a reply with no key is a 502', async () => {
    expect(await mint({}, fake(200, { data: { hash: 'h' } }).f).catch((x: unknown) => x)).toMatchObject({ status: 502 });
  });
  it('no error carries the management key or the user id', async () => {
    for (const f of [fake(401).f, fake(500).f, fake(200, {}).f]) {
      const e = await mint({}, f).catch((x: Error) => x) as Error;
      expect(e.message + e.name + JSON.stringify(e) + (e.stack ?? '')).not.toContain(MGMT);
      expect(e.message + JSON.stringify(e)).not.toContain(USER);
    }
  });
  it('a network failure from fetch propagates without the key in what the function itself adds', async () => {
    const boom = (async () => { throw new TypeError('network down'); }) as unknown as typeof fetch;
    await expect(mint({}, boom)).rejects.toThrow('network down');
  });
});

describe('revokeKey', () => {
  it('deletes by hash, escaped, with the management key', async () => {
    const { f, calls } = fake(200);
    await revokeKey({ managementKey: MGMT, hash: 'h/../x y', fetch: f });
    expect(calls[0]!.url).toBe('https://openrouter.ai/api/v1/keys/h%2F..%2Fx%20y');
    expect(calls[0]!.init.method).toBe('DELETE');
    expect(calls[0]!.init.headers.Authorization).toBe(`Bearer ${MGMT}`);
  });
  it('a key that is already gone is fine', async () => {
    await expect(revokeKey({ managementKey: MGMT, hash: 'h', fetch: fake(404).f })).resolves.toBeUndefined();
  });
  it('any other failure is a KeyError', async () => {
    await expect(revokeKey({ managementKey: MGMT, hash: 'h', fetch: fake(500).f })).rejects.toMatchObject({ status: 500 });
  });
});

// ---------- fleet learning ----------
const row = (over: Partial<OutcomeReport> = {}): OutcomeReport => ({ stakes: 'matters', needs_them: 'their_call', rung: 3, welcome: 0, unwelcome: 0, ignored: 0, ...over });

describe('sanitizeReport: only counts in known cells survive', () => {
  it('keeps a clean row exactly', () => expect(sanitizeReport([row({ welcome: 3, unwelcome: 2, ignored: 1 })])).toEqual([row({ welcome: 3, unwelcome: 2, ignored: 1 })]));
  it('anything that is not a list is nothing', () => {
    for (const v of [null, undefined, 'text', 4, {}, { stakes: 'matters' }]) expect(sanitizeReport(v), String(v)).toEqual([]);
  });
  it('drops rows that are not objects', () => expect(sanitizeReport([null, 1, 'x', [], row()])).toEqual([row()]));
  it('drops a row with an unknown stakes or needs word', () => {
    expect(sanitizeReport([{ ...row(), stakes: 'huge' }, { ...row(), needs_them: 'maybe' }, { ...row(), stakes: undefined }])).toEqual([]);
  });
  it('drops a rung outside 0 to 5 or not a number', () => {
    expect(sanitizeReport([{ ...row(), rung: -1 }, { ...row(), rung: 6 }, { ...row(), rung: '3' }, { ...row(), rung: null }])).toEqual([]);
    expect(sanitizeReport([{ ...row(), rung: 0 }, { ...row(), rung: 5 }]).map((r) => r.rung)).toEqual([0, 5]);
  });
  // The helper's own comment: "Drop anything that is not a count in a known cell." NaN passes both range checks.
  it('a rung of NaN is kept instead of dropped', () => {
    expect(sanitizeReport([{ ...row(), rung: NaN }])).toEqual([]);
  });
  it('strips every field that is not one of the six, so no text, id or person can ride along', () => {
    const [r] = sanitizeReport([{ ...row({ welcome: 1 }), text: 'Rachel wrote about $420k', thread_id: 't1', person: 'rachel@redwood.com', move_id: 'mv_1', at: 123, nested: { a: 1 } }]);
    expect(Object.keys(r!).sort()).toEqual(['ignored', 'needs_them', 'rung', 'stakes', 'unwelcome', 'welcome']);
    expect(JSON.stringify(r)).not.toMatch(/Rachel|redwood|t1|mv_1/);
  });
  it('turns anything that is not a plain count into zero', () => {
    const [r] = sanitizeReport([{ ...row(), welcome: -4, unwelcome: 'lots', ignored: NaN }]);
    expect(r).toMatchObject({ welcome: 0, unwelcome: 0, ignored: 0 });
    const [s] = sanitizeReport([{ ...row(), welcome: Infinity, unwelcome: null, ignored: { n: 1 } }]);
    expect(s).toMatchObject({ welcome: 0, unwelcome: 0, ignored: 0 });
  });
  it('rounds counts down and caps each at 10,000, so one client cannot swamp the fleet', () => {
    const [r] = sanitizeReport([{ ...row(), welcome: 7.9, unwelcome: 1e9, ignored: 10_000 }]);
    expect(r).toMatchObject({ welcome: 7, unwelcome: 10_000, ignored: 10_000 });
  });
  it('rounds a fractional rung down', () => expect(sanitizeReport([{ ...row(), rung: 2.7 }])[0]!.rung).toBe(2));
  it('keeps good rows and drops bad ones in the same report', () => {
    expect(sanitizeReport([row({ welcome: 1 }), { stakes: 'x' }, row({ rung: 2, ignored: 4 })]).map((r) => r.rung)).toEqual([3, 2]);
  });
});

describe('reportOutcomes: the client side', () => {
  const oc = (over: Partial<Outcome>): Outcome => ({ id: 'oc_1', at: 1, move_id: 'mv_1', case_kind: 'mail.customer', move_kind: 'place', rung: 3, stakes: 'matters', needs_them: 'their_call', outcome: 'opened', ...over });
  it('counts welcome, unwelcome and ignored outcomes per cell and rung', () => {
    const r = reportOutcomes([
      oc({ outcome: 'approved_unchanged' }), oc({ outcome: 'kept' }), oc({ outcome: 'answered' }), oc({ outcome: 'approved_edited' }), oc({ outcome: 'opened' }),
      oc({ outcome: 'undone' }), oc({ outcome: 'declined' }), oc({ outcome: 'removed' }), oc({ outcome: 'marked_wrong' }),
      oc({ outcome: 'ignored' }),
    ]);
    expect(r).toEqual([{ stakes: 'matters', needs_them: 'their_call', rung: 3, welcome: 5, unwelcome: 4, ignored: 1 }]);
  });
  it('separates different cells and rungs', () => {
    const r = reportOutcomes([oc({}), oc({ rung: 2 }), oc({ stakes: 'serious' }), oc({ needs_them: 'fyi' })]);
    expect(r).toHaveLength(4);
  });
  it('skips outcomes with no verdict behind them', () => {
    const { stakes: _s, ...noStakes } = oc({});
    expect(reportOutcomes([noStakes as Outcome, oc({ needs_them: undefined })])).toEqual([]);
  });
  it('carries no ids, no text and no times', () => {
    const r = reportOutcomes([oc({})]);
    expect(Object.keys(r[0]!).sort()).toEqual(['ignored', 'needs_them', 'rung', 'stakes', 'unwelcome', 'welcome']);
  });
  it('what a client reports survives the server\'s own sanitizer unchanged', () => {
    const r = reportOutcomes([oc({}), oc({ outcome: 'undone' })]);
    expect(sanitizeReport(r)).toEqual(r);
  });
});

describe('aggregateOutcomes', () => {
  /** `people` people who each report the same row. */
  const fleet = (people: number, r: Partial<OutcomeReport>): OutcomeReport[][] => Array.from({ length: people }, () => [row(r)]);
  const cell = (stakes: Stakes, needs: NeedsThem) => DEFAULT_TABLE[stakes][needs];

  it('with no reports, nothing changes', () => {
    const p = aggregateOutcomes([]);
    expect(p.changes).toEqual([]);
    expect(p.table).toEqual(DEFAULT_TABLE);
  });

  describe('a cell that is mostly unwelcome moves one rung down', () => {
    it('with enough people and enough outcomes', () => {
      // matters/their_call is rung 3. 25 people, 10 outcomes each: 9 of 10 were ignored or rejected.
      const p = aggregateOutcomes(fleet(25, { welcome: 1, unwelcome: 5, ignored: 4 }));
      expect(p.table.matters.their_call).toBe(2);
      expect(p.changes).toEqual([{ stakes: 'matters', needs_them: 'their_call', from: 3, to: 2, n: 250, why: '90% were ignored or rejected.' }]);
    });
    it('ignored counts as bad, like rejected', () => {
      expect(aggregateOutcomes(fleet(25, { ignored: 10 })).table.matters.their_call).toBe(2);
    });
    it('exactly 60 percent bad is enough, 59 percent is not', () => {
      expect(aggregateOutcomes(fleet(20, { welcome: 4, unwelcome: 6 })).table.matters.their_call).toBe(2);
      expect(aggregateOutcomes(fleet(20, { welcome: 41, unwelcome: 59 }), DEFAULT_TABLE, { min_n: 100 }).table.matters.their_call).toBe(3);
    });
    it('never below rung 0', () => {
      const p = aggregateOutcomes(fleet(25, { stakes: 'trivial', needs_them: 'no', rung: 0, unwelcome: 10 }));
      expect(p.table.trivial.no).toBe(0);
      expect(p.changes).toEqual([]);
    });
  });

  describe('a cell that is mostly welcome moves one rung up', () => {
    it('from rung 2 to rung 3', () => {
      expect(cell('routine', 'their_call')).toBe(2);
      const p = aggregateOutcomes(fleet(25, { stakes: 'routine', needs_them: 'their_call', rung: 2, welcome: 9, ignored: 1 }));
      expect(p.table.routine.their_call).toBe(3);
      expect(p.changes[0]).toMatchObject({ from: 2, to: 3, why: '90% were used.' });
    });
    it('exactly 85 percent is enough, 84 percent is not', () => {
      const at = (w: number, i: number) => aggregateOutcomes(fleet(20, { stakes: 'routine', needs_them: 'their_call', rung: 2, welcome: w, ignored: i }), DEFAULT_TABLE, { min_n: 100 });
      expect(at(17, 3).table.routine.their_call).toBe(3);
      expect(at(84, 16).table.routine.their_call).toBe(2);
    });
    it('never raises a cell above rung 3, even when everyone loves it', () => {
      for (const [stakes, needs] of [['matters', 'their_call'], ['matters', 'only_they_can'], ['routine', 'only_they_can'], ['serious', 'their_call'], ['serious', 'only_they_can'], ['critical', 'their_call'], ['critical', 'only_they_can']] as [Stakes, NeedsThem][]) {
        const at = cell(stakes, needs);
        const p = aggregateOutcomes(fleet(30, { stakes, needs_them: needs, rung: at as Rung, welcome: 10 }));
        expect(p.table[stakes][needs], `${stakes}/${needs}`).toBeLessThanOrEqual(Math.max(at, 3));
        expect(p.table[stakes][needs], `${stakes}/${needs}`).toBe(at);
      }
    });
    it('a table is never proposed with a cell above rung 3 that was not already there', () => {
      const reports: OutcomeReport[][] = Array.from({ length: 40 }, () => (['trivial', 'routine', 'matters', 'serious', 'critical'] as Stakes[]).flatMap((stakes) =>
        (['no', 'fyi', 'their_call', 'only_they_can'] as NeedsThem[]).map((needs_them) => row({ stakes, needs_them, rung: DEFAULT_TABLE[stakes][needs_them], welcome: 10 }))));
      const p = aggregateOutcomes(reports);
      for (const s of Object.keys(p.table) as Stakes[]) for (const n of Object.keys(p.table[s]) as NeedsThem[]) expect(p.table[s][n]).toBeLessThanOrEqual(Math.max(DEFAULT_TABLE[s][n], 3));
    });
    it('rung 4 cells can only come down, never up', () => {
      expect(cell('serious', 'only_they_can')).toBe(4);
      expect(aggregateOutcomes(fleet(30, { stakes: 'serious', needs_them: 'only_they_can', rung: 4, welcome: 10 })).changes).toEqual([]);
      expect(aggregateOutcomes(fleet(30, { stakes: 'serious', needs_them: 'only_they_can', rung: 4, unwelcome: 10 })).table.serious.only_they_can).toBe(3);
    });
  });

  describe('it waits for enough evidence', () => {
    it('too few people, however many outcomes', () => {
      expect(aggregateOutcomes(fleet(19, { unwelcome: 1000 })).changes).toEqual([]);
    });
    it('19 people is not enough and 20 is', () => {
      expect(aggregateOutcomes(fleet(19, { unwelcome: 20 })).changes).toEqual([]);
      expect(aggregateOutcomes(fleet(20, { unwelcome: 20 })).changes).toHaveLength(1);
    });
    it('199 outcomes is not enough and 200 is', () => {
      const withTotal = (n: number) => { const people = 20; const reports = fleet(people, { unwelcome: Math.floor(n / people) }); reports[0]![0]!.unwelcome += n % people; return reports; };
      expect(aggregateOutcomes(withTotal(199)).changes).toEqual([]);
      expect(aggregateOutcomes(withTotal(200)).changes).toHaveLength(1);
    });
    it('one person with a huge report does not count as many people', () => {
      expect(aggregateOutcomes([[row({ unwelcome: 10_000 })], [row({ unwelcome: 10_000 })]]).changes).toEqual([]);
    });
    it('the thresholds can be changed', () => {
      expect(aggregateOutcomes(fleet(3, { unwelcome: 2 }), DEFAULT_TABLE, { min_n: 5, min_people: 3 }).changes).toHaveLength(1);
      expect(aggregateOutcomes(fleet(3, { unwelcome: 2 }), DEFAULT_TABLE, { min_n: 7, min_people: 3 }).changes).toEqual([]);
      expect(aggregateOutcomes(fleet(3, { unwelcome: 2 }), DEFAULT_TABLE, { min_n: 5, min_people: 4 }).changes).toEqual([]);
    });
    it('a middling cell (neither mostly bad nor mostly good) stays', () => {
      expect(aggregateOutcomes(fleet(25, { welcome: 6, unwelcome: 2, ignored: 2 })).changes).toEqual([]);
    });
  });

  describe('one rung at most', () => {
    it('only outcomes at the rung the table has now count, so a move cannot chain', () => {
      // 25 people report heavily at rung 2 for a rung 3 cell: that is not evidence about rung 3.
      const p = aggregateOutcomes(fleet(25, { rung: 2, unwelcome: 10 }));
      expect(p.changes).toEqual([]);
      expect(p.table.matters.their_call).toBe(3);
    });
    it('a cell moves by exactly one, however bad it is', () => {
      const p = aggregateOutcomes(fleet(40, { unwelcome: 10_000 }));
      expect(p.table.matters.their_call).toBe(2);
      for (const c of p.changes) expect(Math.abs(c.to - c.from)).toBe(1);
    });
    it('proposes changes to several cells at once, each by one', () => {
      const reports = Array.from({ length: 25 }, () => [row({ unwelcome: 10 }), row({ stakes: 'routine', needs_them: 'their_call', rung: 2, welcome: 10 }), row({ stakes: 'critical', needs_them: 'fyi', rung: 3, unwelcome: 10 })]);
      const p = aggregateOutcomes(reports);
      expect(p.changes.map((c) => `${c.stakes}/${c.needs_them}:${c.from}>${c.to}`).sort()).toEqual(['critical/fyi:3>2', 'matters/their_call:3>2', 'routine/their_call:2>3']);
    });
  });

  describe('the proposal', () => {
    it('does not change the table it was given', () => {
      const before = JSON.stringify(DEFAULT_TABLE);
      aggregateOutcomes(fleet(25, { unwelcome: 10 }));
      expect(JSON.stringify(DEFAULT_TABLE)).toBe(before);
    });
    it('builds on a table the fleet already moved', () => {
      const current = { ...DEFAULT_TABLE, matters: { ...DEFAULT_TABLE.matters, their_call: 2 as Rung } };
      const p = aggregateOutcomes(fleet(25, { rung: 2, unwelcome: 10 }), current);
      expect(p.table.matters.their_call).toBe(1);
      expect(p.changes[0]).toMatchObject({ from: 2, to: 1 });
    });
    it('every change has a plain reason with a percentage and the count behind it', () => {
      const p = aggregateOutcomes(fleet(25, { unwelcome: 10 }));
      expect(p.changes[0]!.why).toBe('100% were ignored or rejected.');
      expect(p.changes[0]!.n).toBe(250);
      expect(p.changes[0]!.why).not.toMatch(/[!—–]/);
    });
    it('never reaches rung 5', () => {
      const reports = Array.from({ length: 50 }, () => (['trivial', 'routine', 'matters', 'serious', 'critical'] as Stakes[]).flatMap((stakes) =>
        (['no', 'fyi', 'their_call', 'only_they_can'] as NeedsThem[]).map((needs_them) => row({ stakes, needs_them, rung: DEFAULT_TABLE[stakes][needs_them], welcome: 100 }))));
      const p = aggregateOutcomes(reports);
      for (const s of Object.keys(p.table) as Stakes[]) for (const n of Object.keys(p.table[s]) as NeedsThem[]) expect(p.table[s][n]).toBeLessThan(5);
    });
  });
});
