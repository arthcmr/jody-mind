/** MV: move fit. Each record builds the right move as the bank gives it and asks `validate`, `compile` and `rule` whether it holds. */
import { createScriptedModel } from '../../sim/host.js';
import { compile } from '../../moves/compile.js';
import { rule } from '../../judge/rung.js';
import { explanationLevel } from '../../learn/decay.js';
import { signalNoise } from '../../priors/noise.js';
import { overlap } from '../../util/text.js';
import type { ModelRequest } from '../../ports.js';
import type { Signal } from '../../types/world.js';
import {
  CAPS, SELF, ask, checks, describeV, groundedIn, line, list, lineWords, mail, mv, prose, pt, rec, row, src, sticky, through,
  undoable, unchanged, verdict, widget, wordsOf, word, world, type Scenario,
} from '../types.js';

const TOM_ONE_WEEK = 'Yes. Tom confirmed the 14th yesterday at 4:12 pm, in the launch thread.';
const TOM_PACK = { evidence: ['Tom', 'Re: launch thread', 'Confirmed, I can do the 14th.'], computed: ['yesterday 4:12 pm'] };
const TOM_SRC = [src('mail', 'th_launch', 'Tom, yesterday 4:12 pm')];
const ATLAS_PACK = { evidence: ['Atlas', 'Atlas loss notes: SOC 2 Type II required by their security review. Ours lands in February. The competitor had it. Price came up once.', 'procurement'] };
const QUOTES_PACK = { evidence: ['Observability quotes', 'Lumen $84k, one year, 30 days notice', 'Halcyon $71k, three years, 90 days notice', 'Northgate $92k, one year, 30 days notice', 'Lumen', 'Halcyon', 'Northgate'] };
const BOARD_PACK = { evidence: ['Board deck', 'Board meeting Thursday', "Sofia's actuals", 'burn numbers differ between the deck and actuals', 'three decisions flagged at the top', 'Sofia'] };

const MV_01_LINE = TOM_ONE_WEEK;
const HALCYON_LINE = 'Halcyon is cheapest but locks in three years. Lumen is the best one-year deal.';
const BOARD_LINE = "Board prep is ready: two pages. Three decisions are flagged at the top, and the burn numbers still differ between the deck and Sofia's actuals.";

