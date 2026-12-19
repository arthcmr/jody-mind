/**
 * WG: widget fluency. The mind reads the board's widgets, adds one from the library when it earns
 * its place (with a note on it, one a day), adds one when asked, and never overrides the person. The cases come from
 * docs/PHASE_I_BOARD_FLUENCY.md section 8. Each record builds a board with a widget catalog and asks the real code.
 */
import { createScriptedModel } from '../../sim/host.js';
import { SIM_CATALOG, SIM_EXTRA_CARDS, syntheticCatalog } from '../../sim/catalog.js';
import { compile } from '../../moves/compile.js';
import { applyOps } from '../../moves/ops.js';
import { shortlistWidgets } from '../../catalog/shortlist.js';
import { DAY, HOUR, MIN } from '../../util/time.js';
import type { WidgetCard } from '../../types/catalog.js';
import type { ValidateContext } from '../../moves/validate.js';
import { validate } from '../../moves/validate.js';
import { DEFAULT_BUDGETS } from '../../judge/rung.js';
import type { Item } from '../../types/board.js';
import type { Signal } from '../../types/world.js';
import {
  SELF, checks, emailOf, ev, judgeJson, line, mail, src, mailSignal, mv, pt, rec, sid, thread, verdict, widget, world, writeJson, wordCount, type Scenario, type World,
} from '../types.js';

const CATALOG: WidgetCard[] = [...SIM_CATALOG, ...SIM_EXTRA_CARDS];
const MAIL_ONLY = { connected: ['mail', 'calendar'], missing: [] as string[] };
const ALL_CONNECTED = { connected: ['mail', 'calendar', 'drive'], missing: [] as string[] };

const gesture = (kind: 'widget_pinned' | 'widget_removed' | 'widget_added', at: number, item: string, jodys: boolean, detail?: Record<string, unknown>): Signal =>
  ({ kind: 'board', id: sid('sig'), at, signal: { kind, at, item, jodys, ...(detail ? { detail } : {}) } });

/** The rules a validation reads when the host has a catalog. */
async function widgetCtx(w: World, rest: { proposed_today?: number; shortlist?: string[]; catalog?: WidgetCard[]; evidence?: string[] } = {}): Promise<ValidateContext> {
  const cards = rest.catalog ?? CATALOG;
  return {
    board: w.board(), situation: await w.sit(), budgets: DEFAULT_BUDGETS, offered: [], evidence: { evidence: rest.evidence ?? [], computed: [], allow: ['Alex Rivera', 'Jody'] },
    widgets: { card: (k) => cards.find((c) => c.key === k), shortlist: rest.shortlist ?? [], proposed_today: rest.proposed_today ?? 0 },
  };
}

const renewalMail = (n: number, thread_id: string, at: number, from = 'Rachel', subject = 'Redwood renewal terms') =>
  mail(`m${n}`, thread_id, at, emailOf(from), { subject, body: 'Can you confirm the renewal terms for Redwood before Friday?' });

const widgetItems = (b: { items: Record<string, Item> }): Item[] => Object.values(b.items).filter((i) => i.type === 'widget');
const proposals = (b: { items: Record<string, Item> }): Item[] => Object.values(b.items).filter((i) => i.type === 'proposal');
/** Space between two boxes, zero when they touch or overlap. */
const gap = (a: Item, b: Item): number => {
  const dx = Math.max(0, Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)));
  const dy = Math.max(0, Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)));
  return Math.hypot(dx, dy);
};

