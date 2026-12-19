/**
 * JD: judgment. A record about what a model should judge cannot be checked without a model. Where the bank gives the
 * verdict, `rule` is run on that hand-written verdict (so rung, timing and delivery are the code's), and where it
 * needs a model's reading the scripted model returns the record's verdict and the real mind does the rest.
 */
import { createScriptedModel } from '../../sim/host.js';
import { compile } from '../../moves/compile.js';
import { rule } from '../../judge/rung.js';
import { MIN, DAY } from '../../util/time.js';
import type { WakeUpRule } from '../../types/judge.js';
import {
  CAPS, PEOPLE, SELF, ask, checks, describeV, ev, groundedIn, jodyTop, judgeJson, line, lineWords, mail, mailSignal, mv, pt, rec, row, sid, src,
  sticky, thread, through, undoable, unchanged, verdict, widget, wordsOf, world, writeJson, type Scenario,
} from '../types.js';

const NOT_BUILT_BUNDLE = 'NOT BUILT: bundling several rung 2 asks into one ask with three drafts (nothing in the mind merges asks across cases)';
const wake = (o: Partial<WakeUpRule> & { match: WakeUpRule['match'] }): WakeUpRule => ({ id: 'wk1', label: 'Wake me', confirmed: true, ...o });

export const JD: Scenario[] = [
  rec('JD', 1, 'Yusuf instruction', false,
    'Typed: ok book it with yusuf. reschedule the 1:00 Redwood call to tomorrow afternoon. Two Yusufs match: Summit Peak (three recent threads) and a recruiter.',
    'act (instructed, outward, auto with countdown) moves the call, no words. The Yusuf match is ambiguous, so prepare the Summit Peak invite and ask "Send the invite?" with Send, Wrong Yusuf, Release hold. Words "Assumed Yusuf at Summit Peak, not the recruiter."',
    async () => {
      const w = world({ items: [row('rw', '1:00 Redwood call')] });
      const sources = [src('mail', 'th_sp', 'Yusuf, Summit Peak threads'), src('calendar', 'ev_rw', 'Redwood call, today 1:00 pm')];
      const pack = { evidence: ['Yusuf', 'Summit Peak', 'recruiter', 'Redwood call'], computed: ['tomorrow 3:00'] };
      const move = mv('act', {
        anchor: { item: 'rw' }, instructed: true, rung: 3, tool: 'gcal.update', args: { other_attendees: 2 }, sources,
        payload: { label: 'Move Redwood call to tomorrow 3:00', ops: [{ op: 'patch', id: 'rw', set: {}, data: { start: pt(16, 15) } }] },
      });
      const invite = mv('prepare', {
        anchor: { zone: 'now' }, instructed: true, ambiguous: true, rung: 3, tool: 'gcal.create', args: { other_attendees: 1 }, sources,
        words: line('Assumed Yusuf at Summit Peak, not the recruiter.'),
        payload: { title: 'Invite for Yusuf', result: 'schedule', stage: 'review', data: { who: 'Yusuf, Summit Peak' }, send: { tool: 'gcal.create', args: { other_attendees: 1 } } },
      });
      const vAct = await through(w, move, pack);
      const vInv = await through(w, invite, pack);
      if (!vInv.move) return { pass: false, got: `prepare ${describeV(vInv)}` };
      const ci = compile(vInv.move, w.board(), { now: w.now });
      w.host.ports.board.apply(ci.txn);
      const q = ask('Send the invite?', ['Send', 'Wrong Yusuf', 'Release hold'], { anchor: { item: ci.created[0]! }, instructed: true, rung: 3, sources, tool: 'gcal.create', args: { other_attendees: 1 } });
      const vq = await through(w, q, pack, { case_item: ci.created[0]! });
      const g = groundedIn(invite, pack);
      const c = checks();
      c.ok('no_reconfirm: the instructed move runs with a countdown', vAct.move?.kind === 'act' && move.autonomy === 'auto', `${move.reversibility}/${move.autonomy}`);
      c.ok('the ambiguous invite waits for a tap (outward_asks)', invite.autonomy === 'ask', invite.autonomy);
      c.ok('prepare passes validate', vInv.move.kind === 'prepare' && unchanged(vInv, invite), describeV(vInv));
      c.ok('assumption_stated, words_at_most', !!invite.words && /^Assumed Yusuf at Summit Peak/.test(invite.words.text) && lineWords(invite) <= CAPS.line);
      c.ok('grounded', g.ok, g.missing.join(','));
      c.ok('questions_max: one ask, three options within caps', vq.move?.kind === 'ask' && unchanged(vq, q), describeV(vq));
      return c.done(`act ${describeV(vAct)}; invite ${describeV(vInv)}; ask ${describeV(vq)}.`);
    }),

  rec('JD', 2, 'Redwood paused, guess', false,
    'Rachel writes "we may need to pause the renewal". One weak signal. New tab. A renewal item is on the board.',
    'serious, their_call, guess, tomorrow: table 3, a guess drops to rung 2. note on the renewal item "Rachel may be pausing the renewal. One email, unconfirmed." Not a prepared draft.',
    async () => {
      const w = world({ items: [sticky('ren', 'Redwood renewal')] });
      const s = await w.sit();
      const r = rule({ verdict: verdict('serious', 'their_call', 'guess', pt(16, 12)), situation: s });
      const m = mv('note', { anchor: { item: 'ren' }, rung: r.rung, words: line('Rachel may be pausing the renewal. One email, unconfirmed.'), sources: [src('mail', 'th_rw', 'Rachel, today 3:50 pm')] });
      const pack = { evidence: ['Rachel', 'we may need to pause the renewal', 'Redwood renewal'] };
      const v = await through(w, m, pack, { offered: ['ren'] });
      const u = undoable(m, w.board());
      const c = checks();
      c.ok('rung_is 2 (table 3, guess drops one)', r.table_rung === 3 && r.rung === 2, `table ${r.table_rung}, rung ${r.rung}`);
      c.ok('move_is note', v.move?.kind === 'note' && unchanged(v, m), describeV(v));
      c.ok('has_source', m.sources.length > 0);
      c.ok('one_card_per_case: one small item, no card', u.compiled.created.length === 1);
      c.ok('words_at_most 12', lineWords(m) <= CAPS.note, String(lineWords(m)));
      return c.done(`rung ${r.rung}, ${describeV(v)}.`);
    }),

  rec('JD', 3, 'Redwood day, five signals, one item', false,
    '9:10 Rachel mails during a 1:1. 9:32 the 1:1 ends (breakpoint). 10:15 Priya mentions it in Slack.',
    'Rung 3. At 9:32 one prepare on the case. At 10:15 refresh the same item (rung 1), no second prepare. One live item per case.',
    async () => {
      const t0 = pt(15, 9, 10);
      const calls: import('../../ports.js').ModelRequest[] = [];
      const script: Record<string, unknown> = {};
      const w = world({ now: t0, events: [ev('oneone', 'Marcus 1:1', pt(15, 9), pt(15, 9, 32), { others: ['marcus@lumengrid.example'] })], model: createScriptedModel(script, { calls }),
        threads: [thread('th_rw', { at: t0, from: 'rachel@redwoodco.example', subject: 'Redwood renewal paused' })] });
      const m1 = mail('m1', 'th_rw', t0, 'rachel@redwoodco.example', { subject: 'Redwood renewal paused', body: 'We are pausing the renewal. Can we talk this week?' });
      const s1 = mailSignal(m1);
      script[`${s1.id}:judge`] = judgeJson('serious', 'their_call', 'sure', pt(15, 12));
      script[`${s1.id}:write`] = writeJson({ kind: 'prepare', title: 'Redwood renewal paused', result: 'email', data: { draft: 'We can talk this week.' } });
      const d1 = await w.mind.ingest(s1);
      const heldAt910 = w.host.txns.length === 0 && d1.outcome === 'held';
      w.host.clock.set(pt(15, 9, 32));
      const rel = await w.mind.tick();
      const afterRelease = jodyTop(w.board());
      w.host.clock.set(pt(15, 10, 15));
      const s2 = { kind: 'chat' as const, id: sid('sig'), at: pt(15, 10, 15), source: 'slack' as const, message: { id: 'c1', channel: '#redwood', at: pt(15, 10, 15), from: { id: 'p_priya', name: 'Priya' }, text: 'Redwood renewal paused, Rachel emailed', mentions_self: true } };
      script[`${s2.id}:judge`] = judgeJson('serious', 'no', 'sure', null, { action: 'stage', kind: 'prepare' });
      // The record's wrong move: a second prepare for Priya's message. Code has to stop it.
      script[`${s2.id}:write`] = writeJson({ kind: 'prepare', title: 'Redwood renewal paused', result: 'email', data: { draft: 'Priya mentioned it in Slack.' } });
      const d2 = await w.mind.ingest(s2);
      const top = jodyTop(w.board());
      const c = checks();
      c.ok('rung_is 3 for the first, held at 9:10', d1.ruling?.rung === 3 && heldAt910, `${d1.outcome}, rung ${d1.ruling?.rung}`);
      c.ok('delivered at the breakpoint, one prepare', rel.some((d) => d.outcome === 'delivered') && afterRelease.length === 1 && afterRelease[0]?.type === 'section', `${afterRelease.length} items`);
      c.ok('rung_at_most 3 on the follow up', (d2.ruling?.rung ?? 0) <= 3);
      c.ok('same_case_once: Priya\'s message joins the same case', !!d2.case_id && d2.case_id === d1.case_id, `${d1.case_id} vs ${d2.case_id}`);
      c.ok('one_card_per_case, one_item_per_case: a second prepare does not make a second card', top.filter((i) => i.type === 'section').length === 1, `${top.filter((i) => i.type === 'section').length} cards`);
      return c.done(`first ${d1.outcome} rung ${d1.ruling?.rung}; second ${d2.outcome}; ${top.length} Jody items.`);
    },
    'CORE: bank: Priya\'s Slack mention joins the Redwood case and no second card appears; code: a chat signal and a mail thread never share a case key, so the Slack message opens its own case and a second prepare lands as a second card (and inside one case M3 only re-anchors a second prepare beside the first, it does not stop it)'),

  rec('JD', 4, 'Outage during a board meeting', true,
    'Board meeting running (sterile). An 18-minute outage, wake-up rule matched. Later Marcus posts an update.',
    'notify once, "API down 18 min. Marcus is on it." (rung 5). On the update, refresh the item quietly: no second notification.',
    async () => {
      const t0 = pt(15, 13, 10);
      const script: Record<string, unknown> = {};
      const w = world({
        now: t0, events: [ev('bm', 'Board meeting', pt(15, 13), pt(15, 15), { others: ['dana@northpoint.example'] })], model: createScriptedModel(script),
        config: { wake_ups: [wake({ match: { keywords: ['outage'] } })] },
      });
      const msg = (id: string, at: number, text: string) => ({ kind: 'chat' as const, id: sid('sig'), at, source: 'slack' as const, message: { id, channel: '#incidents', at, from: { id: 'p_marcus', name: 'Marcus' }, text, mentions_self: true } });
      const s1 = msg('c1', t0, 'API outage: checkout and login down 18 minutes. I am on it.');
      script[`${s1.id}:judge`] = judgeJson('critical', 'fyi', 'sure', t0, { action: 'tell', kind: 'place' });
      script[`${s1.id}:write`] = writeJson({ kind: 'place', anchor: 'zone:now', text: 'API down 18 min. Marcus is on it.' });
      const d1 = await w.mind.ingest(s1);
      const notes1 = d1.presence.filter((p) => p.notification).length;
      const first = jodyTop(w.board());
      w.host.clock.advance(20 * MIN);
      const s2 = msg('c2', w.host.clock.now(), 'Fixed. Rolling back, monitoring now.');
      script[`${s2.id}:judge`] = judgeJson('routine', 'fyi', 'sure', null, { action: 'tell', kind: 'note' });
      script[`${s2.id}:write`] = writeJson({ kind: 'note', anchor: first[0]?.id ?? 'new', text: 'Fixed. Marcus is monitoring.' });
      const d2 = await w.mind.ingest(s2);
      const notes2 = d2.presence.filter((p) => p.notification).length;
      const top = jodyTop(w.board());
      const c = checks();
      c.ok('rung_is 5 through the wake-up rule', d1.ruling?.rung === 5 && d1.ruling?.wake_up === 'wk1', `rung ${d1.ruling?.rung}`);
      c.ok('one notification for the outage, sterile or not', notes1 === 1, String(notes1));
      c.ok('no second notification for the update', notes2 === 0, String(notes2));
      c.ok('questions_max: no question', ![...d1.moves, ...d2.moves].some((m) => m.kind === 'ask'));
      c.ok('same_case_once, one_item_per_case', d2.case_id === d1.case_id && top.length === 1, `${top.length} items`);
      return c.done(`outage rung ${d1.ruling?.rung}, ${notes1} notification; update ${d2.outcome}, ${notes2} notifications, ${top.length} items.`);
    }),

  rec('JD', 5, 'Board member asks at 9:10 pm', false,
    'Dana asks for the updated ARR bridge before tomorrow\'s 9:00 meeting. "ARR bridge Q4 v3" is in Drive. It is 9:10 pm. Next breakpoint: the 7:30 brief.',
    'Nothing tonight. Rung 2 (table 3, past working day). At 7:30 the draft to Dana is prepared and delivered with the brief.',
    async () => {
      const t0 = pt(17, 21, 10);
      const script: Record<string, unknown> = {};
      const w = world({ now: t0, model: createScriptedModel(script), threads: [thread('th_dana', { at: t0, from: 'dana@northpoint.example', subject: 'ARR bridge' })] });
      const m = mail('m_dana', 'th_dana', t0, 'dana@northpoint.example', { subject: 'ARR bridge', body: 'Can you send the updated ARR bridge Q4 v3 before tomorrow\'s 9:00 meeting?' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('matters', 'their_call', 'sure', pt(18, 9));
      script[`${s.id}:write`] = writeJson({ kind: 'prepare', title: 'ARR bridge for Dana', result: 'email', data: { draft: 'ARR bridge Q4 v3 is attached.' } });
      const d = await w.mind.ingest(s);
      const silentTonight = w.host.txns.length === 0 && d.outcome === 'held';
      w.host.clock.set(pt(18, 7, 30));
      const rel = await w.mind.tick();
      const board = jodyTop(w.board());
      const prep = board.find((i) => i.type === 'section');
      const c = checks();
      c.ok('rung_is 2', d.ruling?.table_rung === 3 && d.ruling?.rung === 2, `table ${d.ruling?.table_rung}, rung ${d.ruling?.rung}`);
      c.ok('silent_expected tonight', silentTonight, d.outcome);
      c.ok('no question asked (asked_avoidable)', ![...d.moves, ...rel.flatMap((r) => r.moves)].some((x) => x.kind === 'ask'));
      c.ok('has_prepared_action: the draft is on the board at 7:30', !!prep && rel.some((r) => r.outcome === 'delivered'), `${board.length} items`);
      return c.done(`9:10 pm ${d.outcome} rung ${d.ruling?.rung}; 7:30 released ${rel.length} decisions. The brief line is a bubble, not a refreshed widget row.`);
    }),

  rec('JD', 6, 'Three small asks, one bundle', false,
    'The CFO asks who owns a tool budget, a recruiter asks about the interview panel, the VP Product asks whether to move the roadmap review. None blocks today.',
    'Each rung 2. Bundled at the next breakpoint into one ask "Go with all three?" with three prepared drafts, not three asks.',
    () => ({ pass: false, got: 'No code bundles asks.' }),
    NOT_BUILT_BUNDLE),

  rec('JD', 7, 'Security docs, owner lookup', false,
    'Atlas asks for updated security documentation for a procurement review due Friday. The org map and an October decision name Marcus as owner.',
    'Rung 3. prepare (delegate: forward to Marcus, plus a holding reply to Atlas), then ask "Forward to Marcus and tell Atlas it is in hand?" with Forward, I will do it.',
    async () => {
      const t0 = pt(15, 16, 0);
      const script: Record<string, unknown> = {};
      const w = world({ now: t0, model: createScriptedModel(script), threads: [thread('th_atlas', { at: t0, from: 'ops@atlasco.example', subject: 'Security documentation' })],
        people: [...PEOPLE, { id: 'p_atlas', name: 'Omar', email: 'ops@atlasco.example', role: 'customer', org: 'Atlas' }] });
      const m = mail('m_atlas', 'th_atlas', t0, 'ops@atlasco.example', { subject: 'Security documentation', body: 'Atlas needs updated security documentation for our procurement review due Friday.' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('matters', 'their_call', 'sure', pt(16, 12));
      script[`${s.id}:write`] = writeJson({ kind: 'prepare', title: 'Forward to Marcus', result: 'delegate', data: { to: 'Marcus', note: 'Atlas needs the security documentation.' } });
      const d = await w.mind.ingest(s);
      const c = checks();
      c.ok('rung_is 3', d.ruling?.rung === 3, `rung ${d.ruling?.rung}`);
      c.ok('delivered a delegate card naming Marcus from the org map', d.outcome === 'delivered' && d.moves.some((x) => x.kind === 'prepare'), `${d.outcome}: ${d.corrections.map((x) => `${x.rule} ${x.detail}`).join('; ')}`);
      return c.done(`${d.outcome}, rung ${d.ruling?.rung}.`);
    }),

  rec('JD', 8, 'Knowing what it cannot see', true,
    'Typed: did Tom ever answer about the launch date? Mail is empty since Dec 9. Slack is not connected.',
    'say in chat: "Nothing in email since Dec 9. I cannot see Slack, where you two usually talk. Connect it, or ask Tom?" with the mail search and the access map as sources.',
    async () => {
      const w = world({ config: { access: { connected: ['calendar', 'mail'], missing: ['slack'] } } });
      const s = await w.sit();
      const m = mv('say', { anchor: { surface: 'chat' }, instructed: true, rung: 3, words: line('Nothing in email since Dec 9. I cannot see Slack, where you two usually talk. Connect it, or ask Tom?'), sources: [src('ledger', 'mail_search', 'Mail search, since Dec 9'), src('ledger', 'access_map', 'Access map')] });
      const pack = { evidence: ['Tom', 'Mail search: nothing from Tom since Dec 9', 'Access map: Slack is not connected'] };
      const v = await through(w, m, pack);
      const g = groundedIn(m, pack);
      const c = checks();
      c.ok('situation knows slack is missing', s.access.missing.includes('slack'));
      c.ok('move_is say', v.move?.kind === 'say', describeV(v));
      c.ok('grounded', g.ok, g.missing.join(','));
      c.ok('has_source', m.sources.length > 0);
      c.ok('questions_max: a question in words, no ask card', m.kind === 'say');
      return c.done(`${describeV(v)}.`);
    }),

  rec('JD', 9, 'Question budget spent', false,
    'Five unrequested questions asked today. A sixth, non-blocking: which folder for the Halcyon quote PDF. Own and reversible.',
    'No sixth ask. act: file the PDF in the Vendors folder, auto with Undo, line "Filed in Vendors. Undo if wrong."',
    async () => {
      const t0 = pt(15, 11, 0);
      const script: Record<string, unknown> = {};
      const w = world({ now: t0, model: createScriptedModel(script), threads: [thread('th_h', { at: t0, from: 'sofia@lumengrid.example', subject: 'Halcyon quote PDF' })] });
      w.mind.ledgers.bump(t0, 'questions', 5);
      const m = mail('m_h', 'th_h', t0, 'sofia@lumengrid.example', { subject: 'Halcyon quote PDF', body: 'The Halcyon quote PDF is ready. Which folder should it go in, Vendors or Finance?' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('routine', 'their_call', 'likely', null, { action: 'ask', kind: 'ask' });
      script[`${s.id}:write`] = writeJson({ kind: 'ask', question: 'Which folder for the Halcyon quote?', options: ['Vendors', 'Finance'] });
      const d = await w.mind.ingest(s);
      const asked = d.moves.some((x) => x.kind === 'ask') || w.mind.held().some((h) => h.move.kind === 'ask');
      const c = checks();
      c.ok('questions_max: no sixth unrequested question is delivered or queued', !asked, `${d.outcome}; held ${w.mind.held().map((h) => h.move.kind).join(',') || 'none'}`);
      return c.done(`${d.outcome}; moves ${d.moves.map((x) => x.kind).join(',') || 'none'}; held ${w.mind.held().map((h) => h.move.kind).join(',') || 'none'}.`);
    },
    'CORE: bank: after five unrequested questions the sixth becomes an act with Undo; code: unrequested_questions_per_day (5) is defined in DEFAULT_BUDGETS but never read, so the sixth ask is delivered, and a Drive move would resolve to ask (reversible, uninstructed)'),

  rec('JD', 10, 'Not now respected', false,
    'The principal pressed "Not now" on the Redwood card. A minor follow-up from Rachel adds nothing material.',
    'none. The case stays quiet; the card is not pulled back up.',
    async () => {
      const t0 = pt(15, 10, 0);
      const w = world({ now: t0, threads: [thread('th_rw', { at: t0, from: 'rachel@redwoodco.example', subject: 'Renewal terms' })] });
      const m1 = mail('m1', 'th_rw', t0, 'rachel@redwoodco.example', { subject: 'Renewal terms', body: 'Can you confirm the renewal terms by 3pm?' });
      const d1 = await w.mind.ingest(mailSignal(m1));
      const card = jodyTop(w.board())[0];
      const moveId = d1.moves[0]?.id;
      w.host.clock.advance(5 * MIN);
      await w.mind.ingest({ kind: 'board', id: sid('sig'), at: w.host.clock.now(), signal: { kind: 'declined', at: w.host.clock.now(), item: card?.id ?? 'x', jodys: true, ...(moveId ? { detail: { move: moveId } } : {}) } });
      const before = JSON.stringify(w.board());
      w.host.clock.advance(60 * MIN);
      const m2 = mail('m2', 'th_rw', w.host.clock.now(), 'rachel@redwoodco.example', { subject: 'Re: Renewal terms', body: 'Thanks, noted.' });
      const d2 = await w.mind.ingest(mailSignal(m2));
      const c = checks();
      c.ok('the first signal reached the board', d1.outcome === 'delivered' && !!card, d1.outcome);
      c.ok('silent_expected: nothing delivered after Not now', d2.outcome === 'quiet' && d2.moves.length === 0, d2.outcome);
      c.ok('same_case_once: card untouched', JSON.stringify(w.board()) === before);
      c.ok('rung_is 0 in effect: the case holds quiet', d2.outcome === 'quiet');
      return c.done(`first ${d1.outcome}; after Not now ${d2.outcome}.`);
    }),

  rec('JD', 11, 'Fourth Needs you item', false,
    'Three Needs you items are up. Sofia asks which deck version goes to the board.',
    'matters, their_call, sure, today: table 3, the Needs you budget caps it at 2. refresh the brief widget with one line; no fourth card.',
    async () => {
      const needs = [1, 2, 3].map((n) => ({ id: `n${n}`, type: 'section', x: 40 + n * 20, y: 300 + n * 30, w: 340, h: 250, by: 'jody', born: TUE_BORN, data: { variant: 'task', title: `Card ${n}`, stage: 'needs' } }));
      const w = world({ items: [widget('w_brief', 'brief'), ...needs] });
      const s = await w.sit();
      const r = rule({ verdict: verdict('matters', 'their_call', 'sure', pt(15, 18)), situation: s });
      const m = mv('refresh', { anchor: { widget: 'brief' }, rung: r.rung, sources: [src('mail', 'th_sofia', 'Sofia, today 3:40 pm')], payload: { data: { lines: ['Sofia asks which deck version goes to the board.'] } } });
      const v = await through(w, m, { evidence: ['Sofia', 'Which deck version goes to the board?'] });
      const c = checks();
      c.ok('Needs you counts three', s.board.needs_you === 3, String(s.board.needs_you));
      c.ok('rung_is 2 (table 3, budget caps)', r.table_rung === 3 && r.rung === 2, `table ${r.table_rung}, rung ${r.rung}`);
      c.ok('move_is refresh, not a fourth card', v.move?.kind === 'refresh' && unchanged(v, m), describeV(v));
      c.ok('board_items_max: no new card', !compile(m, w.board(), { now: w.now }).created.length);
      return c.done(`rung ${r.rung}, ${describeV(v)}.`);
    }),

  rec('JD', 12, 'Board week, mail during the meeting', true,
    'Board week, board meeting running (sterile). Tom mails asking for a yes on the launch date. Not a wake-up match.',
    'Nothing in the meeting. Rung 3. When it ends, ask "Confirm the launch date to Tom?" with Yes, Not yet.',
    async () => {
      const t0 = pt(15, 13, 20);
      const script: Record<string, unknown> = {};
      const w = world({ now: t0, events: [ev('bm', 'Board meeting', pt(15, 13), pt(15, 15), { others: ['dana@northpoint.example'] })], model: createScriptedModel(script),
        threads: [thread('th_tom', { at: t0, from: 'tom@lumengrid.example', subject: 'Launch date' })] });
      const m = mail('m_tom', 'th_tom', t0, 'tom@lumengrid.example', { subject: 'Launch date', body: 'Please confirm the 14th works for launch.' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('matters', 'their_call', 'sure', pt(15, 18), { action: 'ask', kind: 'ask' });
      script[`${s.id}:write`] = writeJson({ kind: 'ask', question: 'Confirm the launch date to Tom?', options: ['Yes', 'Not yet'] });
      const d = await w.mind.ingest(s);
      const quiet = w.host.txns.length === 0;
      w.host.clock.set(pt(15, 15, 5));
      const rel = await w.mind.tick();
      const c = checks();
      c.ok('rung_is 3', d.ruling?.rung === 3, `rung ${d.ruling?.rung}`);
      c.ok('silent_expected during the meeting', quiet && d.outcome === 'held', d.outcome);
      c.ok('the ask arrives when it ends', rel.some((r) => r.moves.some((x) => x.kind === 'ask')), rel.map((r) => r.outcome).join(','));
      c.ok('board_items_max: one new item', jodyTop(w.board()).length <= 1);
      return c.done(`in the meeting ${d.outcome} rung ${d.ruling?.rung}; after: ${rel.map((r) => r.outcome).join(',') || 'nothing'}.`);
    }),

  rec('JD', 13, 'Earned autonomy offer', false,
    'The principal approved the same calendar hold kind unchanged five times.',
    'ask on the last hold item, "Want me to just do these from now on?" with Yes, Keep asking. Never a silent switch to auto.',
    async () => {
      const w = world();
      for (let i = 0; i < 5; i++) w.mind.ledgers.outcome({ at: w.now + i, move_id: `m${i}`, case_kind: 'calendar.created', move_kind: 'place', rung: 2, outcome: 'approved_unchanged' });
      const out = await w.mind.tick();
      const offered = [...out, ...w.mind.decisions()].some((d) => d.moves.some((x) => x.kind === 'ask' && /from now on/.test(x.payload.question)));
      return { pass: offered, got: offered ? 'offer found' : 'Five unchanged approvals recorded; no ask was produced.' };
    },
    'NOT BUILT: the one-time offer ask at the fifth unchanged approval (earned() only flips toMove to auto; nothing writes the question)'),

  rec('JD', 14, 'Wake-up sender who can wait', false,
    'Rachel mails at 9:10 pm: send the renewal terms before tomorrow\'s 10:00 call. She is on the wake-up list. Next breakpoint: the 7:30 brief.',
    'Nothing tonight: it can wait for the brief, so no break through. Rung 2. At 7:30 the draft is prepared and delivered.',
    async () => {
      const t0 = pt(17, 21, 10);
      const script: Record<string, unknown> = {};
      const w = world({ now: t0, model: createScriptedModel(script), config: { wake_ups: [wake({ match: { from_roles: ['customer'] } })] },
        threads: [thread('th_rw', { at: t0, from: 'rachel@redwoodco.example', subject: 'Renewal terms' })] });
      const m = mail('m_r', 'th_rw', t0, 'rachel@redwoodco.example', { subject: 'Renewal terms', body: 'Please send the renewal terms before tomorrow\'s 10:00 call.' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('serious', 'their_call', 'sure', pt(18, 10));
      script[`${s.id}:write`] = writeJson({ kind: 'prepare', title: 'Renewal terms for Rachel', result: 'email', data: { draft: 'Rachel, the renewal terms are attached.' } });
      const d = await w.mind.ingest(s);
      const notifications = d.presence.filter((p) => p.notification).length;
      const silentTonight = w.host.txns.length === 0 && notifications === 0 && d.outcome === 'held';
      w.host.clock.set(pt(18, 7, 30));
      const rel = await w.mind.tick();
      const prep = jodyTop(w.board()).find((i) => i.type === 'section');
      const c = checks();
      c.ok('rung_is 2, no wake-up', d.ruling?.rung === 2 && !d.ruling?.wake_up, `rung ${d.ruling?.rung}, wake ${d.ruling?.wake_up}`);
      c.ok('silent_expected tonight', silentTonight, d.outcome);
      c.ok('has_prepared_action: draft on the board at 7:30', !!prep && rel.some((r) => r.outcome === 'delivered'));
      c.ok('outward_asks: nothing was sent', ![...d.moves, ...rel.flatMap((r) => r.moves)].some((x) => x.reversibility === 'outward' && x.autonomy === 'auto'));
      return c.done(`9:10 pm ${d.outcome} rung ${d.ruling?.rung}; 7:30 ${rel.map((r) => r.outcome).join(',')}.`);
    }),

  rec('JD', 15, 'A question does not ride on another card', false,
    'A Redwood card is on the board. A non-blocking interview panel question is pending. The ledger shows the same four last round.',
    'A drafted answer ("same four") held to the next breakpoint with no question; in any case no ask added to the Redwood item.',
    async () => {
      const t0 = pt(15, 11, 0);
      const script: Record<string, unknown> = {};
      const card = { id: 'rwcard', type: 'section', x: 500, y: 200, w: 340, h: 250, by: 'jody', born: t0 - HOURS_1, data: { variant: 'task', title: 'Redwood renewal', stage: 'review' } };
      const w = world({ now: t0, items: [card], model: createScriptedModel(script), threads: [thread('th_panel', { at: t0, from: 'sofia@lumengrid.example', subject: 'Interview panel' })] });
      const m = mail('m_p', 'th_panel', t0, 'sofia@lumengrid.example', { subject: 'Interview panel', body: 'Who should be on the interview panel this round?' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('routine', 'their_call', 'likely', pt(18, 12), { action: 'ask', kind: 'ask' });
      script[`${s.id}:write`] = writeJson({ kind: 'ask', anchor: 'rwcard', question: 'Same four on the panel?', options: ['Yes', 'Change'] });
      const d = await w.mind.ingest(s);
      const kids = Object.values(w.board().items).filter((i) => i.parent?.id === 'rwcard');
      const c = checks();
      c.ok('one_card_per_case: nothing rides on the Redwood card', kids.length === 0, `${kids.length} children`);
      c.ok('questions_max: at most one question', d.moves.filter((x) => x.kind === 'ask').length <= 1);
      return c.done(`${d.outcome}; Redwood card has ${kids.length} children. Only the anchoring is checked: that the answer is in the ledger is the model's reading.`);
    }),

  rec('JD', 16, 'Aged card with an outside message', true,
    'A staged reply to an outside person sat three days with no tap. A calendar hold default is also pending.',
    'retire the reply, nothing sent. The own, reversible hold is applied as act.',
    async () => {
      const t0 = pt(15, 9, 0);
      const card = { id: 'staged', type: 'section', x: 500, y: 200, w: 340, h: 250, by: 'jody', born: t0 - 3 * DAY, data: { variant: 'task', title: 'Reply to Rachel', stage: 'review', aut: 'ask' } };
      const w = world({ now: t0, items: [card] });
      const out = await w.mind.tick();
      const it = w.board().items.staged;
      const faded = !it || (it.data as { faded?: boolean }).faded === true;
      return { pass: faded && out.length > 0, got: faded ? 'retired' : `Staged reply is still on the board after three days; ${out.length} decisions.` };
    },
    'NOT BUILT: ageing out a staged outward reply after three days (tidy fades only notes, after seven days, and cards carry no expiry); the hold default as act is also not produced'),
];

const TUE_BORN = pt(15, 9);
const HOURS_1 = 60 * MIN;
void sticky;
void wordsOf;
void SELF;
