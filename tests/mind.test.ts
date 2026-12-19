import { beforeEach, describe, expect, it } from 'vitest';
import {
  compile, createMind, isJodys, metaOf, resetIds, sameBoard, textOf, applyOps,
  type Decision, type Insight, type MindConfig, type ModelPort, type ModelReply, type ModelRequest, type Move, type Signal,
} from '../src/index.js';
import { createScriptedModel, createSimHost, type SimHost, type SimHostOptions } from '../src/sim/host.js';
import { DAY, HOUR, MIN, PEOPLE, SELF, T0, TZ, event, item, la, mailSignal, mv, words, principal } from './helpers.js';

const cfg: MindConfig = { principal, tz: TZ };

beforeEach(() => resetIds());

function world(o: Partial<SimHostOptions> = {}, c: Partial<MindConfig> = {}) {
  const host = createSimHost({ now: T0, self: SELF, people: PEOPLE, ...o });
  const mind = createMind(host.ports, { ...cfg, ...c });
  return { host, mind };
}
const jodyItems = (h: SimHost) => Object.values(h.board().items).filter(isJodys);
const boardText = (h: SimHost) => JSON.stringify(h.board().items);

const ASK = { subject: 'Renewal terms', snippet: 'Can you confirm the renewal terms by 3pm?' };
const customerAsk = (id = 's1', over: Parameters<typeof mailSignal>[0] = {}) => mailSignal({ ...ASK, thread_id: `t_${id}`, id: `m_${id}`, ...over }, id);

const insight = (over: Partial<Insight> = {}): Signal => ({
  kind: 'insight', id: 'i1', at: T0,
  insight: { detector: 'waiting_on_you', key: 'waiting:t7', line: 'Rachel has waited two days.', sources: [{ kind: 'mail', id: 't7', label: 'Rachel, Mon 9:14' }], sure: 'sure', stakes: 'matters', needs_them: 'only_they_can', model: 'none', ...over },
});

// A model that scripts answers per tag and records every request.
const verdictJson = (over: Record<string, unknown> = {}) => ({ situation: 'A customer asks for terms.', stakes: 'matters', needs_them: 'only_they_can', deadline: null, sure: 'sure', action: 'stage', intent_kind: 'place', intent_anchor: 'new', reason: 'Asked directly.', ...over });
const draftJson = (over: Record<string, unknown> = {}) => ({ kind: 'place', anchor: 'zone:now', text: 'Rachel needs the renewal terms by 3pm.', why: 'She asked directly.', private: false, question: '', options: [], title: '', result: '', data_json: '', body_md: '', ...over });

describe('said once', () => {
  it('the same finding twice gives one item on the board', async () => {
    const { host, mind } = world();
    const first = await mind.ingest(insight());
    const second = await mind.ingest({ ...insight(), id: 'i2' });
    expect(first.outcome).toBe('delivered');
    expect(second.outcome).toBe('known');
    expect(second.steps.map((s) => s.step)).toContain('already_knows');
    expect(jodyItems(host)).toHaveLength(1);
    expect(host.txns).toHaveLength(1);
  });
  it('is one case with one thing said', async () => {
    const { mind } = world();
    await mind.ingest(insight());
    await mind.ingest({ ...insight(), id: 'i2' });
    expect(mind.cases.open()).toHaveLength(1);
    expect(mind.cases.open()[0]!.said).toHaveLength(1);
  });
  it('the same words about the same thread from a second finding are also said once', async () => {
    const { host, mind } = world();
    await mind.ingest(insight());
    await mind.ingest(insight({ key: 'waiting:other', sources: [{ kind: 'mail', id: 't7', label: 'Rachel, Mon 9:14' }] , line: 'Rachel has waited two days.' }) as unknown as Signal);
    expect(jodyItems(host)).toHaveLength(1);
  });
  it('a different fact on the same case is said, as a note on the first item, not a second card', async () => {
    const { host, mind } = world();
    await mind.ingest(insight());
    const d = await mind.ingest({ ...insight({ line: 'Marcus asked for the same file.' }), id: 'i3' });
    expect(d.outcome).toBe('delivered');
    const top = jodyItems(host).filter((i) => !i.parent);
    expect(top).toHaveLength(1);
    expect(jodyItems(host).filter((i) => i.parent?.id === top[0]!.id)).toHaveLength(1);
    expect(d.corrections.map((c) => c.rule)).toContain('M3');
  });
  it('counts the repeat as something it already knew', async () => {
    const { mind } = world();
    await mind.ingest(insight());
    await mind.ingest({ ...insight(), id: 'i2' });
    expect(mind.summary()).toMatchObject({ came_in: 2, already_knew: 1 });
  });
});

