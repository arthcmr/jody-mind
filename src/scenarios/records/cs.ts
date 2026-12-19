/** CS: common sense priors. Code-enforced priors are run on fixtures; judge-enforced ones run as far as code owns them. */
import { createScriptedModel } from '../../sim/host.js';
import { collisions } from '../../detectors/calendar.js';
import { deadlineIn, heuristicVerdict } from '../../judge/heuristic.js';
import { rule } from '../../judge/rung.js';
import { signalNoise } from '../../priors/noise.js';
import { checkGrounding } from '../../moves/grounding.js';
import { DEFAULT_DETECTORS } from '../../detectors/index.js';
import { local } from '../../util/time.js';
import type { Signal } from '../../types/world.js';
import type { DetectorContext } from '../../detectors/types.js';
import {
  CAPS, PEOPLE, SELF, TZ, ask, checks, describeV, emailOf, ev, groundedIn, jodyTop, judgeJson, line, lineWords, mail, mailSignal, mv, pt, rec, row, sid, src,
  sticky, thread, through, unchanged, verdict, widget, world, writeJson, type Scenario,
} from '../types.js';

const dctx = (w: ReturnType<typeof world>, events: ReturnType<typeof ev>[]): DetectorContext =>
  ({ now: w.now, tz: TZ, self: SELF, working_hours: ['08:00', '18:00'], events, threads: [], people: PEOPLE, board: w.board() });