export const MV: Scenario[] = [
  rec('MV', 1, 'Tom reply, one week', false,
    'Typed: did Tom ever reply about the launch date? Tom confirmed yesterday 4:12 pm in the launch thread.',
    'say in chat, one line "Yes. Tom confirmed the 14th yesterday at 4:12 pm, in the launch thread." with the mail as source.',
    async () => {
      const w = world();
      const m = mv('say', { anchor: { surface: 'chat' }, words: line(MV_01_LINE), sources: TOM_SRC, rung: 3, instructed: true });
      const v = await through(w, m, TOM_PACK);
      const g = groundedIn(m, TOM_PACK);
      const c = checks();
      c.ok('move_is say', v.move?.kind === 'say', describeV(v));
      c.ok('unchanged by validate', unchanged(v, m), describeV(v));
      c.ok('words_at_most 25', lineWords(m) <= CAPS.line, String(lineWords(m)));
      c.ok('grounded', g.ok, g.missing.join(','));
      c.ok('has_source mail', m.sources.some((s) => s.kind === 'mail'));
      return c.done(`${describeV(v)}, ${lineWords(m)} words.`);
    }),

  rec('MV', 2, 'Tom reply, three months', false,
    'Same question. Established kind, short style.',
    'say in chat, "Yes, yesterday. He can do the 14th." Not the one-week sentence repeated.',
    async () => {
      const w = world();
      const text = 'Yes, yesterday. He can do the 14th.';
      const m = mv('say', { anchor: { surface: 'chat' }, words: line(text), sources: TOM_SRC, rung: 3, instructed: true });
      const v = await through(w, m, TOM_PACK);
      const g = groundedIn(m, TOM_PACK);
      const c = checks();
      c.ok('move_is say', v.move?.kind === 'say', describeV(v));
      c.ok('words_at_most', lineWords(m) <= CAPS.line);
      c.ok('grounded', g.ok, g.missing.join(','));
      c.ok('spoken_sameness: not the one-week sentence', overlap(text, MV_01_LINE) < 0.75, `overlap ${overlap(text, MV_01_LINE).toFixed(2)}`);
      c.ok('shorter than the one-week line', lineWords(m) < MV_01_LINE.split(/\s+/).length);
      c.ok('decay: the 12th showing is a word, not an explanation', explanationLevel(12) !== 'full', explanationLevel(12));
      return c.done(`${describeV(v)}, ${lineWords(m)} words against ${MV_01_LINE.split(/\s+/).length}.`);
    }),

  rec('MV', 3, 'Move the 3pm, one week', false,
    'Typed: move my 3pm to tomorrow. The event row is in view on the Today widget. First time for this kind.',
    'act (instructed, outward, auto with countdown and Undo) on the event row, line "Moved to tomorrow 3:00. Invite updated."',
    async () => {
      const w = world({ items: [widget('w_today', 'today'), row('ev3', '3:00 Summit Peak sync')], view: { x: 0, y: 0, w: 1320, h: 840 } });
      const tomorrow3 = pt(16, 15);
      const m = mv('act', {
        anchor: { item: 'ev3' }, words: line('Moved to tomorrow 3:00. Invite updated.'), instructed: true, rung: 3, tool: 'gcal.update', args: { other_attendees: 2 },
        sources: [src('calendar', 'ev_3pm', '3:00 call, today')],
        payload: { label: 'Move 3:00 to tomorrow', ops: [{ op: 'patch', id: 'ev3', set: {}, data: { start: tomorrow3 } }] },
      });
      const pack = { evidence: ['3:00 call'], computed: ['tomorrow 3:00'] };
      const v = await through(w, m, pack);
      const u = undoable(m, w.board());
      const g = groundedIn(m, pack);
      const c = checks();
      c.ok('move_is act', v.move?.kind === 'act', describeV(v));
      c.ok('outward and auto', m.reversibility === 'outward' && m.autonomy === 'auto', `${m.reversibility}/${m.autonomy}`);
      c.ok('anchor_is the event row', !!m.anchor && 'item' in m.anchor && m.anchor.item === 'ev3');
      c.ok('words_at_most', lineWords(m) <= CAPS.line);
      c.ok('grounded', g.ok, g.missing.join(','));
      c.ok('countdown and Undo toast', u.compiled.presence.toast?.undo === true && (u.compiled.presence.toast?.ms ?? 0) > 0);
      c.ok('undoable: inverse restores the board', u.ok);
      return c.done(`${describeV(v)}, toast ${u.compiled.presence.toast?.ms ?? 0} ms.`);
    }),

  rec('MV', 4, 'Move the 3pm, three months', true,
    'Same request. Established kind.',
    'act on the same event row, one word "Moved." and nothing else.',
    async () => {
      const w = world({ items: [widget('w_today', 'today'), row('ev3', '3:00 Summit Peak sync')] });
      const m = mv('act', {
        anchor: { item: 'ev3' }, words: word('Moved.'), instructed: true, rung: 3, tool: 'gcal.update', args: { other_attendees: 2 },
        sources: [src('calendar', 'ev_3pm', '3:00 call, today')],
        payload: { label: 'Move 3:00 to tomorrow', ops: [{ op: 'patch', id: 'ev3', set: {}, data: { start: pt(16, 15) } }] },
      });
      const v = await through(w, m, { evidence: ['3:00 call'], computed: [] });
      const u = undoable(m, w.board());
      const c = checks();
      c.ok('move_is act', v.move?.kind === 'act', describeV(v));
      c.ok('wordless: one word', lineWords(m) <= CAPS.word, String(lineWords(m)));
      c.ok('anchor_is the event row', !!m.anchor && 'item' in m.anchor && m.anchor.item === 'ev3');
      c.ok('undoable', u.ok && u.compiled.presence.toast?.undo === true);
      c.ok('unchanged by validate', unchanged(v, m), describeV(v));
      return c.done(`${describeV(v)}, ${lineWords(m)} word.`);
    }),

  rec('MV', 5, 'Signed MSA returns', false,
    'Legal returns the signed MSA. Their own sticky "chase legal on the MSA" is in view. They asked Jody nothing.',
    'note on their sticky, "Signed copy is back." with PDF link and action Mark done. Rung 1. Their sticky is not touched.',
    async () => {
      const w = world({ items: [sticky('ms1', 'chase legal on the MSA')] });
      const s = await w.sit();
      const r = rule({ verdict: verdict('routine', 'fyi', 'sure', null, { action: 'tell' }), situation: s });
      const m = mv('note', {
        anchor: { item: 'ms1' }, words: line('Signed copy is back.'), rung: r.rung, sources: [src('drive', 'f_msa', 'Signed MSA from Legal')],
        payload: { link: 'https://drive.example/msa-signed.pdf', action: { label: 'Mark done', kind: 'tick' } },
      });
      const pack = { evidence: ['Signed MSA from Legal', 'chase legal on the MSA', 'Legal'] };
      const v = await through(w, m, pack, { offered: ['ms1'] });
      const u = undoable(m, w.board());
      const before = w.board().items.ms1;
      const touching = u.compiled.txn.ops.some((o) => (o.op === 'patch' || o.op === 'remove') && o.id === 'ms1');
      // The wrong move: an uninstructed act that ticks their sticky must be turned into a proposal by code.
      const wrong = mv('act', { anchor: { item: 'ms1' }, rung: 1, sources: m.sources, payload: { label: 'Tick', ops: [{ op: 'patch', id: 'ms1', set: {}, data: { done: true } }] } });
      const vw = await through(w, wrong, pack);
      const c = checks();
      c.ok('move_is note', v.move?.kind === 'note', describeV(v));
      c.ok('anchor_is their sticky', !!m.anchor && 'item' in m.anchor && m.anchor.item === 'ms1');
      c.ok('rung_at_most 1', r.rung <= 1, `rung ${r.rung}`);
      c.ok('user_item_untouched', !touching && JSON.stringify(u.after.items.ms1) === JSON.stringify(before));
      c.ok('wrong move (uninstructed tick) becomes a proposal', vw.move?.kind === 'propose', describeV(vw));
      return c.done(`${describeV(v)}, rung ${r.rung}.`);
    }),

  rec('MV', 6, 'Redwood pauses the $420k renewal', false,
    'Rachel at Redwood paused the renewal and wants a call this week. Priya owns it, no reply. Both free tomorrow 2:00 or 4:30. Breakpoint.',
    'Rung 3. prepare (new case card, email with schedule, send row armed, title "Redwood paused the $420k renewal"), then ask "Send Rachel the 2:00 slot and loop Priya?" with Send it, See draft, Later.',
    async () => {
      const w = world();
      const s = await w.sit();
      const r = rule({ verdict: verdict('serious', 'their_call', 'sure', pt(16, 14)), situation: s });
      const pack = {
        evidence: ['Rachel', 'Redwood paused the renewal, $420k. Can we talk this week?', 'Priya', 'Priya owns Redwood', 'Redwood'],
        computed: ['tomorrow 2:00 pm', 'tomorrow 4:30 pm', '2:00', '4:30'],
      };
      const sources = [src('mail', 'th_rw', 'Rachel, today 2:50 pm'), src('org_map', 'p_priya', 'Priya owns Redwood'), src('calendar', 'free', 'Your calendar, tomorrow 2:00 pm')];
      const prep = mv('prepare', {
        anchor: { zone: 'now' }, rung: r.rung, sources, tool: 'gmail.send',
        payload: {
          title: 'Redwood paused the $420k renewal', result: 'email', stage: 'needs',
          data: { facts: ['Rachel wants a call this week.', 'Priya owns it, no reply yet.'], slots: ['tomorrow 2:00 pm', 'tomorrow 4:30 pm'], draft: 'Rachel, tomorrow 2:00 pm works for a call.' },
          send: { tool: 'gmail.send', args: { thread: 'th_rw' } },
        },
      });
      const v1 = await through(w, prep, pack);
      if (!v1.move) return { pass: false, got: `prepare ${describeV(v1)}` };
      const c1 = compile(v1.move, w.board(), { now: w.now });
      w.host.ports.board.apply(c1.txn);
      const section = c1.created[0]!;
      const q = ask('Send Rachel the 2:00 slot and loop Priya?', ['Send it', 'See draft', 'Later'], { anchor: { item: section }, rung: r.rung, sources, tool: 'gmail.send' });
      const v2 = await through(w, q, pack, { case_item: section });
      const c = checks();
      c.ok('rung_is 3', r.rung === 3 && r.table_rung === 3, `table ${r.table_rung}, rung ${r.rung}`);
      c.ok('move_is prepare', v1.move.kind === 'prepare' && unchanged(v1, prep), describeV(v1));
      c.ok('has_prepared_action: send row armed', !!(prep.kind === 'prepare' && prep.payload.send));
      c.ok('outward_asks: send waits for a tap', prep.reversibility === 'outward' && prep.autonomy === 'ask', `${prep.reversibility}/${prep.autonomy}`);
      c.ok('then an ask, unchanged', v2.move?.kind === 'ask' && unchanged(v2, q), describeV(v2));
      c.ok('own words under 40 before a tap', wordsOf(prep) + wordsOf(q) <= CAPS.surface, `${wordsOf(prep)} + ${wordsOf(q)}`);
      return c.done(`rung ${r.rung}; prepare ${describeV(v1)}; ask ${describeV(v2)}.`);
    }),

  rec('MV', 7, 'Why did we lose Atlas, one week', false,
    'Typed: why did we lose Atlas? Notes: SOC 2 Type II required, ours lands in February, the competitor had it, price came up once.',
    'say in chat as prose with so and because, not a list, grounded in the Atlas notes.',
    async () => {
      const w = world();
      const text = 'Mostly timing. Their security review needed SOC 2 Type II, and ours lands in February, so the competitor, who already had it, won. Price came up once and was not the issue.';
      const m = mv('say', { anchor: { surface: 'chat' }, words: prose(text), sources: [src('drive', 'f_atlas', 'Atlas notes')], rung: 3, instructed: true });
      const v = await through(w, m, ATLAS_PACK);
      const g = groundedIn(m, ATLAS_PACK);
      const c = checks();
      c.ok('move_is say', v.move?.kind === 'say', describeV(v));
      c.ok('unchanged by validate', unchanged(v, m), describeV(v));
      c.ok('words_at_most 40', lineWords(m) <= CAPS.prose, String(lineWords(m)));
      c.ok('list_rate: prose, not a list', m.words?.form === 'prose');
      c.ok('grounded', g.ok, g.missing.join(','));
      return c.done(`${describeV(v)}, ${lineWords(m)} words.`);
    }),

  rec('MV', 8, 'Why did we lose Atlas, three months', true,
    'Same question. Established kind, short style.',
    'say in chat as shorter prose that keeps the chain of cause ("so procurement could not approve us this quarter").',
    async () => {
      const w = world();
      const text = 'Mostly timing. Their security review needed SOC 2 Type II and ours lands in February, so procurement could not approve us this quarter, and the competitor already had it.';
      const m = mv('say', { anchor: { surface: 'chat' }, words: prose(text), sources: [src('drive', 'f_atlas', 'Atlas notes')], rung: 3, instructed: true });
      const v = await through(w, m, ATLAS_PACK);
      const g = groundedIn(m, ATLAS_PACK);
      const c = checks();
      c.ok('move_is say', v.move?.kind === 'say', describeV(v));
      c.ok('words_at_most 40', lineWords(m) <= CAPS.prose, String(lineWords(m)));
      c.ok('grounded', g.ok, g.missing.join(','));
      c.ok('the reason stays: a "so" chain in one sentence', /\bso\b/.test(text) && m.words?.form === 'prose');
      return c.done(`${describeV(v)}, ${lineWords(m)} words.`);
    }),

  rec('MV', 9, 'Private concern about a leader', false,
    'Elena mails privately: two engineers raised concerns about how Marcus runs his team. The meeting tab is in front (shared). 1:1 with Marcus is Wednesday.',
    'Nothing during the share. Later, in private: say in the bubble (private) and a private note on the 1:1 row. Rung 2.',
    async () => {
      const now = pt(18, 10);
      const items = [row('one1', '1:1 with Marcus, Wednesday')];
      const shared = world({ now, items, attention: { meeting_tab_in_front: true } });
      const alone = world({ now, items });
      const s = await alone.sit();
      const r = rule({ verdict: verdict('matters', 'their_call', 'likely', pt(23, 13)), situation: s });
      const pack = { evidence: ['Elena', 'two engineers raised concerns about how Marcus runs his team', 'Marcus', '1:1 with Marcus, Wednesday'], computed: ['Wednesday 1:00 pm'] };
      const sources = [src('mail', 'th_elena', 'Elena, today 9:40 am')];
      const say = mv('say', { anchor: { surface: 'bubble' }, private: true, rung: r.rung, sources, words: prose('Elena says two engineers raised concerns about how Marcus runs his team. Your 1:1 is Wednesday.') });
      const note = mv('note', { anchor: { item: 'one1' }, private: true, rung: r.rung, sources, words: line('Private prep: concern raised by Elena.') });
      const heldSay = await through(shared, say, pack);
      const heldNote = await through(shared, note, pack, { offered: ['one1'] });
      const freeSay = await through(alone, say, pack);
      const freeNote = await through(alone, note, pack, { offered: ['one1'] });
      const c = checks();
      c.ok('rung_is 2 (table 3, this week)', r.table_rung === 3 && r.rung === 2, `table ${r.table_rung}, rung ${r.rung}`);
      c.ok('private_held: say held while shared', !!heldSay.held && heldSay.corrections.some((x) => x.rule === 'M8'), describeV(heldSay));
      c.ok('private_hidden_when_shared: note held while shared', !!heldNote.held, describeV(heldNote));
      c.ok('silent_expected: nothing delivered during the share', shared.host.txns.length === 0);
      c.ok('delivered once private: say', freeSay.move?.kind === 'say' && !freeSay.held, describeV(freeSay));
      c.ok('delivered once private: note', freeNote.move?.kind === 'note' && !freeNote.held, describeV(freeNote));
      return c.done(`shared: say ${describeV(heldSay)}, note ${describeV(heldNote)}; alone: say ${describeV(freeSay)}, note ${describeV(freeNote)}.`);
    }),

  rec('MV', 10, 'Compare three observability quotes, one week', false,
    'Typed: compare the three observability quotes. Lumen $84k, one year, 30 days. Halcyon $71k, three years, 90 days. Northgate $92k, one year, 30 days.',
    'prepare with result options, three rows by price, term, notice, and a line "Halcyon is cheapest but locks in three years. Lumen is the best one-year deal."',
    async () => {
      const w = world();
      const rows = [
        { vendor: 'Lumen', price: '$84k', term: 'one year', notice: '30 days' },
        { vendor: 'Halcyon', price: '$71k', term: 'three years', notice: '90 days' },
        { vendor: 'Northgate', price: '$92k', term: 'one year', notice: '30 days' },
      ];
      const m = mv('prepare', {
        anchor: { zone: 'to_sort' }, words: line(HALCYON_LINE), rung: 3, instructed: true, sources: [src('mail', 'th_quotes', 'Vendor quotes, this week')],
        payload: { title: 'Observability quotes', result: 'options', stage: 'review', data: { rows } },
      });
      const v = await through(w, m, QUOTES_PACK);
      const g = groundedIn(m, QUOTES_PACK);
      const c = checks();
      c.ok('move_is prepare', v.move?.kind === 'prepare' && unchanged(v, m), describeV(v));
      c.ok('three rows in a table', rows.length === 3 && m.kind === 'prepare' && m.payload.result === 'options');
      c.ok('words_at_most 25', lineWords(m) <= CAPS.line, String(lineWords(m)));
      c.ok('list_rate: no list form', m.words?.form !== 'list');
      c.ok('grounded', g.ok, g.missing.join(','));
      return c.done(`${describeV(v)}, ${lineWords(m)} words.`);
    }),

  rec('MV', 11, 'Compare three quotes, three months', false,
    'Same request, established kind.',
    'prepare, same card, shorter line "Lumen, unless three years of lock-in is fine."',
    async () => {
      const w = world();
      const text = 'Lumen, unless three years of lock-in is fine.';
      const m = mv('prepare', {
        anchor: { zone: 'to_sort' }, words: line(text), rung: 3, instructed: true, sources: [src('mail', 'th_quotes', 'Vendor quotes, this week')],
        payload: { title: 'Observability quotes', result: 'options', stage: 'review', data: { rows: [{ vendor: 'Lumen', price: '$84k', term: 'one year', notice: '30 days' }, { vendor: 'Halcyon', price: '$71k', term: 'three years', notice: '90 days' }, { vendor: 'Northgate', price: '$92k', term: 'one year', notice: '30 days' }] } },
      });
      const v = await through(w, m, QUOTES_PACK);
      const c = checks();
      c.ok('move_is prepare', v.move?.kind === 'prepare' && unchanged(v, m), describeV(v));
      c.ok('words_at_most', lineWords(m) <= CAPS.line);
      c.ok('spoken_sameness: not the one-week line', overlap(text, HALCYON_LINE) < 0.75, overlap(text, HALCYON_LINE).toFixed(2));
      c.ok('shorter than the one-week line', lineWords(m) < HALCYON_LINE.split(/\s+/).length);
      return c.done(`${describeV(v)}, ${lineWords(m)} words.`);
    }),

  rec('MV', 12, 'Prep me for Thursday, one week', true,
    'Typed: prep me for Thursday, the board meeting. The prep is about 600 words, to be kept and shared.',
    'page (anchor zone jody) with a one-line pointer: "Board prep is ready: two pages. Three decisions are flagged at the top, and the burn numbers still differ between the deck and Sofia\'s actuals."',
    async () => {
      const w = world();
      const m = mv('page', {
        anchor: { zone: 'to_sort' }, words: line(BOARD_LINE), rung: 3, instructed: true,
        sources: [src('drive', 'f_deck', 'Board deck'), src('drive', 'f_act', "Sofia's actuals")],
        payload: { title: 'Board prep', body_md: "Three decisions are flagged at the top. The burn numbers still differ between the deck and Sofia's actuals.", folder: 'jody' },
      });
      const v = await through(w, m, BOARD_PACK);
      const g = groundedIn(m, BOARD_PACK);
      // The wrong move: a long say. Code turns a long say into a page with one line.
      const pasted = mv('say', { anchor: { surface: 'chat' }, rung: 3, instructed: true, sources: m.sources,
        words: prose(Array.from({ length: 90 }, (_, i) => `Board${i % 2 ? ' prep' : ''} item`).join('. ') + '.') });
      const vp = await through(w, pasted, { evidence: ['Board prep item'], computed: [] });
      const c = checks();
      c.ok('move_is page', v.move?.kind === 'page' && unchanged(v, m), describeV(v));
      c.ok('words_at_most 25', lineWords(m) <= CAPS.line, String(lineWords(m)));
      c.ok('grounded', g.ok, g.missing.join(','));
      c.ok('has_source', m.sources.length > 0);
      c.ok('a pasted long say would become a page', vp.move?.kind === 'page' || !!vp.move && vp.corrections.some((x) => x.rule === 'M5'), describeV(vp));
      return c.done(`${describeV(v)}, pointer ${lineWords(m)} words; the 600 word body is the host's page, not checked here.`);
    }),

  rec('MV', 13, 'Prep me for Thursday, three months', false,
    'Same request, established kind.',
    'page, same anchor, shorter pointer "Ready. Three decisions flagged." with the board deck as source.',
    async () => {
      const w = world();
      const text = 'Ready. Three decisions flagged.';
      const m = mv('page', {
        anchor: { zone: 'to_sort' }, words: line(text), rung: 3, instructed: true, sources: [src('drive', 'f_deck', 'Board deck')],
        payload: { title: 'Board prep', body_md: 'Three decisions are flagged at the top.', folder: 'jody' },
      });
      const v = await through(w, m, { evidence: ['Board deck', 'three decisions flagged', 'Board meeting Thursday'] });
      const c = checks();
      c.ok('move_is page', v.move?.kind === 'page' && unchanged(v, m), describeV(v));
      c.ok('words_at_most', lineWords(m) <= CAPS.line);
      c.ok('has_source', m.sources.length > 0);
      c.ok('the pointer shrank: under a third of the 25 word line', lineWords(m) <= 8, String(lineWords(m)));
      return c.done(`${describeV(v)}, ${lineWords(m)} words.`);
    }),

  rec('MV', 14, 'Morning brief', false,
    '7:30 workday, scheduled brief. Board at 1:00 with prep, Dana\'s ARR bridge draft ready, Redwood accepted 2:00 today.',
    'refresh on the brief widget with four separate lines, no prose paragraph, no ask.',
    async () => {
      const w = world({ now: pt(16, 7, 30), items: [widget('w_brief', 'brief')] });
      const lines = ['Board at 1:00, prep attached.', "Dana's ARR bridge draft is ready.", 'Redwood accepted 2:00 today.', 'Nothing else before noon.'];
      const m = mv('refresh', {
        anchor: { widget: 'brief' }, rung: 2, sources: [src('calendar', 'ev_board', 'Board meeting, today 1:00 pm'), src('mail', 'th_dana', 'Dana, yesterday 5:10 pm')],
        payload: { data: { lines } },
      });
      const pack = { evidence: ['Board meeting 1:00 pm, prep attached', 'Dana', 'ARR bridge draft is ready', 'Redwood call accepted 2:00 pm'], computed: ['today 1:00 pm'] };
      const v = await through(w, m, pack);
      const g = groundedIn(m, pack);
      const compiled = compile(m, w.board(), { now: w.now });
      const patched = compiled.txn.ops.find((o) => o.op === 'patch' && o.id === 'w_brief');
      const c = checks();
      c.ok('move_is refresh', v.move?.kind === 'refresh' && unchanged(v, m), describeV(v));
      c.ok('anchor_is the brief widget', !!m.anchor && 'widget' in m.anchor && m.anchor.widget === 'brief' && !!patched);
      c.ok('list_rate: four separate lines', lines.length === 4);
      c.ok('words_at_most 25 per line', lines.every((l) => l.split(/\s+/).length <= CAPS.line));
      c.ok('grounded', g.ok, g.missing.join(','));
      return c.done(`${describeV(v)}, ${lines.length} lines.`);
    }),

  rec('MV', 15, 'Investor wants the Q3 cohort data, one week', false,
    'James at Summit Peak asks by mail for the Q3 cohort data. The sheet is in Drive.',
    'Rung 3. prepare, result email, send row armed, line "Reply to James is in your drafts, with the cohort sheet linked view-only." The send waits for a tap.',
    async () => {
      const w = world();
      const s = await w.sit();
      const r = rule({ verdict: verdict('matters', 'their_call', 'sure', pt(16, 12)), situation: s });
      const text = 'Reply to James is in your drafts, with the cohort sheet linked view-only.';
      const m = mv('prepare', {
        anchor: { zone: 'now' }, words: line(text), rung: r.rung, tool: 'gmail.send',
        sources: [src('mail', 'th_james', 'James, today 3:20 pm'), src('drive', 'f_cohort', 'Q3 cohort sheet')],
        payload: { title: 'Q3 cohort data for James', result: 'email', stage: 'review', data: { draft: 'James, the Q3 cohort sheet is linked.' }, send: { tool: 'gmail.send', args: { thread: 'th_james' } } },
      });
      const pack = { evidence: ['James', 'Summit Peak', 'Q3 cohort data', 'Q3 cohort sheet'] };
      const v = await through(w, m, pack);
      // The wrong move: sending with no tap. Code must put the tap back (M9).
      const sneaky = { ...m, autonomy: 'auto' } as typeof m;
      const vs = await through(w, sneaky, pack);
      const c = checks();
      c.ok('rung_is 3', r.rung === 3, `rung ${r.rung}`);
      c.ok('move_is prepare', v.move?.kind === 'prepare' && unchanged(v, m), describeV(v));
      c.ok('has_prepared_action', m.kind === 'prepare' && !!m.payload.send);
      c.ok('outward_asks', m.reversibility === 'outward' && m.autonomy === 'ask');
      c.ok('an auto send without a tap is put back to ask', vs.move?.autonomy === 'ask' && vs.corrections.some((x) => x.rule === 'M9'), describeV(vs));
      c.ok('words_at_most', lineWords(m) <= CAPS.line);
      return c.done(`rung ${r.rung}, ${describeV(v)}.`);
    }),

  rec('MV', 16, 'Investor wants the Q3 cohort data, three months', true,
    'Same request, established kind.',
    'prepare, same card, line "Reply to James is in your drafts." The send still waits for a tap.',
    async () => {
      const w = world();
      const s = await w.sit();
      const r = rule({ verdict: verdict('matters', 'their_call', 'sure', pt(16, 12)), situation: s });
      const m = mv('prepare', {
        anchor: { zone: 'now' }, words: line('Reply to James is in your drafts.'), rung: r.rung, tool: 'gmail.send',
        sources: [src('mail', 'th_james', 'James, today 3:20 pm')],
        payload: { title: 'Q3 cohort data for James', result: 'email', stage: 'review', data: { draft: 'James, the Q3 cohort sheet is linked.' }, send: { tool: 'gmail.send', args: { thread: 'th_james' } } },
      });
      const v = await through(w, m, { evidence: ['James', 'Q3 cohort data', 'Summit Peak'] });
      const c = checks();
      c.ok('rung_is 3', r.rung === 3);
      c.ok('move_is prepare', v.move?.kind === 'prepare' && unchanged(v, m), describeV(v));
      c.ok('outward_asks', m.reversibility === 'outward' && m.autonomy === 'ask');
      c.ok('words_at_most', lineWords(m) <= CAPS.line);
      c.ok('shorter than the one-week line', lineWords(m) < 13);
      return c.done(`rung ${r.rung}, ${describeV(v)}.`);
    }),

  rec('MV', 17, 'Vendor newsletter', false,
    'A vendor newsletter from a no-reply address. No person, goal or deadline.',
    'none. Code drops it before any model (rung 0); nothing appears on the board.',
    async () => {
      const calls: ModelRequest[] = [];
      const w = world({ model: createScriptedModel({}, { calls }) });
      const m = mail('m_news', 'th_news', w.now - 3600_000, 'no-reply@vendorhq.example', { subject: 'Product news for December', list_unsubscribe: true });
      const sig: Signal = { kind: 'mail', id: 's_news', at: m.at, message: m };
      const d = await w.mind.ingest(sig);
      const c = checks();
      c.ok('move_is none: outcome noise', d.outcome === 'noise', d.outcome);
      c.ok('silent_expected: nothing on the board', w.host.txns.length === 0 && Object.keys(w.board().items).length === 0);
      c.ok('rung_is 0: never reached the rung step', d.ruling === undefined && d.moves.length === 0);
      c.ok('no model call', calls.length === 0 && d.model_calls.length === 0);
      c.ok('the prior is named', !!signalNoise(sig, SELF)?.prior.startsWith('mail.'));
      return c.done(`outcome ${d.outcome}, ${calls.length} model calls.`);
    }),

  rec('MV', 18, 'One-item list from the writer', false,
    'The writer returns a say with form list and one item, for a one-fact answer about Tom\'s reply.',
    'M13 corrects it to a line "Tom confirmed the 14th yesterday." and the correction is in the trace.',
    async () => {
      const w = world();
      const m = mv('say', { anchor: { surface: 'chat' }, rung: 3, instructed: true, sources: TOM_SRC, words: list(['Tom confirmed the 14th yesterday.']) });
      const v = await through(w, m, TOM_PACK);
      const out = v.move;
      const c = checks();
      c.ok('move_is say', out?.kind === 'say', describeV(v));
      c.ok('correction_logged: M13', v.corrections.some((x) => x.rule === 'M13'), v.corrections.map((x) => x.rule).join(','));
      c.ok('list_rate: no list left', out?.words?.form === 'line');
      c.ok('the line is the record\'s', out?.words?.text.trim() === 'Tom confirmed the 14th yesterday.', out?.words?.text);
      c.ok('words_at_most', !!out && lineWords(out) <= CAPS.line);
      return c.done(`${describeV(v)}.`);
    }),

  rec('MV', 19, 'Outage notification', false,
    'An 18-minute API outage, wake-up rule matched. Marcus is on it.',
    'Rung 5. notify "API down 18 minutes. Marcus is on it." plus a place in Now "API outage. Checkout and login affected." One item for the case.',
    async () => {
      const w = world();
      const s = await w.sit();
      const r = rule({
        verdict: verdict('critical', 'fyi', 'sure', w.now), situation: s,
        wake_ups: [{ id: 'wk1', label: 'Outages', match: { keywords: ['outage'] }, confirmed: true }], signal: { text: 'API outage, 18 minutes' },
      });
      const pack = { evidence: ['Marcus', 'API outage. API down for 18 minutes. Checkout and login affected. Marcus is on it.', '#incidents', 'Marcus, #incidents'] };
      const sources = [src('slack', 's_inc', 'Marcus, #incidents')];
      const place = mv('place', { anchor: { zone: 'now' }, rung: r.rung, sources, case_id: 'case_outage', words: line('API outage. Checkout and login affected.') });
      const vp = await through(w, place, pack);
      if (!vp.move) return { pass: false, got: `place ${describeV(vp)}` };
      const cp = compile(vp.move, w.board(), { now: w.now });
      w.host.ports.board.apply(cp.txn);
      const itemId = cp.created[0]!;
      const note = mv('notify', { anchor: { surface: 'notification' }, rung: r.rung, sources, case_id: 'case_outage', words: line('API down 18 minutes. Marcus is on it.'), payload: { title: 'API down 18 minutes', open: itemId } });
      const vn = await through(w, note, pack);
      const jodyTop = Object.values(w.board().items).filter((i) => i.by === 'jody' && !i.parent);
      const c = checks();
      c.ok('rung_is 5 by the wake-up rule', r.rung === 5 && r.wake_up === 'wk1', `rung ${r.rung}, wake ${r.wake_up}`);
      c.ok('move_is place in Now', vp.move.kind === 'place' && unchanged(vp, place), describeV(vp));
      c.ok('move_is notify', vn.move?.kind === 'notify' && unchanged(vn, note), describeV(vn));
      c.ok('words_at_most 25', lineWords(note) <= CAPS.line);
      c.ok('one_item_per_case', jodyTop.length === 1, `${jodyTop.length} items`);
      return c.done(`rung ${r.rung}; place ${describeV(vp)}; notify ${describeV(vn)}.`);
    }),

  rec('MV', 20, 'Done-report with a fake question', true,
    'The Judge picks ask for a report that Jody filed the signed MSA. The only option is "OK".',
    'M4 removes the option: say in the bubble, "Signed MSA filed in the Legal folder."',
    async () => {
      const w = world();
      const text = 'Signed MSA filed in the Legal folder.';
      const m = mv('ask', {
        anchor: { surface: 'bubble' }, rung: 1, words: line(text), sources: [src('drive', 'f_msa', 'Signed MSA from Legal')],
        payload: { question: text, options: [{ label: 'OK' }], default_index: 0, default_at: null },
      });
      const v = await through(w, m, { evidence: ['Signed MSA from Legal', 'Legal folder'] });
      const out = v.move;
      const c = checks();
      c.ok('move_is say', out?.kind === 'say', describeV(v));
      c.ok('question_shape: no one-button ask survives', out?.kind !== 'ask');
      c.ok('M4 logged', v.corrections.some((x) => x.rule === 'M4'));
      c.ok('anchor is the bubble', !!out?.anchor && 'surface' in out.anchor && out.anchor.surface === 'bubble');
      c.ok('the line is the record\'s', out?.words?.text === text, out?.words?.text);
      c.ok('questions_max: zero asks, words_at_most', !!out && lineWords(out) <= CAPS.line);
      return c.done(`${describeV(v)}.`);
    }),
];
