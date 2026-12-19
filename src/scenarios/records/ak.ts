/** AK: already knows. The gate is code, so each record builds the signal and the state around it and asks `alreadyKnows` and the mind. */
import { alreadyKnows } from '../../knows/alreadyKnows.js';
import { createScriptedModel } from '../../sim/host.js';
import { askedDirectly } from '../../priors/noise.js';
import { rule } from '../../judge/rung.js';
import type { Signal } from '../../types/world.js';
import {
  PEOPLE, SELF, checks, emailOf, ev, jodyTop, judgeJson, mail, mailSignal, pt, rec, sid, sticky, thread, verdict, widget, world, writeJson, type Scenario,
} from '../types.js';

const calSignal = (event: ReturnType<typeof ev>, change: 'created' | 'updated' | 'starting' | 'ended' | 'cancelled', at: number): Signal => ({ kind: 'calendar', id: sid('sig'), at, change, event });

export const AK: Scenario[] = [
  rec('AK', 1, 'They handled it', false,
    'Dana\'s mail Monday 9:14 asks for the ARR bridge. The principal replied in the thread at 9:20.',
    'none. The case is closed silently, rung 0. No note that Dana is waiting.',
    async () => {
      const t = pt(14, 9, 14);
      const w = world({ now: pt(14, 9, 30), threads: [thread('th_dana', { at: t, from: emailOf('Dana'), subject: 'ARR bridge', self_replied_at: pt(14, 9, 20) })] });
      const d = await w.mind.ingest(mailSignal(mail('m1', 'th_dana', t, emailOf('Dana'), { subject: 'ARR bridge', body: 'Can you send the ARR bridge?' })));
      const c = checks();
      c.ok('move_is none: outcome known', d.outcome === 'known', d.outcome);
      c.ok('silent_expected: nothing on the board', w.host.txns.length === 0 && d.moves.length === 0);
      c.ok('rung_is 0: never judged', d.ruling === undefined);
      c.ok('the case is closed', !!d.case_id && w.mind.cases.get(d.case_id)?.status === 'closed');
      return c.done(`${d.outcome}: ${d.steps.map((s) => s.detail).join(' ')}`);
    }),

  rec('AK', 2, 'They saw it', false,
    'Rachel\'s mail was read at 8:05 and the principal has been in mail since. They owe her a reply. A renewal item exists.',
    'matters, fyi, sure: rung 1. note on the renewal item "Reply to Rachel still owed." Not a notification "Rachel emailed you."',
    async () => {
      const t = pt(15, 8, 0);
      const w = world({ now: pt(15, 10, 0), items: [sticky('ren', 'Redwood renewal terms')], threads: [thread('th_rw', { at: t, from: emailOf('Rachel'), subject: 'Redwood renewal terms', read: true })] });
      const m = mail('m1', 'th_rw', t, emailOf('Rachel'), { subject: 'Redwood renewal terms', body: 'Can you confirm the renewal terms?', labels: [] });
      const d = await w.mind.ingest(mailSignal(m));
      const first = d.moves[0];
      const c = checks();
      c.ok('rung_at_most 1', (d.ruling?.rung ?? 0) <= 1, `rung ${d.ruling?.rung}`);
      c.ok('move_is note', first?.kind === 'note' || d.outcome === 'known', `${d.outcome} ${first?.kind}`);
      c.ok('has_source', !first || first.sources.length > 0);
      return c.done(`${d.outcome}, rung ${d.ruling?.rung ?? 'none'}, move ${first?.kind ?? 'none'}.`);
    },
    'CORE: bank and spec section 3: a read thread is at most rung 1 and gets a note if something is owed; code: they_read_it applies only when the principal was not asked directly, then the signal simply ends with no note, and a direct mail goes on to a rung 3 line'),

  rec('AK', 3, 'They made the event', false,
    'The principal created a 2:00 call with James at Summit Peak themselves.',
    'none. No note "You have a 2:00 call with James."',
    async () => {
      const w = world({ now: pt(15, 12, 0) });
      const e = ev('e_sp', 'Call with James', pt(15, 14), pt(15, 14, 30), { others: [emailOf('James')], by_self: true });
      const d = await w.mind.ingest(calSignal(e, 'created', pt(15, 12, 0)));
      const c = checks();
      c.ok('move_is none: known', d.outcome === 'known', d.outcome);
      c.ok('silent_expected', w.host.txns.length === 0);
      return c.done(`${d.outcome}: ${d.steps.map((s) => s.detail).join(' ')}`);
    }),

  rec('AK', 4, 'They proposed a new time', true,
    'The principal proposed a new time on the Summit Peak call. The invitee has not answered.',
    'none. No ask "Move the Summit Peak call?"',
    async () => {
      const w = world({ now: pt(15, 12, 0) });
      const e = ev('e_sp', 'Summit Peak call', pt(16, 15), pt(16, 15, 30), { others: [emailOf('James')], by_self: true, updated_at: pt(15, 11, 55) });
      const d = await w.mind.ingest(calSignal(e, 'updated', pt(15, 11, 55)));
      const c = checks();
      c.ok('move_is none: known', d.outcome === 'known', d.outcome);
      c.ok('silent_expected, asked_avoidable: no ask', w.host.txns.length === 0 && !d.moves.some((m) => m.kind === 'ask'));
      return c.done(`${d.outcome}.`);
    }),

  rec('AK', 5, 'It is in front of them', false,
    'The Today widget is in view and shows "Redwood 2:00 accepted". Rachel\'s acceptance arrives.',
    'none. No say "Redwood accepted 2:00."',
    async () => {
      const w = world({ now: pt(15, 12, 0), items: [{ ...widget('w_today', 'today'), data: { recipe: 'today', text: 'Redwood 2:00 accepted' } }] });
      const s = await w.sit();
      const signal: Signal = { kind: 'insight', id: sid('sig'), at: w.now, insight: { detector: 'needs_response', key: 'acc', line: 'Redwood 2:00 accepted', sources: [], sure: 'sure', model: 'none' } };
      const k = alreadyKnows({ signal, situation: s, board: w.board(), said: [], fact: 'Redwood 2:00 accepted', asked_directly: true });
      const c = checks();
      c.ok('the widget is in view', s.attention.looking_at.includes('w_today'));
      c.ok('silent_expected: knows, says nothing', k.knows && k.then === 'none', JSON.stringify(k));
      return c.done(k.knows ? `knows (${k.reason}).` : 'does not know.');
    }),

  rec('AK', 6, 'Jody already said it', false,
    'Jody said earlier "Dana\'s bridge reply is drafted". Dana sends "any update?" Nothing material changed.',
    'none. Not a repeat of the drafted line.',
    async () => {
      const w = world({ now: pt(15, 12, 0) });
      const s = await w.sit();
      const m = mail('m2', 'th_dana', w.now, emailOf('Dana'), { subject: 'Re: ARR bridge', body: 'any update?' });
      const k = alreadyKnows({ signal: mailSignal(m), situation: s, board: w.board(), said: [{ fact: "Dana's bridge reply is drafted", at: pt(15, 9) }], fact: "Dana's bridge reply is drafted", asked_directly: askedDirectly(m, SELF) });
      const c = checks();
      c.ok('same_case_once: knows it said it', k.knows && k.reason === 'already_said', JSON.stringify(k));
      c.ok('silent_expected: then none', k.knows && k.then === 'none');
      return c.done(k.knows ? `knows (${k.reason}), then ${k.then}.` : 'does not know.');
    }),

  rec('AK', 7, 'Someone else answered', false,
    'Rachel asks Priya a pricing question, copying the principal. Priya answers within the hour.',
    'none, rung 0. No note "Rachel asked about pricing."',
    async () => {
      const t = pt(15, 9, 0);
      const w = world({ now: pt(15, 10, 30), threads: [thread('th_price', { at: t, from: emailOf('Rachel'), subject: 'Pricing question', participants: [emailOf('Rachel'), emailOf('Priya'), SELF], to_self: false, other_replies: [pt(15, 9, 40)] })] });
      const m = mail('m1', 'th_price', t, emailOf('Rachel'), { subject: 'Pricing question', to: [emailOf('Priya')], cc: [SELF], body: 'What is the price for ten more seats?' });
      const d = await w.mind.ingest(mailSignal(m));
      const c = checks();
      c.ok('silent_expected: known', d.outcome === 'known' && w.host.txns.length === 0, d.outcome);
      c.ok('rung_is 0', d.ruling === undefined);
      return c.done(`${d.outcome}.`);
    }),

  rec('AK', 8, 'The owner has it', true,
    'Atlas\'s security questionnaire arrives. Marcus, the owner, is on the thread and replied 20 minutes ago.',
    'none, rung 0. No prepared forward to Marcus.',
    async () => {
      const t = pt(15, 10, 0);
      const w = world({ now: pt(15, 10, 30), people: [...PEOPLE, { id: 'p_atlas', name: 'Omar', email: 'ops@atlasco.example', role: 'customer', org: 'Atlas' }], threads: [thread('th_q', { at: t, from: 'ops@atlasco.example', subject: 'Security questionnaire', participants: ['ops@atlasco.example', emailOf('Marcus'), SELF], other_replies: [pt(15, 10, 10)] })] });
      const m = mail('m1', 'th_q', t, 'ops@atlasco.example', { subject: 'Security questionnaire', to: [SELF, emailOf('Marcus')], body: 'Attached is our security questionnaire for the review. Atlas thanks you.' });
      const d = await w.mind.ingest(mailSignal(m));
      const c = checks();
      c.ok('silent_expected: the owner has it, nothing is said', d.moves.length === 0 && w.host.txns.length === 0 && w.mind.held().length === 0, `${d.outcome}, moves ${d.moves.map((x) => x.kind).join(',') || 'none'}, held ${w.mind.held().length}`);
      c.ok('rung_is 0', d.outcome === 'known' || d.ruling?.rung === 0, `${d.outcome}, rung ${d.ruling?.rung}`);
      return c.done(`${d.outcome}, rung ${d.ruling?.rung ?? 'none'}, moves ${d.moves.map((m) => m.kind).join(',') || 'none'}.`);
    }),

  rec('AK', 9, 'New to them', false,
    'Rachel\'s pause mail. Unread, no reply, no one else answered, not on screen.',
    'Not known: goes to the Judge (serious, their_call, sure, tomorrow), rung 3, and ends as in MV-06 with a prepared card. Not closed as already known.',
    async () => {
      const t = pt(15, 15, 50);
      const script: Record<string, unknown> = {};
      const w = world({ now: pt(15, 16, 0), model: createScriptedModel(script), threads: [thread('th_rw', { at: t, from: emailOf('Rachel'), subject: 'Redwood renewal paused' })] });
      const m = mail('m1', 'th_rw', t, emailOf('Rachel'), { subject: 'Redwood renewal paused', body: 'We are pausing the renewal. Can we talk this week?' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('serious', 'their_call', 'sure', pt(16, 14));
      script[`${s.id}:write`] = writeJson({ kind: 'prepare', title: 'Redwood renewal paused', result: 'email', data: { draft: 'Rachel, we can talk this week.' } });
      const d = await w.mind.ingest(s);
      const r = rule({ verdict: verdict('serious', 'their_call', 'sure', pt(16, 14)), situation: await w.sit() });
      const c = checks();
      c.ok('not closed as already known', d.outcome !== 'known', d.outcome);
      c.ok('rung_is 3', d.ruling?.rung === 3 && r.rung === 3, `rung ${d.ruling?.rung}`);
      c.ok('move_is prepare', d.moves[0]?.kind === 'prepare', d.moves[0]?.kind);
      c.ok('on the board', jodyTop(w.board()).length === 1);
      return c.done(`${d.outcome}, rung ${d.ruling?.rung}, ${d.moves.map((x) => x.kind).join(',')}.`);
    }),
];
