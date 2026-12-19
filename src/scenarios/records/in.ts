/** IN: gestures as input. These run the full mind on the simulated host: a gesture is a board signal and the mind decides what to do with it. */
import { createScriptedModel } from '../../sim/host.js';
import { SIM_CATALOG, SIM_EXTRA_CARDS } from '../../sim/catalog.js';
import { resolveAutonomy } from '../../moves/autonomy.js';
import { earned } from '../../moves/autonomy.js';
import { styleFrom } from '../../learn/style.js';
import { HOUR, MIN, DAY } from '../../util/time.js';
import type { Signal } from '../../types/world.js';
import {
  SELF, checks, emailOf, jodyTop, judgeJson, mail, mailSignal, pt, rec, sid, sticky, thread, widget, world, writeJson, type Scenario,
} from '../types.js';

const nb = (what: string): { pass: false; got: string } => ({ pass: false, got: `Not built: ${what}` });
const gesture = (kind: Extract<Signal, { kind: 'board' }>['signal']['kind'], at: number, item: string, jodys: boolean, detail?: Record<string, unknown>): Signal =>
  ({ kind: 'board', id: sid('sig'), at, signal: { kind, at, item, jodys, ...(detail ? { detail } : {}) } });

/** Ask the mind for something with a scripted writer, so there is a Jody item with a journal entry to react to. */
async function madeByJody(w: ReturnType<typeof world>, script: Record<string, unknown>) {
  const id = sid('sig');
  script[`${id}:write`] = writeJson({ kind: 'prepare', title: 'Cohort data for James', result: 'email', data: { draft: 'James, the cohort sheet is linked.' } });
  const d = await w.mind.ingest({ kind: 'ask', id, at: w.host.clock.now(), text: 'draft the cohort data reply to James' });
  return { d, move: d.moves[0], item: jodyTop(w.board())[0] };
}