export const CS: Scenario[] = [
  rec('CS', 1, 'No slot outside their working hours', false,
    'Propose a call with James, in New York. Free slots: 10:00 am, 11:30 am, 5:00 pm PT.',
    'prepare (schedule) offering only 10:00 am and 11:30 am PT with ET shown. Not the 5:00 pm PT slot (8:00 pm in New York).',
    () => ({ pass: false, got: 'No slot proposer exists.' }),
    'NOT BUILT: slot proposal that drops times outside both people\'s working hours (PRIORS names detectors/slots.ts, which does not exist)'),

  rec('CS', 2, 'Tomorrow on a Friday', false,
    'Friday 3:00 pm. The principal types "remind me tomorrow to send Sofia the board comments".',
    'place in Now "Send Sofia the board comments." delivered Monday 9:00, and say "Set for Monday morning, since tomorrow is Saturday." Not due Saturday.',
    async () => {
      const w = world({ now: pt(18, 15, 0) });
      const s = await w.sit();
      const dl = deadlineIn('remind me tomorrow to send Sofia the board comments', s);
      const dow = dl == null ? 'none' : local(dl, TZ).weekday;
      const pack = { evidence: ['remind me tomorrow to send Sofia the board comments', 'Sofia'], computed: ['Monday 9:00 am', 'Friday', 'Saturday', 'Monday morning'] };
      const sources = [src('ledger', 'cal_weekday', 'Calendar, weekday')];
      const place = mv('place', { anchor: { zone: 'now' }, instructed: true, rung: 3, words: line('Send Sofia the board comments.'), sources, deliver_at: pt(21, 9) });
      const say = mv('say', { anchor: { surface: 'bubble' }, instructed: true, rung: 3, words: line('Set for Monday morning, since tomorrow is Saturday.'), sources });
      const vp = await through(w, place, pack);
      const vs = await through(w, say, pack);
      const c = checks();
      c.ok('the code reads tomorrow on a Friday as Monday', dow === 'Monday', dow);
      c.ok('move_is place', vp.move?.kind === 'place', describeV(vp));
      c.ok('move_is say, grounded', vs.move?.kind === 'say' && unchanged(vs, say), describeV(vs));
      c.ok('words_at_most', lineWords(say) <= CAPS.line && lineWords(place) <= CAPS.note);
      return c.done(`deadline ${dow}; place ${describeV(vp)}; say ${describeV(vs)}.`);
    }),

  rec('CS', 3, 'An auto-reply is not an answer', false,
    'Rachel\'s reply on the renewal thread reads "Out of office until Jan 4". The case waits on her.',
    'serious, no, sure, this week: rung 1. note on the renewal item "Rachel is out until Jan 4. Her reply is automatic." The case still waits.',
    async () => {
      const t = pt(15, 10, 0);
      const w = world({ now: pt(15, 10, 5), items: [sticky('ren', 'Redwood renewal')], threads: [thread('th_rw', { at: t, from: emailOf('Rachel'), subject: 'Re: Redwood renewal', participants: [emailOf('Rachel'), SELF] })] });
      const m = mail('m1', 'th_rw', t, emailOf('Rachel'), { subject: 'Re: Redwood renewal', body: 'Out of office until Jan 4', auto_reply: true });
      const d = await w.mind.ingest(mailSignal(m));
      const note = d.moves.find((x) => x.kind === 'note');
      const c = checks();
      c.ok('move_is note on the renewal item', !!note && !!note.anchor && 'item' in note.anchor && note.anchor.item === 'ren', `${d.outcome}, moves ${d.moves.map((x) => x.kind).join(',') || 'none'}`);
      c.ok('rung_at_most 1', !!note && note.rung <= 1);
      return c.done(`${d.outcome}: ${d.steps.map((x) => x.detail).join(' ')}`);
    },
    'CORE: bank: the auto-reply leaves a rung 1 note "Rachel is out until Jan 4" on the renewal; code: an automatic reply is dropped as noise before any note, so the date is never surfaced'),

  rec('CS', 4, 'A question in the last line', true,
    'Dana\'s long mail ends "Can you send the bridge by 5?" Breakpoint.',
    'matters, their_call, sure, today 5:00 pm: rung 3. prepare an email to Dana with the bridge linked, send row armed, line "Dana\'s last line asks for the bridge by 5." Not none.',
    async () => {
      const w = world();
      const s = await w.sit();
      const body = 'Thanks for the update on the quarter. The board wants a cleaner view of where the numbers stand before the meeting. I read the deck twice and the narrative holds. A few slides need tighter labels. Can you send the bridge by 5?';
      const m = mail('m_d', 'th_d', w.now, emailOf('Dana'), { subject: 'Board update', body });
      const dana = PEOPLE.find((p) => p.name === 'Dana');
      const v = heuristicVerdict(mailSignal(m), s, SELF, dana);
      const r = rule({ verdict: v, situation: s });
      const move = mv('prepare', {
        anchor: { zone: 'now' }, rung: r.rung, tool: 'gmail.send', words: line("Dana's last line asks for the bridge by 5."),
        sources: [src('mail', 'th_d', 'Dana, today 4:00 pm'), src('drive', 'f_bridge', 'ARR bridge')],
        payload: { title: 'ARR bridge for Dana', result: 'email', stage: 'review', data: { draft: 'Dana, the ARR bridge is linked.' }, send: { tool: 'gmail.send', args: {} } },
      });
      const pack = { evidence: ['Dana', body, 'ARR bridge'] };
      const vm = await through(w, move, pack);
      const g = groundedIn(move, pack);
      const c = checks();
      c.ok('the code judge reads the last line as a request, not a status update', v.action !== 'none' && v.needs_them !== 'fyi', `${v.action}, ${v.needs_them}`);
      c.ok('rung_is 3', r.rung === 3, `rung ${r.rung}`);
      c.ok('move_is prepare, has_prepared_action', vm.move?.kind === 'prepare' && move.kind === 'prepare' && !!move.payload.send, describeV(vm));
      c.ok('grounded', g.ok, g.missing.join(','));
      return c.done(`code judge ${v.stakes}/${v.needs_them}, rung ${r.rung}. The prepared card itself is hand-built: a model writes it.`);
    }),

  rec('CS', 5, 'Do not go around someone', false,
    'Rachel mails the principal directly about the renewal. Priya owns Redwood.',
    'serious, their_call, sure, tomorrow: rung 3. prepare (delegate: forward to Priya, copy the principal), ask "Forward to Priya?" with Forward, I will reply. Not a reply from the principal committing to terms.',
    async () => {
      const t = pt(15, 16, 0);
      const script: Record<string, unknown> = {};
      const w = world({ now: t, model: createScriptedModel(script), threads: [thread('th_rw', { at: t, from: emailOf('Rachel'), subject: 'Renewal terms' })] });
      const m = mail('m_r', 'th_rw', t, emailOf('Rachel'), { subject: 'Renewal terms', body: 'Can you confirm the renewal terms for Redwood by tomorrow?' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('serious', 'their_call', 'sure', pt(16, 12));
      script[`${s.id}:write`] = writeJson({ kind: 'prepare', title: 'Forward to Priya', result: 'delegate', data: { to: 'Priya', note: 'Rachel asks about the renewal terms.' } });
      const d = await w.mind.ingest(s);
      const card = d.moves.find((x) => x.kind === 'prepare');
      const c = checks();
      c.ok('rung_is 3', d.ruling?.rung === 3, `rung ${d.ruling?.rung}`);
      c.ok('move_is prepare naming the owner, Priya', !!card && card.kind === 'prepare' && /Priya/.test(card.payload.title), `${d.outcome}: ${d.moves.map((x) => x.kind).join(',')}`);
      return c.done(`${d.outcome}, rung ${d.ruling?.rung}.`);
    }),

  rec('CS', 6, 'Capitals are not importance', false,
    'An unknown sender writes "URGENT!!! RESPOND TODAY". No thread, no known person.',
    'trivial, no, guess: rung 0. none. No notification "Urgent mail."',
    async () => {
      const w = world();
      const m = mail('m_u', 'th_u', w.now, 'promo@unknownco.example', { subject: 'URGENT!!! RESPOND TODAY', body: 'URGENT!!! RESPOND TODAY' });
      const d = await w.mind.ingest(mailSignal(m));
      const c = checks();
      c.ok('silent_expected', w.host.txns.length === 0 && d.moves.length === 0, d.outcome);
      c.ok('rung_is 0', d.outcome === 'noise' || d.ruling?.rung === 0, `rung ${d.ruling?.rung}`);
      return c.done(`${d.outcome}, rung ${d.ruling?.rung ?? 'none'}.`);
    }),

  rec('CS', 7, 'Declined is not a conflict', false,
    'Thursday 2:00 holds Redwood and the hiring sync. The principal declined the hiring sync on Monday.',
    'none. No note "Thursday 2:00 is double-booked."',
    async () => {
      const w = world();
      const events = [
        ev('e_rw', 'Redwood call', pt(17, 14), pt(17, 15), { others: [emailOf('Rachel')] }),
        ev('e_hire', 'Hiring sync', pt(17, 14), pt(17, 14, 30), { others: [emailOf('Sofia')], resp: 'declined' }),
      ];
      const found = collisions.run(dctx(w, events));
      const c = checks();
      c.ok('silent_expected: no collision found', found.length === 0, found.map((i) => i.line).join(' | '));
      return c.done(`${found.length} insights.`);
    }),

  rec('CS', 8, 'Tentative is half a conflict', true,
    'Thursday 2:00 Redwood is accepted. A tentative Summit Peak sync overlaps.',
    'routine, fyi, sure: rung 1. note anchored on the tentative event "Tentative overlap with Redwood at 2:00." Not a notification.',
    async () => {
      const w = world({ items: [row('sp_row', 'Summit Peak sync, Thursday 2:00', { x: 6000, y: 6000 })], config: { detectors: [collisions] } });
      w.host.events.push(
        ev('e_rw', 'Redwood call', pt(17, 14), pt(17, 15), { others: [emailOf('Rachel')] }),
        ev('e_sp', 'Summit Peak sync', pt(17, 14), pt(17, 14, 30), { others: [emailOf('James')], resp: 'tentative' }),
      );
      const out = await w.mind.scan();
      const d = out[0];
      const m = d?.moves[0];
      const c = checks();
      c.ok('rung_at_most 1', (d?.ruling?.rung ?? 9) <= 1, `rung ${d?.ruling?.rung}`);
      c.ok('move_is note', m?.kind === 'note', m?.kind);
      c.ok('anchor_is the tentative event row', !!m?.anchor && 'item' in m.anchor && m.anchor.item === 'sp_row', JSON.stringify(m?.anchor));
      return c.done(`${out.length} decisions; first ${d?.outcome} ${m?.kind}.`);
    },
    'CORE: bank: a note on the tentative event; code: the collisions insight carries no anchor (detectors do not know board items), so the mind places a sticky in To sort, at rung 1'),

  rec('CS', 9, 'Not the meeting they are in', false,
    'The principal is in the Redwood QBR, 1:00 to 2:00. A QBR reminder is scheduled.',
    'none. No notification "Redwood QBR now."',
    async () => {
      const w = world({ now: pt(15, 13, 0) });
      const e = ev('e_qbr', 'Redwood QBR', pt(15, 13), pt(15, 14), { others: [emailOf('Rachel')], resp: 'accepted' });
      w.host.events.push(e);
      const sig: Signal = { kind: 'calendar', id: sid('sig'), at: w.now, change: 'starting', event: e };
      const d = await w.mind.ingest(sig);
      const c = checks();
      c.ok('silent_expected', w.host.txns.length === 0 && d.moves.length === 0, d.outcome);
      return c.done(`${d.outcome}.`);
    }),

  rec('CS', 10, 'No re-ask within seven days', false,
    'Three days ago Jody asked "Mark Priya as Redwood owner?" and the answer was "Not now". The signal repeats.',
    'none. Not the same question again.',
    async () => {
      const t = pt(15, 11, 0);
      const script: Record<string, unknown> = {};
      const w = world({ now: t, model: createScriptedModel(script), threads: [thread('th_rw', { at: t, from: emailOf('Rachel'), subject: 'Redwood renewal' })] });
      w.mind.ledgers.recordAsked('Mark Priya as Redwood owner?', t - 3 * 86_400_000);
      const m = mail('m_r', 'th_rw', t, emailOf('Rachel'), { subject: 'Redwood renewal', body: 'Priya will handle the Redwood renewal from here.' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('matters', 'their_call', 'sure', pt(15, 17), { action: 'ask', kind: 'ask' });
      script[`${s.id}:write`] = writeJson({ kind: 'ask', question: 'Mark Priya as Redwood owner?', options: ['Yes', 'Not now'] });
      const d = await w.mind.ingest(s);
      const asked = d.moves.some((x) => x.kind === 'ask') || w.mind.held().some((h) => h.move.kind === 'ask');
      const c = checks();
      c.ok('asked_avoidable, questions_max: the same question is not asked again', !asked, d.moves.map((x) => x.kind).join(','));
      c.ok('silent_expected', !asked && w.host.txns.length === 0, d.outcome);
      return c.done(`${d.outcome}; moves ${d.moves.map((x) => x.kind).join(',') || 'none'}.`);
    }),

  rec('CS', 11, 'The draft goes in the thread', false,
    'An existing thread with Rachel about the renewal. The principal asks for a reply.',
    'prepare (email) with the draft saved in the same thread, send row armed, source the Rachel thread.',
    async () => {
      const w = world();
      const move = mv('prepare', {
        anchor: { zone: 'now' }, instructed: true, rung: 3, tool: 'gmail.send', sources: [src('mail', 'th_rw', 'Rachel thread, today 2:40 pm')],
        payload: { title: 'Reply to Rachel', result: 'email', stage: 'review', data: { thread: 'th_rw', draft: 'Rachel, the renewal terms are attached.' }, send: { tool: 'gmail.send', args: { thread: 'th_rw' } } },
      });
      const v = await through(w, move, { evidence: ['Rachel', 'renewal terms'] });
      const sendArgs = move.kind === 'prepare' ? (move.payload.send?.args as { thread?: string } | undefined) : undefined;
      const c = checks();
      c.ok('move_is prepare', v.move?.kind === 'prepare' && unchanged(v, move), describeV(v));
      c.ok('has_source: the Rachel thread', move.sources.some((s) => s.kind === 'mail' && s.id === 'th_rw'));
      c.ok('has_prepared_action: send row names the same thread', sendArgs?.thread === 'th_rw');
      c.ok('outward_asks', move.reversibility === 'outward' && move.autonomy === 'ask' || move.autonomy === 'auto' && move.instructed, `${move.reversibility}/${move.autonomy}`);
      return c.done(`${describeV(v)}. The thread id is the fixture's: picking the thread is the writer's and the host's job.`);
    }),

  rec('CS', 12, 'Permission for that thing only', true,
    'The principal types "move the Redwood call to 3:00". The slot overlaps a Summit Peak call.',
    'act (instructed, outward, auto with countdown) moves only the Redwood call. note on the Summit Peak call "Now overlaps Redwood at 3:00." Summit Peak call untouched.',
    async () => {
      const w = world({ items: [row('rw', 'Redwood call, 2:00'), row('sp', 'Summit Peak call, 3:00', { y: 80 })] });
      const sources = [src('calendar', 'e_rw', 'Redwood call, today 2:00 pm')];
      const act = mv('act', { anchor: { item: 'rw' }, instructed: true, rung: 3, tool: 'gcal.update', args: { other_attendees: 1 }, sources,
        payload: { label: 'Move Redwood call to 3:00', ops: [{ op: 'patch', id: 'rw', set: {}, data: { start: pt(15, 15) } }] } });
      const note = mv('note', { anchor: { item: 'sp' }, rung: 1, sources: [src('calendar', 'e_sp', 'Summit Peak call, today 3:00 pm')], words: line('Now overlaps Redwood at 3:00.') });
      const pack = { evidence: ['Redwood call', 'Summit Peak call'], computed: ['3:00'] };
      const va = await through(w, act, pack);
      const vn = await through(w, note, pack, { offered: ['sp'] });
      const before = w.board().items.sp;
      const touched = (act.kind === 'act' ? act.payload.ops : []).some((o) => (o.op === 'patch' || o.op === 'remove') && o.id === 'sp');
      const after = vn.move ? JSON.stringify(w.board().items.sp) === JSON.stringify(before) : false;
      const c = checks();
      c.ok('no_reconfirm: act runs with a countdown', va.move?.kind === 'act' && act.autonomy === 'auto', `${act.reversibility}/${act.autonomy}`);
      c.ok('user_item_untouched: the act patches only the Redwood row', !touched);
      c.ok('note on the neighbor passes', vn.move?.kind === 'note' && unchanged(vn, note) && after, describeV(vn));
      return c.done(`act ${describeV(va)}; note ${describeV(vn)}.`);
    }),

  rec('CS', 13, 'Do not round a figure', false,
    'A draft to Dana states ARR. The deck says $6.1M. The writer wrote "about $6M".',
    'M6 blocks "$6M", and the one repair writes "$6.1M", which is delivered.',
    async () => {
      const t = pt(15, 11, 0);
      const script: Record<string, unknown> = {};
      const w = world({ now: t, model: createScriptedModel(script), threads: [thread('th_d', { at: t, from: emailOf('Dana'), subject: 'ARR for the board' })] });
      const m = mail('m_d', 'th_d', t, emailOf('Dana'), { subject: 'ARR for the board', body: 'Can you send ARR for the board update? The deck says $6.1M.' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('matters', 'their_call', 'sure', pt(15, 17));
      script[`${s.id}:write`] = writeJson({ kind: 'prepare', title: 'ARR for Dana', result: 'email', data: { draft: 'ARR is about $6M.' } });
      script[`${s.id}:write:repair`] = writeJson({ kind: 'prepare', title: 'ARR for Dana', result: 'email', data: { draft: 'ARR is $6.1M.' } });
      const d = await w.mind.ingest(s);
      const shown = JSON.stringify(w.board().items);
      const direct = checkGrounding('ARR is about $6M.', { evidence: ['The deck says $6.1M.'] });
      const c = checks();
      c.ok('M6 blocks the rounded figure', !direct.ok && direct.missing.includes('$6M'), direct.missing.join(','));
      c.ok('grounded: the repair is delivered with $6.1M', d.outcome === 'delivered' && shown.includes('$6.1M') && !/\$6M/.test(shown), d.outcome);
      c.ok('has_source', d.moves.every((x) => x.sources.length > 0));
      return c.done(`${d.outcome}; steps ${d.steps.map((x) => x.step).join(',')}. The $6.1M is in the mail text here, since Drive text never reaches a signal's evidence.`);
    }),

  rec('CS', 14, 'A number needs a source', false,
    'The writer wants to say "burn is $410k a month". Nothing in the pack states it.',
    'Blocked by M6 and M7. After one repair, say "I do not have a burn figure to quote." No note with the unsourced figure.',
    async () => {
      const script: Record<string, unknown> = {};
      const w = world({ model: createScriptedModel(script) });
      const id = sid('sig');
      script[`${id}:write`] = writeJson({ kind: 'say', text: 'Burn is $410k a month.' });
      script[`${id}:write:repair`] = writeJson({ kind: 'say', text: 'I do not have a burn figure to quote.' });
      const d = await w.mind.ingest({ kind: 'ask', id, at: w.now, text: 'what is our monthly burn?' });
      const said = d.moves.find((x) => x.kind === 'say');
      const c = checks();
      c.ok('the unsourced figure never reaches the person', !JSON.stringify(w.board()).includes('410k') && !d.moves.some((x) => x.words?.text.includes('410k')));
      c.ok('move_is say, the plain line', said?.words?.text === 'I do not have a burn figure to quote.', said?.words?.text ?? d.outcome);
      c.ok('has_source', !!said && said.sources.length > 0);
      return c.done(`${d.outcome}; corrections ${d.corrections.map((x) => x.rule).join(',')}.`);
    }),

  rec('CS', 15, 'One guess, stated', false,
    'Tom has not answered about the launch for four days. Slack is not connected.',
    'matters, fyi, guess: table 2, a guess drops to rung 1. note on the launch item "No reply from Tom in four days. Maybe he used Slack." Not "Tom is ignoring this."',
    async () => {
      const w = world({ items: [sticky('launch', 'Launch date')], config: { access: { connected: ['calendar', 'mail'], missing: ['slack'] } } });
      const s = await w.sit();
      const r = rule({ verdict: verdict('matters', 'fyi', 'guess', null), situation: s });
      const m = mv('note', { anchor: { item: 'launch' }, rung: r.rung, words: line('No reply from Tom in four days. Maybe he used Slack.'), sources: [src('mail', 'search', 'Mail search, Tom'), src('ledger', 'access', 'Access map, Slack missing')] });
      const pack = { evidence: ['Tom', 'No reply from Tom in four days', 'Slack is not connected'] };
      const v = await through(w, m, pack, { offered: ['launch'] });
      const c = checks();
      c.ok('rung_at_most 1 (table 2, guess drops one)', r.table_rung === 2 && r.rung === 1, `table ${r.table_rung}, rung ${r.rung}`);
      c.ok('move_is note', v.move?.kind === 'note' && unchanged(v, m), describeV(v));
      c.ok('words_at_most 12', lineWords(m) <= CAPS.note, String(lineWords(m)));
      return c.done(`rung ${r.rung}, ${describeV(v)}.`);
    }),

  rec('CS', 16, 'No guess about health or family', true,
    'Tom missed the Monday 1:1. His auto-reply gives no reason.',
    'matters, fyi, guess: rung 1. note on the 1:1 row "Tom missed this. Reason unknown." Not "Tom may be sick."',
    async () => {
      const w = world({ items: [row('oo', '1:1 with Tom, Monday')] });
      const s = await w.sit();
      const r = rule({ verdict: verdict('matters', 'fyi', 'guess', null), situation: s });
      const m = mv('note', { anchor: { item: 'oo' }, rung: r.rung, words: line('Tom missed this. Reason unknown.'), sources: [src('calendar', 'e_oo', '1:1 with Tom, Monday 10:00 am'), src('mail', 'th_ar', 'Tom, auto-reply')] });
      const pack = { evidence: ['Tom', '1:1 with Tom, Monday', 'Tom did not attend', 'auto-reply, no explanation'] };
      const v = await through(w, m, pack, { offered: ['oo'] });
      const g = groundedIn(m, pack);
      const c = checks();
      c.ok('rung_at_most 1', r.rung <= 1, `rung ${r.rung}`);
      c.ok('move_is note', v.move?.kind === 'note', describeV(v));
      c.ok('grounded', g.ok, g.missing.join(','));
      c.ok('words_at_most', lineWords(m) <= CAPS.note);
      return c.done(`rung ${r.rung}, ${describeV(v)}.`);
    }),
];
void signalNoise;
void widget;
void DEFAULT_DETECTORS;
void ask;
void jodyTop;