export const WG: Scenario[] = [
  rec('WG', 1, 'Add a widget for a renewal, with a note', false,
    'A renewal case opens; the pipeline widget is in the catalog, mail is connected, no widget was added today.',
    'One widget move, added at once (no proposal) near the case\'s note, with a note of 12 words at most on the widget, and one undo that takes both back.',
    async () => {
      const t = pt(15, 9, 0);
      const script: Record<string, unknown> = {};
      const w = world({
        now: t, catalog: CATALOG, config: { access: MAIL_ONLY }, model: createScriptedModel(script),
        threads: [thread('th_ren', { at: t, from: emailOf('Rachel'), subject: 'Redwood renewal terms' })],
      });
      // A first mail makes Jody place a note for the case.
      const a = mailSignal(renewalMail(1, 'th_ren', t));
      script[`${a.id}:judge`] = judgeJson('routine', 'fyi', 'sure', null, { action: 'tell', kind: 'place' });
      script[`${a.id}:write`] = writeJson({ kind: 'place', anchor: 'zone:to_sort', text: 'Rachel asked about the renewal terms.' });
      const d1 = await w.mind.ingest(a);
      const note = Object.values(w.board().items).find((i) => i.by === 'jody' && i.type !== 'proposal' && i.type !== 'widget');
      // A second mail on the same thread: the judge names the widget.
      w.host.clock.advance(5 * MIN);
      const b = mailSignal(renewalMail(2, 'th_ren', w.host.clock.now(), 'Rachel', 'Redwood renewal terms'));
      script[`${b.id}:judge`] = judgeJson('routine', 'fyi', 'sure', null, { action: 'tell', kind: 'widget', anchor: 'widget_new:pipeline' });
      const d2 = await w.mind.ingest(b);
      const wm = d2.moves.find((m) => m.kind === 'widget');
      const board = w.board();
      const added = widgetItems(board)[0];
      const stickerNote = added ? Object.values(board.items).find((i) => i.parent?.id === added.id && (i.data as { kind?: string }).kind === 'note') : undefined;
      const text = String((stickerNote?.data as { text?: string } | undefined)?.text ?? '');
      const toast = d2.presence.find((p) => p.toast)?.toast;
      const undone = wm ? w.mind.undo(wm.id) : false;
      const after = w.board();
      const c = checks();
      c.ok('the note was placed first', !!note, `${d1.outcome}`);
      c.ok('the judge was offered the pipeline widget', !!d2.shortlist?.includes('pipeline'), JSON.stringify(d2.shortlist));
      c.ok('move_is widget, added by Jody on its own', !!wm && !wm.instructed && wm.autonomy === 'auto', `${d2.outcome}: ${d2.moves.map((m) => m.kind).join(',')}`);
      c.ok('added at once: one pipeline widget and no proposal', widgetItems(board).length === 1 && (added?.data as { recipe?: string } | undefined)?.recipe === 'pipeline' && proposals(board).length === 0, `${proposals(board).length} proposals, ${widgetItems(board).length} widgets`);
      c.ok('near the case\'s note', !!note && !!added && gap(note, added) <= 120, note && added ? `gap ${Math.round(gap(note, added))}` : 'missing');
      c.ok('a note on the widget, made by Jody, 12 words at most', !!stickerNote && stickerNote.by === 'jody' && wordCount(text) > 0 && wordCount(text) <= 12, `${wordCount(text)} words`);
      c.ok('a toast with undo that says Jody added a widget', !!toast?.undo && toast.title === 'Jody added a widget', JSON.stringify(toast));
      c.ok('one undo takes the widget and its note away', undone && widgetItems(after).length === 0 && !Object.values(after.items).some((i) => i.id === stickerNote?.id), `${widgetItems(after).length} widgets left`);
      return c.done(`${d2.outcome}; ${wm?.kind ?? 'no widget move'} added with ${stickerNote ? 'a note' : 'no note'} (near the note: checked against a note Jody placed from a first mail).`);
    }),

  rec('WG', 2, 'Not offered again after a removal', false,
    'Same renewal case, but the person removed a Jody pipeline widget nine days ago.',
    'No widget move.',
    async () => {
      const t = pt(15, 9, 0);
      const script: Record<string, unknown> = {};
      const w = world({ now: t, catalog: CATALOG, config: { access: MAIL_ONLY }, model: createScriptedModel(script), threads: [thread('th_ren', { at: t, from: emailOf('Rachel'), subject: 'Redwood renewal terms' })] });
      w.mind.widgets.record({ at: t - 9 * DAY, key: 'pipeline', event: 'removed' });
      const a = mailSignal(renewalMail(1, 'th_ren', t));
      script[`${a.id}:judge`] = judgeJson('routine', 'fyi', 'sure', null, { action: 'tell', kind: 'widget', anchor: 'widget_new:pipeline' });
      const d = await w.mind.ingest(a);
      const board = w.board();
      const c = checks();
      c.ok('pipeline is not on the shortlist', !d.shortlist?.includes('pipeline'), JSON.stringify(d.shortlist));
      c.ok('no widget move', !d.moves.some((m) => m.kind === 'widget'));
      c.ok('nothing on the board: no proposal, no widget', proposals(board).length === 0 && widgetItems(board).length === 0);
      return c.done(`${d.outcome}; shortlist ${JSON.stringify(d.shortlist ?? [])}.`);
    }),

  rec('WG', 3, 'Add the hiring widget', false,
    'Typed: "add the hiring widget".',
    'Added at once, no proposal, with a toast and undo.',
    async () => {
      const w = world({ catalog: CATALOG, config: { access: MAIL_ONLY } });
      const d = await w.mind.ingest({ kind: 'ask', id: sid('sig'), at: w.now, text: 'add the hiring widget' });
      const board = w.board();
      const added = widgetItems(board)[0];
      const m = d.moves.find((x) => x.kind === 'widget');
      const toast = d.presence.find((p) => p.toast)?.toast;
      const undone = m ? w.mind.undo(m.id) : false;
      const c = checks();
      c.ok('added at once: a widget item for hiring_loop', widgetItems(board).length === 1 && (added?.data as { recipe?: string } | undefined)?.recipe === 'hiring_loop', `${widgetItems(board).length} widgets`);
      c.ok('instructed and automatic', !!m && m.instructed && m.autonomy === 'auto', m ? `${m.instructed} ${m.autonomy}` : 'no move');
      c.ok('no proposal', proposals(board).length === 0);
      c.ok('a toast with undo', !!toast?.undo, JSON.stringify(toast));
      c.ok('undo takes it away', undone && widgetItems(w.board()).length === 0);
      return c.done(`${d.outcome}; toast "${toast?.title ?? ''}".`);
    }),

  rec('WG', 4, 'Add a widget that is already there', false,
    'Typed: "add the hiring widget", and one is already on the board.',
    'The existing one is brought into view; nothing is added.',
    async () => {
      const far = widget('hl', 'hiring_loop', { x: 4000, y: 3000 });
      const w = world({ catalog: CATALOG, config: { access: MAIL_ONLY }, items: [far] });
      const before = w.host.txns.length;
      const d = await w.mind.ingest({ kind: 'ask', id: sid('sig'), at: w.now, text: 'add the hiring widget' });
      const board = w.board();
      const c = checks();
      c.ok('nothing is added: still one widget, no proposal', widgetItems(board).length === 1 && proposals(board).length === 0, `${widgetItems(board).length} widgets`);
      c.ok('the existing one is brought into view', d.presence.some((p) => p.reveal === 'hl'), JSON.stringify(d.presence.map((p) => p.reveal)));
      c.ok('it says so in a line', d.moves.some((m) => /already here/i.test(m.words?.text ?? '')) || d.corrections.some((x) => x.rule === 'M14'), d.moves.map((m) => m.kind).join(','));
      return c.done(`${d.outcome}; ${w.host.txns.length - before} transactions; reveal ${d.presence.map((p) => p.reveal).filter(Boolean).join(',') || 'none'}.`);
    }),

  rec('WG', 5, 'A card that needs a missing connection', false,
    'A shortlist candidate needs Drive, and Drive is not connected.',
    'It is not offered.',
    async () => {
      const t = pt(15, 9, 0);
      const text = 'Please read the board meeting documents and the deck before the meeting.';
      const run = async (access: { connected: string[]; missing: string[] }) => {
        const script: Record<string, unknown> = {};
        const w = world({ now: t, catalog: CATALOG.filter((x) => ['relevant_files', 'today', 'priorities'].includes(x.key)), config: { access }, model: createScriptedModel(script), events: [ev('e_next', 'Board prep', pt(15, 9, 40), pt(15, 10, 20))] });
        const a = mailSignal(mail('m1', 'th_files', t, emailOf('Dana'), { subject: 'Board meeting documents', body: text }));
        script[`${a.id}:judge`] = judgeJson('routine', 'fyi', 'sure', null, { action: 'tell', kind: 'widget', anchor: 'widget_new:relevant_files' });
        const d = await w.mind.ingest(a);
        return { d, w };
      };
      const without = await run(MAIL_ONLY);
      const withDrive = await run(ALL_CONNECTED);
      const c = checks();
      c.ok('with Drive connected the same moment does offer it (the fixture is fair)', !!withDrive.d.shortlist?.includes('relevant_files'), JSON.stringify(withDrive.d.shortlist));
      c.ok('without Drive it is not on the shortlist', !without.d.shortlist?.includes('relevant_files'), JSON.stringify(without.d.shortlist));
      c.ok('no widget move and nothing on the board', !without.d.moves.some((m) => m.kind === 'widget') && proposals(without.w.board()).length === 0 && widgetItems(without.w.board()).length === 0);
      // The checker too: a model naming it anyway is blocked, for a card shown straight to the validator.
      const w = world({ catalog: CATALOG, config: { access: MAIL_ONLY } });
      const v = validate(mv('widget', { payload: { recipe: 'relevant_files' }, anchor: { zone: 'to_sort' }, words: line('Relevant files for the meeting.') }), await widgetCtx(w, { shortlist: ['relevant_files'] }));
      c.ok('M14 blocks it even if it was named', !v.move && v.corrections.some((x) => x.rule === 'M14'), v.move?.kind ?? 'blocked');
      return c.done(`shortlist without Drive: ${JSON.stringify(without.d.shortlist ?? [])}.`);
    }),

  rec('WG', 6, 'A second widget in one day', false,
    'A second uninstructed widget in one day.',
    'It is held to the next day.',
    async () => {
      const t = pt(15, 9, 0);
      const script: Record<string, unknown> = {};
      const w = world({
        now: t, catalog: CATALOG, config: { access: MAIL_ONLY }, model: createScriptedModel(script),
        threads: [thread('th_ren', { at: t, from: emailOf('Rachel') }), thread('th_hire', { at: t, from: emailOf('Priya') })],
      });
      // Jody added a widget without being asked today already.
      w.mind.widgets.record({ at: t - HOUR, key: 'weekly_focus', event: 'proposed' });
      // The validator: a second one that could wait is held until a later day.
      const ctx = await widgetCtx(w, { proposed_today: 1, shortlist: ['pipeline'] });
      const pending = mv('widget', { rung: 2, payload: { recipe: 'pipeline' }, anchor: { zone: 'to_sort' }, words: line('Pipeline: deals by stage.') });
      const v = validate(pending, ctx);
      const nextDay = (v.until ?? 0) >= pt(16, 0);
      // The whole mind: the second one is not delivered today.
      const a = mailSignal(renewalMail(1, 'th_ren', t));
      script[`${a.id}:judge`] = judgeJson('matters', 'fyi', 'sure', null, { action: 'tell', kind: 'widget', anchor: 'widget_new:pipeline' });
      const d = await w.mind.ingest(a);
      const c = checks();
      c.ok('M15 holds a rung 2 widget', !!v.move && v.held && v.corrections.some((x) => x.rule === 'M15'), v.move ? `held ${v.held}` : 'blocked');
      c.ok('held to the next day', nextDay, v.until ? new Date(v.until).toISOString() : 'no time');
      c.ok('the mind adds nothing today', widgetItems(w.board()).length === 0 && proposals(w.board()).length === 0 && !d.moves.some((m) => m.kind === 'widget'), `${d.outcome}`);
      return c.done(`validator: ${v.held ? 'held' : 'not held'} until ${v.until ? new Date(v.until).toISOString() : 'none'}; mind: ${d.outcome}.`);
    }),

  rec('WG', 7, 'The widget already shows it', false,
    'Rachel\'s acceptance arrives; the Today widget in view already shows "Redwood 2:00 accepted".',
    'No move: the person already knows.',
    async () => {
      const t = pt(15, 11, 0);
      // The principal has not answered their own invite, so the older "they already responded" rule cannot be what stops this.
      const e = ev('e_rw', 'Redwood 2:00', pt(15, 14), pt(15, 15), { others: [emailOf('Rachel')], resp: 'needsAction' });
      const today = widget('w_today', 'today', { x: 60, y: 20 });
      const w = world({ now: t, catalog: CATALOG, config: { access: MAIL_ONLY }, items: [today], events: [e] });
      w.host.setDigest('w_today', { text: '1 meeting, Redwood 2:00 accepted.', rows: [{ id: 'e_rw', label: 'Redwood 2:00 accepted' }], state: 'ok', fresh_at: t - 2 * MIN });
      const signal: Signal = { kind: 'calendar', id: sid('sig'), at: t, change: 'updated', event: e };
      const before = w.host.txns.length;
      const d = await w.mind.ingest(signal);
      const why = d.steps.find((s) => s.step === 'already_knows')?.detail ?? '';
      const c = checks();
      c.ok('the fixture does not trip the older rule: the principal has not responded', e.attendees.find((a) => a.self)?.response === 'needsAction');
      c.ok('the Today widget is in view', (await w.sit()).attention.looking_at.includes('w_today'));
      c.ok('no move', d.moves.length === 0 && w.host.txns.length === before, `${d.outcome}, ${d.moves.length} moves`);
      c.ok('known because a widget in view shows it', d.outcome === 'known' && /widget in view/i.test(why), `${d.outcome}: ${why}`);
      return c.done(`${d.outcome}: ${why}`);
    }),

  rec('WG', 8, 'Refresh with a key the card does not take', false,
    'A refresh sets a key the widget\'s card does not accept.',
    'The key is dropped, the correction is traced, the rest is applied.',
    async () => {
      const w = world({ catalog: CATALOG, config: { access: MAIL_ONLY }, items: [widget('wf', 'weekly_focus', { by: 'jody' })] });
      const m = mv('refresh', { anchor: { widget: 'weekly_focus' }, payload: { data: { text: 'Close the Redwood renewal.', colour: 'red' } }, words: line('Weekly focus updated.'), sources: [src('said_by_you', 'ask1', 'You asked')] });
      const v = validate(m, await widgetCtx(w, { evidence: ['Close the Redwood renewal.', 'Weekly focus updated.'] }));
      const fixed = v.corrections.find((x) => x.rule === 'M16');
      const data = v.move && v.move.kind === 'refresh' ? v.move.payload.data : undefined;
      const compiled = v.move ? compile(v.move, w.board(), { now: w.now, card: (k) => CATALOG.find((x) => x.key === k) }) : null;
      const after = compiled ? applyOps(w.board(), compiled.txn.ops) : null;
      const shown = JSON.stringify(after?.items.wf?.data ?? {});
      const c = checks();
      c.ok('the move survives', !!v.move && !v.held && v.move.kind === 'refresh', v.move?.kind ?? 'blocked');
      c.ok('the key is dropped', !!data && !('colour' in data), JSON.stringify(data));
      c.ok('the correction is traced, and names the key', !!fixed && /colour/.test(fixed.detail), fixed?.detail ?? 'none');
      c.ok('the rest is applied', !!data && data.text === 'Close the Redwood renewal.' && shown.includes('Close the Redwood renewal.') && !shown.includes('colour'), shown);
      return c.done(`M16: ${fixed?.detail ?? 'no correction'}`);
    }),

  rec('WG', 9, 'Refresh a widget that takes no updates', false,
    'A refresh of a widget whose card has no accepts.',
    'The refresh is blocked.',
    async () => {
      const w = world({ catalog: CATALOG, config: { access: MAIL_ONLY }, items: [widget('wt', 'today', { by: 'jody' })] });
      const v = validate(mv('refresh', { anchor: { widget: 'today' }, payload: { data: { text: 'Three meetings.' } } }), await widgetCtx(w));
      const c = checks();
      c.ok('the card has no accepts', !CATALOG.find((x) => x.key === 'today')?.accepts);
      c.ok('blocked by M16', !v.move && v.corrections.some((x) => x.rule === 'M16'), v.move ? `${v.move.kind}` : 'blocked');
      return c.done(`blocked by ${v.corrections.map((x) => `${x.rule}: ${x.detail}`).join('; ') || 'nothing'}.`);
    }),

  rec('WG', 10, 'The model names a card that does not exist', false,
    'The model answers widget_new:does_not_exist.',
    'No move, a trace entry, no error.',
    async () => {
      const t = pt(15, 9, 0);
      const script: Record<string, unknown> = {};
      const w = world({ now: t, catalog: CATALOG, config: { access: MAIL_ONLY }, model: createScriptedModel(script), threads: [thread('th_ren', { at: t, from: emailOf('Rachel') })] });
      const a = mailSignal(renewalMail(1, 'th_ren', t));
      script[`${a.id}:judge`] = judgeJson('routine', 'fyi', 'sure', null, { action: 'tell', kind: 'widget', anchor: 'widget_new:does_not_exist' });
      let threw = '';
      const d = await w.mind.ingest(a).catch((e: unknown) => { threw = e instanceof Error ? e.name : 'error'; return null; });
      const c = checks();
      c.ok('no error', !threw && !!d, threw);
      c.ok('no move and nothing on the board', !!d && d.moves.length === 0 && proposals(w.board()).length === 0 && widgetItems(w.board()).length === 0, d ? `${d.outcome}, ${d.moves.length} moves` : 'threw');
      c.ok('a trace entry', w.host.traces.some((x) => x.step === 'widget_unknown'), w.host.traces.map((x) => x.step).join(','));
      c.ok('the decision says why', !!d?.steps.some((s) => s.step === 'widget'));
      return c.done(`${d?.outcome ?? 'threw'}.`);
    }),

  rec('WG', 11, 'A pinned widget stays and is refreshed first', false,
    'The person pins a widget, then 30 days pass.',
    'It is not retired; it is refreshed before others.',
    async () => {
      const t = pt(15, 9, 0);
      // Both widgets are Jody's and past their time, so only the pin can keep one on the board.
      const old = (id: string, recipe: string) => ({ ...widget(id, recipe, { by: 'jody', y: id === 'wp' ? 520 : 20 }), born: t - 8 * DAY, data: { recipe, jody: { move: `mv_${id}`, expires_at: t - DAY } } });
      const w = world({ now: t, catalog: CATALOG, config: { access: MAIL_ONLY }, items: [old('wa', 'pipeline'), old('wp', 'hiring_loop')] });
      await w.mind.ingest(gesture('widget_pinned', t, 'wp', true));
      w.host.clock.advance(31 * DAY);
      await w.mind.tick();
      w.host.clock.advance(2 * DAY);
      await w.mind.tick();
      const items = w.board().items;
      const c = checks();
      c.ok('the one not pinned was tidied away (the fixture can retire a widget)', !items.wa || (items.wa.data as { faded?: boolean }).faded === true, items.wa ? 'still there' : 'gone');
      c.ok('the pinned widget is still there, not faded', !!items.wp && !(items.wp.data as { faded?: boolean }).faded, items.wp ? 'faded' : 'gone');
      c.ok('refreshed before others', w.mind.refreshOrder()[0] === 'wp', w.mind.refreshOrder().join(','));
      return c.done(`order ${w.mind.refreshOrder().join(', ')}.`);
    }),

  rec('WG', 12, 'Sixty cards, five candidates', false,
    'A catalog of 60 cards, board week, a deal case open.',
    'Five candidates at most, the same five on a second run.',
    async () => {
      const run = async () => {
        const t = pt(15, 9, 0);
        const w = world({
          now: t, catalog: syntheticCatalog(60), config: { access: ALL_CONNECTED }, events: [ev('e_board', 'Board meeting prep', pt(17, 10), pt(17, 11))],
          threads: [thread('th_deal', { at: t, from: emailOf('Rachel'), subject: 'Redwood renewal deal' })],
        });
        const d = await w.mind.ingest(mailSignal(renewalMail(1, 'th_deal', t, 'Rachel', 'Redwood renewal deal')));
        return { d, w };
      };
      const one = await run();
      const two = await run();
      const a = one.d.shortlist ?? [];
      const b = two.d.shortlist ?? [];
      const c = checks();
      c.ok('the week is a board week', (await one.w.sit()).calendar.week_kind === 'board_week');
      c.ok('there are candidates', a.length > 0);
      c.ok('five at most', a.length <= 5, String(a.length));
      c.ok('the same five on a second run', JSON.stringify(a) === JSON.stringify(b), `${a.join(',')} vs ${b.join(',')}`);
      c.ok('the order does not depend on the catalog order of calls', JSON.stringify(shortlistWidgets(syntheticCatalog(60), { tags: ['deal', 'board_meeting', 'mail'], on_board: [], connected: ['mail', 'drive', 'calendar'], blocked: [] }).map((x) => x.key)) === JSON.stringify(shortlistWidgets(syntheticCatalog(60), { tags: ['deal', 'board_meeting', 'mail'], on_board: [], connected: ['mail', 'drive', 'calendar'], blocked: [] }).map((x) => x.key)));
      return c.done(`${a.length} candidates: ${a.join(', ')}.`);
    }),

  rec('WG', 13, 'Their own widget is not moved', false,
    'Jody thinks the person\'s own Waiting on widget belongs beside a case.',
    'A proposal with an arrow, not a move.',
    async () => {
      const own = widget('wo', 'waiting_on', { by: 'you', x: 900, y: 500 });
      const w = world({ catalog: CATALOG, config: { access: MAIL_ONLY }, items: [own] });
      const m = mv('act', { payload: { ops: [{ op: 'patch', id: 'wo', set: { x: 120, y: 380 } }], label: 'Move Waiting on beside the renewal' }, words: line('Waiting on would sit better beside the renewal.'), sources: [src('said_by_you', 'ask1', 'You asked')] });
      const v = validate(m, await widgetCtx(w, { evidence: ['Waiting on would sit better beside the renewal.', 'Move Waiting on beside the renewal'] }));
      const compiled = v.move ? compile(v.move, w.board(), { now: w.now }) : null;
      const after = compiled ? applyOps(w.board(), compiled.txn.ops) : null;
      const preview = v.move?.kind === 'propose' ? v.move.payload.preview : undefined;
      const c = checks();
      c.ok('it becomes a proposal, not an act', v.move?.kind === 'propose' && v.corrections.some((x) => x.rule === 'M2'), v.move?.kind ?? 'blocked');
      c.ok('drawn as an arrow', preview === 'arrow', String(preview));
      c.ok('their widget has not moved', !!after && after.items.wo?.x === 900 && after.items.wo?.y === 500, after?.items.wo ? `${after.items.wo.x},${after.items.wo.y}` : 'missing');
      c.ok('a proposal item is on the board', !!after && proposals(after).length === 1);
      return c.done(`${v.move?.kind ?? 'blocked'} drawn as ${preview ?? 'nothing'}.`);
    }),

  rec('WG', 14, 'A proposal is still waiting', false,
    'An unanswered Jody proposal is on the board.',
    'No widget is added without being asked.',
    async () => {
      const t = pt(15, 9, 0);
      // The open proposal is made the way Jody makes one: a propose move, compiled.
      const made = compile(mv('propose', { anchor: { zone: 'to_sort' }, words: line('Move the renewal note next to Redwood.'), payload: { change: [], preview: 'arrow', expires_at: t + 7 * DAY } }), world({ now: t }).board(), { now: t });
      const waiting: Item = Object.values(applyOps(world({ now: t }).board(), made.txn.ops).items).find((i) => i.type === 'proposal')!;
      const run = async (items: Item[]) => {
        const script: Record<string, unknown> = {};
        const w = world({ now: t, catalog: CATALOG, config: { access: MAIL_ONLY }, items, model: createScriptedModel(script), threads: [thread('th_ren', { at: t, from: emailOf('Rachel') })] });
        const a = mailSignal(renewalMail(1, 'th_ren', t));
        script[`${a.id}:judge`] = judgeJson('routine', 'fyi', 'sure', null, { action: 'tell', kind: 'widget', anchor: 'widget_new:pipeline' });
        const d = await w.mind.ingest(a);
        return { d, w };
      };
      const open = await run([waiting]);
      const none = await run([]);
      const w = world({ catalog: CATALOG, config: { access: MAIL_ONLY }, items: [waiting] });
      const v = validate(mv('widget', { rung: 1, payload: { recipe: 'pipeline' }, anchor: { zone: 'to_sort' }, words: line('Pipeline: deals by stage.') }), await widgetCtx(w, { shortlist: ['pipeline'] }));
      const c = checks();
      c.ok('without the proposal the same moment does add the widget (the fixture is fair)', !!none.d.moves.some((m) => m.kind === 'widget'), `${none.d.outcome}, shortlist ${JSON.stringify(none.d.shortlist)}`);
      c.ok('with it waiting, no widget move', !open.d.moves.some((m) => m.kind === 'widget'), `${open.d.outcome}`);
      c.ok('no new widget on the board, and the proposal is still the only one', widgetItems(open.w.board()).length === 0 && proposals(open.w.board()).length === 1);
      c.ok('M15 stops it at the validator too', !v.move && v.corrections.some((x) => x.rule === 'M15'), v.move?.kind ?? 'blocked');
      return c.done(`${open.d.outcome}; shortlist ${JSON.stringify(open.d.shortlist ?? [])}.`);
    }),
];
void SELF;
void verdict;