describe('the trace never receives message text', () => {
  const SUBJECT = 'ZEBRAQUARTZ4471 renewal', SNIPPET = 'MARMOT9921 wire $88,123 to account', BODY = 'WALRUS5530 confidential body text';
  const secrets = [SUBJECT, SNIPPET, BODY, 'ZEBRA', 'MARMOT', 'WALRUS', '88,123'];
  const check = (host: SimHost) => {
    expect(host.traces.length).toBeGreaterThan(0);
    const all = JSON.stringify(host.traces);
    for (const s of secrets) expect(all, s).not.toContain(s);
    for (const t of host.traces) {
      expect(Object.keys(t).sort()).toEqual(['at', 'detail', 'step']);
      expect(typeof t.step).toBe('string');
    }
  };

  it('with no model, through every outcome', async () => {
    const { host, mind } = world({ threads: [{ thread_id: 't_known', subject: SUBJECT, participants: ['rachel@redwood.com', SELF], read: true, first_at: T0 - HOUR, last_at: T0, last_from: SELF, to_self: false, message_count: 2, self_replied_at: T0 + 1, other_replies: [] }] });
    const msg = { subject: SUBJECT, snippet: SNIPPET, body: BODY };
    await mind.ingest(mailSignal({ ...msg, list_unsubscribe: true, from: { email: 'news@substack.com' }, thread_id: 'tn' }, 'a'));
    await mind.ingest(mailSignal({ ...msg, thread_id: 't_known' }, 'b'));
    await mind.ingest(mailSignal({ ...msg, thread_id: 't3' }, 'c'));
    await mind.ingest(mailSignal({ ...msg, thread_id: 't4', from: { email: 'dana@lumengrid.com' } }, 'd'));
    await mind.ingest(mailSignal({ ...msg, thread_id: 't5', from: { email: 'x@unknown.io' } }, 'e'));
    await mind.ingest({ kind: 'ask', id: 'q1', at: T0, text: `What about ${SUBJECT}?` });
    await mind.tick();
    check(host);
  });
  it('with a model that reads the text, and one that fails', async () => {
    const calls: ModelRequest[] = [];
    const script = { 'a:judge': verdictJson(), 'a:write': draftJson({ text: `${SUBJECT} is due` }) };
    const { host, mind } = world({ model: createScriptedModel(script, { calls }) });
    await mind.ingest(mailSignal({ subject: SUBJECT, snippet: SNIPPET, body: BODY }, 'a'));
    await mind.ingest(mailSignal({ subject: SUBJECT, snippet: SNIPPET, body: BODY, thread_id: 'tz' }, 'z'));
    // The model did read the text; the trace did not.
    expect(calls.some((c) => c.messages[0]!.content.includes('ZEBRA'))).toBe(true);
    check(host);
  });
  it('a model that throws an error whose message carries the text', async () => {
    const boom: ModelPort = { async complete(): Promise<ModelReply> { throw new Error(`failed on ${SUBJECT} ${SNIPPET}`); } };
    const { host, mind } = world({ model: boom });
    const d = await mind.ingest(mailSignal({ subject: SUBJECT, snippet: SNIPPET, body: BODY }, 'a'));
    check(host);
    // The error's own message never enters the record of the decision.
    expect(JSON.stringify(d.steps)).not.toContain('failed on');
    expect(d.steps.find((x) => x.step === 'model')!.detail).toContain('(Error)');
  });
  it('trace events are only step names and ids', async () => {
    const { host, mind } = world();
    await mind.ingest(customerAsk());
    for (const t of host.traces) for (const v of Object.values(t.detail)) expect(typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean').toBe(true);
  });
});

describe('a model that fails falls back to the code judge', () => {
  it('a model that throws: the code judge reads it, a code line goes on the board', async () => {
    const boom: ModelPort = { async complete(): Promise<ModelReply> { const e = new Error('upstream exploded'); e.name = 'UpstreamError'; throw e; } };
    const { host, mind } = world({ model: boom });
    const d = await mind.ingest(customerAsk());
    expect(d.judged_by).toBe('rules');
    expect(d.outcome).toBe('delivered');
    expect(d.model_calls).toEqual([]);
    expect(jodyItems(host)).toHaveLength(1);
    expect(textOf(jodyItems(host)[0]!)).toBe('Rachel is waiting on you: Renewal terms');
  });
  it('the failure is noted by name only, never by message', async () => {
    const boom: ModelPort = { async complete(): Promise<ModelReply> { const e = new Error('upstream exploded with Redwood data'); e.name = 'UpstreamError'; throw e; } };
    const { mind } = world({ model: boom });
    const d = await mind.ingest(customerAsk());
    const note = d.steps.find((s) => s.step === 'model')!;
    expect(note.detail).toContain('UpstreamError');
    expect(JSON.stringify(d.steps)).not.toContain('exploded');
    expect(JSON.stringify(d.steps)).not.toContain('Redwood data');
  });
  it('a model with no script for the call is the same as a failure', async () => {
    const { mind } = world({ model: createScriptedModel({}) });
    const d = await mind.ingest(customerAsk());
    expect(d.judged_by).toBe('rules');
    expect(d.outcome).toBe('delivered');
  });
  it('a judge that returns something that is not a verdict falls back to the code judge', async () => {
    const { mind } = world({ model: createScriptedModel({ 's1:judge': { hello: 'world' }, 's1:write': draftJson() }) });
    const d = await mind.ingest(customerAsk());
    expect(d.judged_by).toBe('rules');
    expect(d.steps.some((s) => s.step === 'judge' && /did not return a verdict/.test(s.detail))).toBe(true);
  });
  it('a writer that fails after a good judge still lands a code line', async () => {
    const { host, mind } = world({ model: createScriptedModel({ 's1:judge': verdictJson() }) });
    const d = await mind.ingest(customerAsk());
    expect(d.judged_by).toBe('model');
    expect(d.outcome).toBe('delivered');
    expect(textOf(jodyItems(host)[0]!)).toBe('Rachel is waiting on you: Renewal terms');
  });
  it('a working model is used for the judgment and the words, and the calls are counted', async () => {
    const calls: ModelRequest[] = [];
    const { host, mind } = world({ model: createScriptedModel({ 's1:judge': verdictJson(), 's1:write': draftJson() }, { calls }) });
    const d = await mind.ingest(customerAsk());
    expect(d.judged_by).toBe('model');
    expect(calls.map((c) => c.lane)).toEqual(['judge', 'writer']);
    expect(d.model_calls).toHaveLength(2);
    expect(textOf(jodyItems(host)[0]!)).toBe('Rachel needs the renewal terms by 3pm.');
    expect(mind.summary().model_calls).toBe(2);
  });
  it('noise never reaches the model', async () => {
    const calls: ModelRequest[] = [];
    const { mind } = world({ model: createScriptedModel({}, { calls }) });
    const d = await mind.ingest(mailSignal({ list_unsubscribe: true, from: { email: 'news@substack.com' } }, 'n1'));
    expect(d.outcome).toBe('noise');
    expect(calls).toEqual([]);
  });
  it('a detector finding that code built is not sent to a model to be judged', async () => {
    const calls: ModelRequest[] = [];
    const { mind } = world({ model: createScriptedModel({}, { calls }) });
    await mind.ingest(insight());
    expect(calls).toEqual([]);
  });
});

describe('a writer that invents a figure never reaches the board', () => {
  const bad = draftJson({ text: 'Rachel wants $999,000 by 3pm.' });
  const good = draftJson({ text: 'Rachel needs the renewal terms by 3pm.' });

  it('is repaired: written again without the figure', async () => {
    const calls: ModelRequest[] = [];
    const { host, mind } = world({ model: createScriptedModel({ 's1:judge': verdictJson(), 's1:write': bad, 's1:write:repair': good }, { calls }) });
    const d = await mind.ingest(customerAsk());
    expect(d.outcome).toBe('delivered');
    expect(textOf(jodyItems(host)[0]!)).toBe('Rachel needs the renewal terms by 3pm.');
    expect(boardText(host)).not.toContain('999');
    expect(d.corrections.some((c) => c.rule === 'M6' && c.to === 'blocked')).toBe(true);
    expect(d.steps.map((s) => s.step)).toContain('repair');
    // The repair call names the offending token.
    expect(calls.filter((c) => c.tag === 's1:write:repair')).toHaveLength(1);
    expect(calls.find((c) => c.tag === 's1:write:repair')!.messages[0]!.content).toContain('$999,000');
  });
  it('is replaced by the code line when the repair cannot be made', async () => {
    const { host, mind } = world({ model: createScriptedModel({ 's1:judge': verdictJson(), 's1:write': bad }) });
    const d = await mind.ingest(customerAsk());
    expect(d.outcome).toBe('delivered');
    expect(textOf(jodyItems(host)[0]!)).toBe('Rachel is waiting on you: Renewal terms');
    expect(boardText(host)).not.toContain('999');
  });
  it('is replaced by the code line when the repair is wrong too', async () => {
    const { host, mind } = world({ model: createScriptedModel({ 's1:judge': verdictJson(), 's1:write': bad, 's1:write:repair': draftJson({ text: 'Rachel wants $555,000.' }) }) });
    const d = await mind.ingest(customerAsk());
    expect(d.outcome).toBe('delivered');
    expect(boardText(host)).not.toMatch(/999|555/);
    expect(textOf(jodyItems(host)[0]!)).toBe('Rachel is waiting on you: Renewal terms');
    expect(d.corrections.filter((c) => c.rule === 'M6')).toHaveLength(2);
  });
  it('a wrong time, a wrong name and a wrong day never reach the board either', async () => {
    for (const text of ['Rachel needs it by 5pm.', 'Zephyr needs the renewal terms.', 'Rachel needs it on Thursday.']) {
      resetIds();
      const { host, mind } = world({ model: createScriptedModel({ 's1:judge': verdictJson(), 's1:write': draftJson({ text }) }) });
      await mind.ingest(customerAsk());
      const shown = jodyItems(host).map((i) => textOf(i)).join(' | ');
      expect(shown, text).not.toMatch(/5pm|Zephyr|Thursday/);
    }
  });
  it('the ungrounded writer output is not kept anywhere in the decision either', async () => {
    const { mind } = world({ model: createScriptedModel({ 's1:judge': verdictJson(), 's1:write': bad }) });
    const d = await mind.ingest(customerAsk());
    expect(JSON.stringify(d.moves)).not.toContain('999');
  });
  it('a grounded figure that is in the mail is allowed through', async () => {
    const { host, mind } = world({ model: createScriptedModel({ 's1:judge': verdictJson(), 's1:write': draftJson({ text: 'Renewal is $420k, due by 3pm.' }) }) });
    await mind.ingest(customerAsk('s1', { snippet: 'The renewal is $420,000. Can you confirm by 3pm?' }));
    expect(textOf(jodyItems(host)[0]!)).toBe('Renewal is $420k, due by 3pm.');
  });
  it('when they ask directly and the answer cannot be grounded, Jody says so plainly instead of making it up', async () => {
    const { host, mind } = world({ model: createScriptedModel({ 'q1:write': draftJson({ kind: 'say', text: 'The total is $777,000.' }), 'q1:write:repair': draftJson({ kind: 'say', text: 'It is $888,000.' }) }) });
    const d = await mind.ingest({ kind: 'ask', id: 'q1', at: T0, text: 'What is the total?' });
    expect(boardText(host)).not.toMatch(/777|888/);
    expect(JSON.stringify(d.moves)).not.toMatch(/777|888/);
    expect(d.moves.at(-1)?.words?.text).toBe('I could not do that from what I can see.');
    expect(d.outcome).toBe('answered');
  });
});

describe('undo', () => {
  it('restores the board exactly', async () => {
    const { host, mind } = world({ items: [item('u1', { text: 'Review pricing' })] });
    const before = host.board();
    const d = await mind.ingest(customerAsk());
    expect(d.outcome).toBe('delivered');
    expect(sameBoard(host.board(), before)).toBe(false);
    expect(mind.undo(d.moves[0]!.id)).toBe(true);
    expect(sameBoard(host.board(), before)).toBe(true);
  });
  it('can be done once only', async () => {
    const { mind } = world();
    const d = await mind.ingest(customerAsk());
    expect(mind.undo(d.moves[0]!.id)).toBe(true);
    expect(mind.undo(d.moves[0]!.id)).toBe(false);
  });
  it('an unknown move is not undone', () => expect(world().mind.undo('mv_nope')).toBe(false));
  it('is recorded in the journal, with when', async () => {
    const { host, mind } = world();
    const d = await mind.ingest(customerAsk());
    host.clock.advance(5 * MIN);
    mind.undo(d.moves[0]!.id);
    expect(mind.journal.get(d.moves[0]!.id)).toMatchObject({ undone_at: T0 + 5 * MIN, kind: 'place' });
  });
  it('does not fail when the person already removed the item', async () => {
    const { host, mind } = world();
    const d = await mind.ingest(customerAsk());
    const made = jodyItems(host)[0]!;
    host.userApply([{ op: 'remove', id: made.id }]);
    expect(mind.undo(d.moves[0]!.id)).toBe(true);
    expect(Object.keys(host.board().items)).toEqual([]);
  });
  it('leaves what the person changed since alone', async () => {
    const { host, mind } = world({ items: [item('u1')] });
    const d = await mind.ingest(customerAsk());
    host.userApply([{ op: 'patch', id: 'u1', set: { x: 777 } }]);
    mind.undo(d.moves[0]!.id);
    expect(host.board().items.u1!.x).toBe(777);
  });
  it('teaches Jody to be quiet on that matter for a week', async () => {
    const { host, mind } = world();
    const d = await mind.ingest(customerAsk('s1', { thread_id: 't1' }));
    mind.undo(d.moves[0]!.id);
    host.clock.advance(HOUR);
    const again = await mind.ingest(customerAsk('s2', { thread_id: 't1', at: T0 + HOUR, id: 'm2' }));
    expect(again.outcome).toBe('quiet');
    expect(jodyItems(host)).toHaveLength(0);
    expect(mind.ledgers.outcomes().map((o) => o.outcome)).toEqual(['undone']);
  });
  it('the undo is an agent transaction, never the person\'s own undo', async () => {
    const { host, mind } = world();
    const d = await mind.ingest(customerAsk());
    mind.undo(d.moves[0]!.id);
    expect(host.txns.every((t) => t.source === 'agent')).toBe(true);
    expect(host.txns.at(-1)!.label).toMatch(/^Undo:/);
  });
});

describe('forget', () => {
  it('deletes everything derived from Google, and keeps what is only Jody\'s', async () => {
    const { host, mind } = world();
    const d = await mind.ingest(customerAsk());
    expect(mind.cases.open()).toHaveLength(1);
    expect(mind.journal.list()).toHaveLength(1);
    const n = mind.forget('google');
    expect(n).toBeGreaterThanOrEqual(2);
    expect(mind.cases.open()).toEqual([]);
    expect(mind.journal.list()).toEqual([]);
    expect(mind.journal.get(d.moves[0]!.id)).toBeUndefined();
    expect(host.ports.store.list('case')).toEqual([]);
    expect(host.ports.store.list('journal')).toEqual([]);
    // Counters hold only counts, so they stay.
    expect(mind.ledgers.counters(T0).came_in).toBe(1);
  });
  it('deletes held moves that came from mail', async () => {
    const { mind } = world();
    await mind.ingest(mailSignal({ ...ASK, from: { email: 'dana@lumengrid.com' } }, 's1'));
    expect(mind.held().length).toBe(1);
    mind.forget('google');
    expect(mind.held()).toEqual([]);
  });
  it('another source is untouched, and forgetting twice finds nothing', async () => {
    const { mind } = world();
    await mind.ingest(customerAsk());
    expect(mind.forget('slack')).toBe(0);
    expect(mind.cases.open()).toHaveLength(1);
    expect(mind.forget('google')).toBeGreaterThan(0);
    expect(mind.forget('google')).toBe(0);
  });
  it('keeps the items already on the board: the board is the person\'s own', async () => {
    const { host, mind } = world();
    await mind.ingest(customerAsk());
    mind.forget('google');
    expect(jodyItems(host)).toHaveLength(1);
  });
  it('a case forgotten is not remembered: the same thread starts fresh', async () => {
    const { mind } = world();
    await mind.ingest(customerAsk('s1', { thread_id: 't1' }));
    mind.forget('google');
    await mind.ingest(customerAsk('s2', { thread_id: 't1' }));
    expect(mind.cases.open()).toHaveLength(1);
    expect(mind.cases.open()[0]!.signals).toBe(1);
  });
});

describe('summary', () => {
  it('starts at zero', () => {
    expect(world().mind.summary()).toEqual({ came_in: 0, filtered: 0, already_knew: 0, quiet: 0, waiting: 0, reached: 0, on_board_quietly: 0, handled_while_waiting: 0, nudges: 0, model_calls: 0, cost_usd: 0 });
  });
  it('counts what came in and where each thing ended', async () => {
    const { mind } = world({ threads: [{ thread_id: 't_replied', subject: 'Terms', participants: ['rachel@redwood.com', SELF], read: true, first_at: T0 - HOUR, last_at: T0, last_from: SELF, to_self: false, message_count: 2, self_replied_at: T0 + 1, other_replies: [] }] });
    await mind.ingest(mailSignal({ list_unsubscribe: true, from: { email: 'news@substack.com' }, thread_id: 'tn' }, 'noise'));            // filtered
    await mind.ingest(mailSignal({ ...ASK, thread_id: 't_replied' }, 'known'));                                                            // already knew
    await mind.ingest(customerAsk('reach'));                                                                                                // reached
    await mind.ingest(mailSignal({ ...ASK, thread_id: 'tq', from: { email: 'x@unknown.io' } }, 'quiet'));                                  // quiet
    await mind.ingest(mailSignal({ ...ASK, thread_id: 'th', from: { email: 'dana@lumengrid.com' } }, 'held'));                             // waiting for the brief
    expect(mind.summary()).toEqual({ came_in: 5, filtered: 1, already_knew: 1, quiet: 1, waiting: 1, reached: 1, on_board_quietly: 0, handled_while_waiting: 0, nudges: 0, model_calls: 0, cost_usd: 0 });
  });
  it('counts a quiet landing as ambient, not as reaching them', async () => {
    const { mind } = world();
    await mind.ingest(mailSignal({ subject: 'FYI', snippet: 'The deck is final.', from: { email: 'dana@lumengrid.com' }, to: ['sam@lumengrid.com'], cc: [SELF] }, 's1'));
    expect(mind.summary()).toMatchObject({ came_in: 1, reached: 0, on_board_quietly: 1 });
  });
  it('counts a rung 4 as a nudge', async () => {
    const { host, mind } = world();
    await mind.ingest(mailSignal({ from: { email: 'marcus@lumengrid.com' }, subject: 'Board numbers', snippet: 'Can you send the board deck within the hour? This is a blocker.' }, 's1'));
    expect(mind.summary().nudges).toBe(1);
    expect(host.txns.length).toBeGreaterThan(0);
  });
  it('adds up the model calls and what they cost', async () => {
    const priced: ModelPort = {
      async complete(req: ModelRequest): Promise<ModelReply> {
        const json = req.lane === 'writer' ? draftJson() : verdictJson();
        return { text: JSON.stringify(json), json, model: 'fake', usage: { in: 10, out: 5, cached: 0, cost_usd: 0.002 }, ms: 1 };
      },
    };
    const { mind } = world({ model: priced });
    await mind.ingest(customerAsk());
    expect(mind.summary()).toMatchObject({ model_calls: 2 });
    expect(mind.summary().cost_usd).toBeCloseTo(0.004, 10);
  });
  it('counts only today: a new day starts again', async () => {
    const { host, mind } = world();
    await mind.ingest(customerAsk());
    host.clock.set(la(2026, 12, 16, 10));
    expect(mind.summary().came_in).toBe(0);
  });
});

describe('held moves and the brief', () => {
  it('a quiet matter is held for the next brief and lands with one line pointing to it', async () => {
    const { host, mind } = world();
    const d = await mind.ingest(mailSignal({ ...ASK, from: { email: 'dana@lumengrid.com' } }, 's1'));
    expect(d.outcome).toBe('held');
    expect(jodyItems(host)).toHaveLength(0);
    const [h] = mind.held();
    expect(h!.deliver_at).toBe(la(2026, 12, 16, 7, 30));
    host.clock.set(la(2026, 12, 16, 7, 31));
    host.attention.last_seen_at = host.clock.now();
    const out = await mind.tick();
    expect(out.map((x) => x.outcome)).toEqual(['delivered', 'delivered']);
    expect(jodyItems(host)).toHaveLength(1);
    expect(mind.held()).toEqual([]);
    expect(out.at(-1)!.moves[0]!.words!.text).toBe('One thing came in overnight. It is on your board.');
  });
  it('a held move is dropped when the matter was handled while it waited', async () => {
    const { host, mind } = world({ threads: [] });
    const d = await mind.ingest(mailSignal({ ...ASK, thread_id: 'th', from: { email: 'dana@lumengrid.com' } }, 's1'));
    expect(d.outcome).toBe('held');
    mind.cases.close(d.case_id!);
    host.clock.set(la(2026, 12, 16, 7, 31));
    const out = await mind.tick();
    expect(out.map((x) => x.outcome)).toEqual(['known']);
    expect(jodyItems(host)).toHaveLength(0);
    expect(mind.summary().handled_while_waiting).toBe(1);
  });
  it('a private move waits while a meeting tab is in front', async () => {
    const { host, mind } = world({ attention: { meeting_tab_in_front: true } });
    const model = createScriptedModel({ 's1:judge': verdictJson(), 's1:write': draftJson({ text: 'Rachel is leaving Redwood.', private: true }) });
    host.setModel(model);
    const d = await mind.ingest(customerAsk('s1', { snippet: 'I am leaving Redwood soon, can you confirm by 3pm?' }));
    expect(d.outcome).toBe('held');
    expect(jodyItems(host)).toHaveLength(0);
    host.attention.meeting_tab_in_front = false;
    host.clock.advance(HOUR);
    const out = await mind.tick();
    expect(out.some((x) => x.outcome === 'delivered')).toBe(true);
    expect(jodyItems(host).some((i) => metaOf(i)?.private)).toBe(true);
  });
});

describe('the rest of the pipeline', () => {
  it('a mail the person already answered closes the case and takes down what Jody put up', async () => {
    const host = createSimHost({ now: T0, self: SELF, people: PEOPLE, threads: [{ thread_id: 't_s1', subject: 'Renewal terms', participants: ['rachel@redwood.com', SELF], read: true, first_at: T0 - HOUR, last_at: T0, last_from: 'rachel@redwood.com', to_self: true, message_count: 1, self_replied_at: null, other_replies: [] }] });
    const mind = createMind(host.ports, cfg);
    const d = await mind.ingest(customerAsk());
    expect(d.outcome).toBe('delivered');
    host.threads.get('t_s1')!.self_replied_at = T0 + 5 * MIN;
    host.clock.advance(10 * MIN);
    const next = await mind.ingest(customerAsk('s2', { thread_id: 't_s1', at: T0 + 2 * MIN, id: 'm2' }));
    expect(next.outcome).toBe('known');
    expect(mind.cases.open()).toEqual([]);
    // First pass fades the item, the second removes it.
    expect(jodyItems(host).every((i) => (i.data as { faded?: boolean }).faded)).toBe(true);
  });
  it('a meeting cancelled takes its prep with it', async () => {
    const e = event('e1', T0 + 2 * HOUR, T0 + 3 * HOUR, { title: 'Redwood renewal call', attendees: [{ email: SELF, self: true, response: 'needsAction' }, { email: 'rachel@redwood.com', response: 'accepted', organizer: true }] });
    const { host, mind } = world({ events: [e] });
    // Something Jody said about the meeting (a finding with the event as its source) puts an item on the board.
    const made = await mind.ingest(insight({ key: 'prep:e1', line: 'Redwood renewal call needs prep.', sources: [{ kind: 'calendar', id: 'e1', label: 'Redwood renewal call' }] }));
    expect(made.outcome).toBe('delivered');
    const gone = await mind.ingest({ kind: 'calendar', id: 'c2', at: T0 + MIN, change: 'cancelled', event: { ...e, cancelled: true } });
    expect(gone.outcome).toBe('delivered');
    expect(gone.steps.some((s) => s.step === 'retire')).toBe(true);
    expect(mind.cases.open()).toEqual([]);
    expect(jodyItems(host).every((i) => (i.data as { faded?: boolean }).faded)).toBe(true);
  });
  it('asking with no model is answered plainly', async () => {
    const { host, mind } = world();
    const d = await mind.ask('What is on my plate?');
    expect(d.outcome).toBe('answered');
    expect(d.moves[0]).toMatchObject({ kind: 'say', instructed: true, words: { text: 'No model is connected, so this has to wait.' } });
    expect(host.txns).toHaveLength(0);
  });
  it('asking with a model puts the answer on the board', async () => {
    const { host, mind } = world({ items: [item('u1', { text: 'Review pricing' })] });
    host.setModel(createScriptedModel({ 'q1:write': draftJson({ kind: 'note', anchor: 'u1', text: 'Pricing review is on your list.' }) }));
    const d = await mind.ingest({ kind: 'ask', id: 'q1', at: T0, text: 'Anything on pricing?', item: 'u1' });
    expect(d.outcome).toBe('answered');
    expect(d.moves[0]).toMatchObject({ kind: 'note', instructed: true });
    expect(jodyItems(host)[0]!.parent?.id).toBe('u1');
  });
  it('handing an item to Jody is an instruction', async () => {
    const { mind } = world({ items: [item('u1', { text: 'Review pricing' })] });
    const d = await mind.ingest({ kind: 'board', id: 'b1', at: T0, signal: { kind: 'handed_to_jody', at: T0, item: 'u1', jodys: false } });
    // The gesture is recorded, then answered as if they had typed: it is never scored.
    expect(mind.decisions().map((x) => x.outcome)).toEqual(['learned', 'answered']);
    expect(d.signal_kind).toBe('ask');
    expect(d.moves[0]!.instructed).toBe(true);
  });
  it('reacts once to a settled note, and not again to the same item', async () => {
    const { host, mind } = world({ items: [item('n1', { text: 'Review pricing Thursday 3pm' })] }, { settle_ms: 1000 });
    await mind.ingest({ kind: 'board', id: 'b1', at: T0, signal: { kind: 'created', at: T0, item: 'n1', jodys: false } });
    expect(await mind.tick()).toEqual([]);
    host.clock.advance(2000);
    const out = await mind.tick();
    expect(out).toHaveLength(1);
    expect(out[0]!.outcome).toBe('delivered');
    await mind.ingest({ kind: 'board', id: 'b2', at: T0 + 3000, signal: { kind: 'edited', at: T0 + 3000, item: 'n1', jodys: false } });
    host.clock.advance(2000);
    expect(await mind.tick()).toEqual([]);
  });
  it('reacts to at most three notes a day', async () => {
    const times = ['Thursday 10:15am', 'Friday 11:20am', 'Wednesday 1:45pm', 'Monday 9:50am'];
    const items = ['a', 'b', 'c', 'd'].map((id, i) => item(id, { x: 100 + i * 200, y: 100, text: `Review pricing ${times[i]}` }));
    const { host, mind } = world({ items }, { settle_ms: 0 });
    for (const it of items) await mind.ingest({ kind: 'board', id: `b_${it.id}`, at: T0, signal: { kind: 'created', at: T0, item: it.id, jodys: false } });
    host.clock.advance(1000);
    const out = await mind.tick();
    expect(out.map((d) => d.outcome)).toEqual(['delivered', 'delivered', 'delivered', 'quiet']);
  });
  it('a gesture on one of Jody\'s items is learned from, not judged', async () => {
    const { mind } = world();
    const d = await mind.ingest(customerAsk());
    const made = d.moves[0]!;
    const g = await mind.ingest({ kind: 'board', id: 'b9', at: T0 + MIN, signal: { kind: 'kept', at: T0 + MIN, item: 'whatever', jodys: true, detail: { move: made.id } } });
    expect(g.outcome).toBe('learned');
    expect(mind.ledgers.outcomes().map((o) => o.outcome)).toEqual(['kept']);
    expect(mind.ledgers.outcomes()[0]).toMatchObject({ case_kind: 'mail.customer', stakes: 'matters', needs_them: 'only_they_can' });
  });
  it('removing a card of Jody\'s quiets that matter for a week', async () => {
    const { host, mind } = world();
    const d = await mind.ingest(customerAsk('s1', { thread_id: 't1' }));
    const made = jodyItems(host)[0]!;
    await mind.ingest({ kind: 'board', id: 'b9', at: T0 + MIN, signal: { kind: 'removed', at: T0 + MIN, item: made.id, jodys: true, detail: { move: d.moves[0]!.id } } });
    expect(mind.cases.get(d.case_id!)!.quiet_until).toBe(T0 + MIN + 7 * DAY);
  });
  it('accepting a proposal applies its change, declining does not', async () => {
    const { host, mind } = world({ items: [item('u1', { x: 500, y: 200 })] });
    const proposal = mv('propose', { anchor: { item: 'u1' }, payload: { change: [{ op: 'patch', id: 'u1', set: { x: 900 } }], preview: 'arrow', expires_at: T0 + 7 * DAY } }) as Move;
    const c = compile(proposal, host.board(), { now: T0 });
    host.ports.board.apply(c.txn);
    expect(host.board().items.u1!.x).toBe(500);
    expect(mind.resolve(c.created[0]!, true)).toBe(true);
    expect(host.board().items.u1!.x).toBe(900);
    expect(host.board().items[c.created[0]!]).toBeUndefined();
    expect(mind.resolve('nope', true)).toBe(false);
  });
  it('declining a proposal removes the ghost only', async () => {
    const { host, mind } = world({ items: [item('u1', { x: 500, y: 200 })] });
    const c = compile(mv('propose', { anchor: { item: 'u1' }, payload: { change: [{ op: 'patch', id: 'u1', set: { x: 900 } }], preview: 'arrow', expires_at: T0 + DAY } }) as Move, host.board(), { now: T0 });
    host.ports.board.apply(c.txn);
    mind.resolve(c.created[0]!, false);
    expect(host.board().items.u1!.x).toBe(500);
    expect(host.board().items[c.created[0]!]).toBeUndefined();
  });
  it('the action chip on a note tells the host what to run', async () => {
    const { host, mind } = world({ items: [item('n1', { text: 'email Rachel about the renewal' })] });
    const events: unknown[] = [];
    mind.on((e) => { if (e.type === 'action') events.push(e); });
    await mind.ingest(insight({ anchor: { item: 'n1' }, action: { label: 'Draft it', kind: 'draft' }, line: 'I can draft this to Rachel.' }));
    const note = jodyItems(host).find((i) => (i.data as { action?: unknown }).action)!;
    expect(mind.act(note.id)).toBe(true);
    expect(events).toEqual([{ type: 'action', move_id: metaOf(note)!.move, item: 'n1', action: { label: 'Draft it', kind: 'draft' } }]);
    expect(mind.act('n1')).toBe(false);
  });
  it('tells listeners about every decision and every presence script, and stops when unsubscribed', async () => {
    const { mind } = world();
    const seen: string[] = [];
    const off = mind.on((e) => seen.push(e.type));
    await mind.ingest(customerAsk());
    expect(seen).toEqual(['presence', 'decision']);
    off();
    await mind.ingest(customerAsk('s2'));
    expect(seen).toHaveLength(2);
  });
  it('keeps a decision for every signal, with its steps', async () => {
    const { mind } = world();
    await mind.ingest(mailSignal({ list_unsubscribe: true, from: { email: 'news@substack.com' } }, 'n1'));
    await mind.ingest(customerAsk());
    expect(mind.decisions().map((d) => d.outcome)).toEqual(['noise', 'delivered']);
    expect(mind.decisions()[1]!.steps.map((s) => s.step)).toEqual(expect.arrayContaining(['judge', 'rung']));
    expect(mind.decisions()[1]!.ruling!.rung).toBe(3);
  });
  it('every delivered item carries the source of the claim and a reason', async () => {
    const { host, mind } = world();
    await mind.ingest(customerAsk());
    const made = jodyItems(host)[0]!;
    expect(metaOf(made)!.sources![0]).toMatchObject({ kind: 'mail', id: 't_s1' });
    expect(metaOf(made)!.why!.length).toBeGreaterThan(0);
  });
  it('never touches the person\'s own items in the course of a delivery', async () => {
    const { host, mind } = world({ items: [item('u1'), item('u2', { x: 700, y: 400 })] });
    const before = JSON.stringify([host.board().items.u1, host.board().items.u2]);
    await mind.ingest(customerAsk());
    expect(JSON.stringify([host.board().items.u1, host.board().items.u2])).toBe(before);
  });
  it('the situation it builds is the one the gates read', async () => {
    const { mind } = world({ events: [event('m1', T0 - 10 * MIN, T0 + 30 * MIN, { title: 'Board meeting' })] });
    const s = await mind.situation();
    expect(s.calendar.sterile).toBe(true);
    expect(s.next_reachable).toEqual({ at: T0 + 30 * MIN, kind: 'breakpoint' });
  });
  it('a rung 3 matter in a meeting is held until the meeting ends', async () => {
    const { host, mind } = world({ events: [event('m1', T0 - 10 * MIN, T0 + 30 * MIN, { title: 'Pipeline review' })] });
    const d = await mind.ingest(customerAsk());
    expect(d.outcome).toBe('held');
    expect(mind.held()[0]!.deliver_at).toBe(T0 + 30 * MIN);
    host.clock.set(T0 + 31 * MIN);
    const out = await mind.tick();
    expect(out.some((x) => x.outcome === 'delivered')).toBe(true);
    expect(jodyItems(host)).toHaveLength(1);
  });
});

describe('the board stays within its budgets', () => {
  it('never places more than one item for a case, however many findings arrive', async () => {
    const { host, mind } = world();
    for (let i = 0; i < 5; i++) await mind.ingest({ ...insight({ line: `Finding number ${['one', 'two', 'three', 'four', 'five'][i]} here.` }), id: `i${i}` });
    expect(jodyItems(host).filter((x) => !x.parent)).toHaveLength(1);
  });
  it('keeps every transaction on the board an agent transaction', async () => {
    const { host, mind } = world();
    await mind.ingest(customerAsk());
    await mind.ingest(insight({ key: 'k2', line: 'Another fact here.', sources: [{ kind: 'mail', id: 'other', label: 'x' }] }));
    expect(host.txns.length).toBeGreaterThan(0);
    for (const t of host.txns) expect(t.source).toBe('agent');
  });
  it('applying the same ops to a snapshot reproduces the board (the host is faithful)', async () => {
    const { host, mind } = world();
    await mind.ingest(customerAsk());
    const rebuilt = host.txns.reduce((b, t) => applyOps(b, t.ops), createSimHost({ now: T0, self: SELF }).board());
    expect(Object.keys(rebuilt.items).sort()).toEqual(Object.keys(host.board().items).sort());
  });
});

describe('words fit their caps on the board', () => {
  it('a note on the board is 12 words at most and has no em dash, exclamation mark or emoji', async () => {
    const { host, mind } = world();
    await mind.ingest(customerAsk('s1', { subject: 'Renewal terms for the extended support plan and onboarding', snippet: 'Can you confirm?' }));
    for (const it of jodyItems(host)) {
      const t = textOf(it);
      expect(t.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(12);
      expect(t).not.toMatch(/[!—–\u{1F300}-\u{1FAFF}]/u);
    }
  });
});

// Keep the shared helpers in use so a typo in them fails here too.
describe('helpers', () => {
  it('the date helper agrees with the situation', async () => {
    const { mind } = world();
    expect((await mind.situation()).now.local).toBe('2026-12-15 10:00');
    expect(words('a b').form).toBe('line');
  });
});