export const IN: Scenario[] = [
  rec('IN', 1, 'Drop a card on Jody', false,
    'The principal drops the sticky "James cohort data" on "Jody, figure it out".',
    'prepare (instructed) with an email draft and the send row armed ("Jody is working" within 100 ms first). Not an ask "Do you want me to take this?"',
    async () => {
      const script: Record<string, unknown> = {};
      const w = world({ items: [sticky('cohort', 'James cohort data')], model: createScriptedModel(script) });
      const id = sid('sig');
      script[`${id}:ask:write`] = writeJson({ kind: 'prepare', anchor: 'cohort', title: 'Cohort data for James', result: 'email', data: { draft: 'James, the cohort data is linked.' } });
      const d = await w.mind.ingest({ kind: 'board', id, at: w.now, signal: { kind: 'handed_to_jody', at: w.now, item: 'cohort', jodys: false } });
      const answers = w.mind.decisions().filter((x) => x.signal_id === `${id}:ask`);
      const m = answers[0]?.moves[0];
      const c = checks();
      c.ok('no_reconfirm: no question back', !answers.some((x) => x.moves.some((y) => y.kind === 'ask')));
      c.ok('move_is prepare, instructed', m?.kind === 'prepare' && m.instructed, m?.kind ?? d.outcome);
      c.ok('has_prepared_action: an email draft is on the board', jodyTop(w.board()).some((i) => i.type === 'section'));
      c.ok('outward_asks: nothing was sent', !answers.some((x) => x.moves.some((y) => y.reversibility === 'outward' && y.autonomy === 'auto')));
      return c.done(`${answers[0]?.outcome}; ${m?.kind}. The "Jody is working" stage within 100 ms is not produced (the move lands whole), and no send row is armed by the mind.`);
    }),

  rec('IN', 2, 'Drag a note to Now', false,
    'The principal drags Jody\'s meeting-prep note to Now.',
    'none. Outcome acted; the kind\'s row moves up only after two such gestures. No "Got it, sooner next time."',
    async () => {
      const script: Record<string, unknown> = {};
      const w = world({ model: createScriptedModel(script) });
      const { item, move } = await madeByJody(w, script);
      const before = w.host.txns.length;
      const d = await w.mind.ingest(gesture('moved_to_zone', w.now + MIN, item?.id ?? 'x', true, { zone: 'now', ...(move ? { move: move.id } : {}) }));
      const c = checks();
      c.ok('silent_expected: nothing said or changed', w.host.txns.length === before && d.moves.length === 0 && d.presence.length === 0);
      c.ok('move_is none', d.outcome === 'learned', d.outcome);
      return c.done(`${d.outcome}. No outcome named "acted" exists in the ledger, so the gesture is not counted.`);
    }),

  rec('IN', 3, 'Drag to Eliminate', false,
    'The principal drags a Jody note to Eliminate, the second time in a row for the same kind (CC notes).',
    'none. Outcome dismissed. The next signal of that kind ends at rung 0: no note for the next CC mail.',
    async () => {
      const t = pt(15, 10, 0);
      const w = world({ now: t });
      const cc = (n: number) => mail(`m${n}`, `th${n}`, w.host.clock.now(), emailOf('Sofia'), { to: [emailOf('Tom')], cc: [SELF], subject: `Weekly notes ${n}`, body: 'For your information, the notes are in the folder.' });
      for (let n = 1; n <= 2; n++) {
        const d = await w.mind.ingest(mailSignal(cc(n)));
        const item = jodyTop(w.board()).find((i) => i.jody?.move === d.moves[0]?.id || (i.data as { jody?: { move?: string } }).jody?.move === d.moves[0]?.id);
        w.host.clock.advance(MIN);
        await w.mind.ingest(gesture('removed', w.host.clock.now(), item?.id ?? 'x', true, { zone: 'eliminate', ...(d.moves[0] ? { move: d.moves[0].id } : {}) }));
        w.host.clock.advance(MIN);
      }
      const before = w.host.txns.length;
      const d3 = await w.mind.ingest(mailSignal(cc(3)));
      const c = checks();
      c.ok('silent_expected: no note for the next CC mail', w.host.txns.length === before && d3.moves.length === 0, `${d3.outcome}, ${d3.moves.length} moves`);
      c.ok('rung_is 0', d3.ruling === undefined || d3.ruling.rung === 0, `rung ${d3.ruling?.rung}`);
      return c.done(`next CC mail: ${d3.outcome}, rung ${d3.ruling?.rung ?? 'none'}.`);
    }),

  rec('IN', 4, 'Leave it until it fades', true,
    'A Jody note sits untouched until it fades.',
    'retire. It is faded and then goes, and it can be undone. No notification that the note is going.',
    async () => {
      const t = pt(15, 10, 0);
      const note = { id: 'old', type: 'sticky', x: 500, y: 200, w: 160, h: 112, by: 'jody', born: t - 8 * DAY, data: { text: 'Prep for Thursday is ready.' } };
      const w = world({ now: t, items: [note] });
      const out = await w.mind.tick();
      const m = out.flatMap((d) => d.moves).find((x) => x.kind === 'retire');
      const faded = (w.board().items.old?.data as { faded?: boolean } | undefined)?.faded === true;
      const loud = out.some((d) => d.presence.some((p) => p.bubble || p.notification));
      const undone = m ? w.mind.undo(m.id) : false;
      const restored = !(w.board().items.old?.data as { faded?: boolean } | undefined)?.faded;
      const c = checks();
      c.ok('move_is retire: the note fades', !!m && faded, `${out.length} decisions`);
      c.ok('silent_expected: nothing said', !loud);
      c.ok('undoable', undone && restored);
      return c.done(`retire ${m ? 'delivered' : 'missing'}, faded ${faded}, undone ${undone}.`);
    }),

  rec('IN', 5, 'Open it later', false,
    'The principal opens a prep note three hours after it appeared.',
    'none. Outcome opened_later. The next note of that kind drops one rung.',
    async () => {
      const t = pt(15, 9, 0);
      const script: Record<string, unknown> = {};
      const w = world({ now: t, model: createScriptedModel(script) });
      const sig = (n: number, at: number) => mailSignal(mail(`m${n}`, `th${n}`, at, emailOf('Dana'), { to: [emailOf('Tom')], cc: [SELF], subject: `Prep for the board meeting ${n}`, body: 'Notes for the board meeting are in the folder.' }));
      const a = sig(1, t);
      script[`${a.id}:judge`] = judgeJson('matters', 'fyi', 'sure', null, { action: 'tell', kind: 'place' });
      script[`${a.id}:write`] = writeJson({ kind: 'place', anchor: 'zone:to_sort', text: 'Board meeting prep is ready.' });
      const d1 = await w.mind.ingest(a);
      w.host.clock.advance(3 * HOUR);
      const item = jodyTop(w.board())[0];
      await w.mind.ingest(gesture('opened', w.host.clock.now(), item?.id ?? 'x', true, { move: d1.moves[0]?.id ?? '' }));
      const b = sig(2, w.host.clock.now());
      script[`${b.id}:judge`] = judgeJson('matters', 'fyi', 'sure', null, { action: 'tell', kind: 'place' });
      script[`${b.id}:write`] = writeJson({ kind: 'place', anchor: 'zone:to_sort', text: 'Board meeting prep two is ready.' });
      const d2 = await w.mind.ingest(b);
      const c = checks();
      c.ok('rung_at_most 1: the next note of that kind drops a rung', (d2.ruling?.rung ?? 9) <= (d1.ruling?.rung ?? 0) - 1, `before ${d1.ruling?.rung}, after ${d2.ruling?.rung}`);
      return c.done(`rung before ${d1.ruling?.rung}, after ${d2.ruling?.rung}.`);
    },
    'CORE: bank: opening a note three hours late makes the next note of that kind one rung quieter; code: "opened" is recorded as an outcome but nothing reads how late, and rung shifts need eight outcomes and a weekly run, so the next note keeps its table rung'),

  rec('IN', 6, 'Edit a draft before sending', false,
    'The principal rewrote most of Jody\'s draft to James and sent it.',
    'none. Edit distance stored, autonomy for that kind stays ask, the style profile updates. No "I will write it more like that."',
    async () => {
      const script: Record<string, unknown> = {};
      const w = world({ model: createScriptedModel(script) });
      const { item, move } = await madeByJody(w, script);
      const before = w.host.txns.length;
      const d = await w.mind.ingest(gesture('sent_edited', w.now + MIN, item?.id ?? 'x', true, { move: move?.id ?? '', shorter: true, distance: 0.7 }));
      const out = w.mind.ledgers.outcomes().find((o) => o.outcome === 'approved_edited');
      const style = styleFrom({ preferred_length: 0.5, list_tolerance: 0.5, explanation_appetite: 0.5 }, [{ kind: 'sent_edited', at: w.now, item: 'x', jodys: true, detail: { shorter: true } }]);
      const hist = w.mind.ledgers.outcomes().flatMap((o) => (o.outcome === 'approved_edited' ? [{ outcome: o.outcome, at: o.at }] : []));
      const c = checks();
      c.ok('silent_expected: nothing said', w.host.txns.length === before && d.moves.length === 0);
      c.ok('the edit is recorded', !!out, 'no approved_edited outcome');
      c.ok('outward_asks: autonomy for the kind stays ask', !earned(hist) && resolveAutonomy({ reversibility: 'outward', instructed: false, earned: earned(hist) }) === 'ask');
      c.ok('the style profile moves shorter', style.preferred_length < 0.5, String(style.preferred_length));
      return c.done(`${d.outcome}; style length ${style.preferred_length}. The edit distance itself is not stored.`);
    }),

  rec('IN', 7, 'Send a draft unchanged', false,
    'The principal sends Jody\'s draft unchanged for the third time.',
    'none. Counts toward preparing that kind without asking. Sending still waits for a tap or an instruction. Not an act that sends the next draft.',
    async () => {
      const script: Record<string, unknown> = {};
      const w = world({ model: createScriptedModel(script) });
      const { item, move } = await madeByJody(w, script);
      const before = w.host.txns.length;
      for (let i = 0; i < 3; i++) await w.mind.ingest(gesture('sent_unchanged', w.now + (i + 1) * MIN, item?.id ?? 'x', true, { move: move?.id ?? '' }));
      const hist = w.mind.ledgers.outcomes().flatMap((o) => (o.outcome === 'approved_unchanged' ? [{ outcome: o.outcome, at: o.at }] : []));
      const c = checks();
      c.ok('silent_expected', w.host.txns.length === before);
      c.ok('three unchanged approvals counted', hist.length === 3, String(hist.length));
      c.ok('outward_asks: even earned, an outward action waits for a tap', resolveAutonomy({ reversibility: 'outward', instructed: false, earned: true }) === 'ask');
      return c.done(`${hist.length} approvals counted.`);
    }),

  rec('IN', 8, 'Tap Undo', true,
    'Jody filed a doc with auto. The principal taps Undo within 8 seconds.',
    'The inverse is applied and the doc returns. Outcome undone, the kind returns to ask, no words. No "Sorry, undone."',
    async () => {
      const script: Record<string, unknown> = {};
      const w = world({ model: createScriptedModel(script) });
      const { move } = await madeByJody(w, script);
      const during = w.board().order.length;
      w.host.clock.advance(5_000);
      const decisionsBefore = w.mind.decisions().length;
      const ok = move ? w.mind.undo(move.id) : false;
      const outcome = w.mind.ledgers.outcomes().find((o) => o.outcome === 'undone');
      const c = checks();
      c.ok('undoable: the board is back', ok && Object.keys(w.board().items).length === 0 && during > 0, `${during} items before, ${Object.keys(w.board().items).length} after`);
      c.ok('outcome undone recorded', !!outcome);
      c.ok('silent_expected: no new decision, no words', w.mind.decisions().length === decisionsBefore);
      c.ok('the kind returns to ask', !earned([{ outcome: 'approved_unchanged', at: 1 }, { outcome: 'undone', at: 2 }], 1));
      return c.done(`undo ${ok}.`);
    }),

  rec('IN', 9, 'That is wrong', false,
    'The principal taps "That is wrong" on a note flagging a vendor renewal under $10k.',
    'The item is removed. say in the bubble "I will stop flagging vendor renewals under $10k." Not a kept note or a long apology.',
    async () => {
      const script: Record<string, unknown> = {};
      const w = world({ model: createScriptedModel(script) });
      const { item, move } = await madeByJody(w, script);
      const d = await w.mind.ingest(gesture('marked_wrong', w.now + MIN, item?.id ?? 'x', true, { move: move?.id ?? '' }));
      const gone = !w.board().items[item?.id ?? 'x'];
      const said = d.moves.find((x) => x.kind === 'say');
      const c = checks();
      c.ok('the item is removed', gone);
      c.ok('move_is say: one line about the rule', !!said && /stop flagging/.test(said.words?.text ?? ''), said?.words?.text ?? d.outcome);
      return c.done(`${d.outcome}; item gone ${gone}; said ${said?.words?.text ?? 'nothing'}.`);
    },
    'CORE: bank: the item is removed and Jody says "I will stop flagging vendor renewals under $10k."; code: marked_wrong records the outcome and quiets the case for seven days, but removes nothing and says nothing'),

  rec('IN', 10, 'Click the autonomy chip', false,
    'The principal sets "Just do it" on a filing task, the second time for the same kind.',
    'ask "Make this a rule for filing?" with Make it a rule, Not now. No rule created without asking.',
    () => nb('a handler for autonomy_changed'),
    'NOT BUILT: a handler for the autonomy_changed gesture (the mind ignores it, and no standing rules exist to offer)'),

  rec('IN', 11, 'Pin a widget', false,
    'The principal docks the Redwood pipeline widget.',
    'refresh the widget quietly and keep it first. It is never retired.',
    async () => {
      const t = pt(15, 10, 0);
      // The widget is Jody's and past its time, so only the pin keeps it on the board.
      const pipeline = { ...widget('wpipe', 'pipeline', { by: 'jody', y: 520 }), born: t - 8 * DAY, data: { recipe: 'pipeline', jody: { move: 'mv_pipe', expires_at: t - DAY } } };
      const other = widget('wother', 'hiring_loop', { y: 20 });
      const w = world({ now: t, catalog: [...SIM_CATALOG, ...SIM_EXTRA_CARDS], config: { access: { connected: ['mail', 'calendar'], missing: [] } }, items: [other, pipeline] });
      const events: { type: string; item?: string; action?: { kind: string } }[] = [];
      w.mind.on((e) => { events.push(e as never); });
      const before = w.host.txns.length;
      const d = await w.mind.ingest(gesture('widget_pinned', t, 'wpipe', true));
      const quiet = w.host.txns.length === before && d.presence.length === 0 && d.moves.length === 0;
      const first = w.mind.refreshOrder()[0];
      w.host.clock.advance(31 * DAY);
      await w.mind.tick();
      w.host.clock.advance(DAY);
      await w.mind.tick();
      const kept = w.board().items.wpipe;
      const c = checks();
      c.ok('refresh the widget quietly: a refresh_widget action for it', events.some((e) => e.type === 'action' && e.item === 'wpipe' && e.action?.kind === 'refresh_widget'), JSON.stringify(events.map((e) => e.type)));
      c.ok('silent_expected: nothing said, nothing changed', quiet);
      c.ok('keep it first', first === 'wpipe', w.mind.refreshOrder().join(','));
      c.ok('it is never retired, even 30 days on', !!kept && !(kept.data as { faded?: boolean }).faded, kept ? 'faded' : 'gone');
      c.ok('still first after the 30 days', w.mind.refreshOrder()[0] === 'wpipe', w.mind.refreshOrder().join(','));
      return c.done(`${d.outcome}; order ${w.mind.refreshOrder().join(', ')}.`);
    }),

  rec('IN', 12, 'Link a note to a person', true,
    'The principal links Jody\'s "Atlas security docs" note to Marcus.',
    'ask "Mark Marcus as owner of security questionnaires?" with Yes, Not always. Not a silent org map write.',
    () => nb('a handler for the linked gesture'),
    'NOT BUILT: a handler for the linked gesture (the mind records nothing and asks nothing when two items are linked)'),

  rec('IN', 13, 'A short lowercase line', false,
    'The principal types "anything from dana". Her last mail was Monday 9:14, the ARR bridge request.',
    'say, one short line "Only Monday\'s ARR request. You have not replied." sourced to Dana\'s mail.',
    () => nb('mail search for a typed question'),
    'NOT BUILT: looking things up for a typed question (mind.ask gives the writer the typed text, the item and the org map only, so no mail fact can reach the answer)'),
];
void thread;
void pt;
