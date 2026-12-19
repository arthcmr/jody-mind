/** GR: grounding. Every number, date, time and name Jody shows must be in the evidence. `checkGrounding` and the repair path in the mind are run on the record's own sentences. */
import { createScriptedModel } from '../../sim/host.js';
import { checkGrounding } from '../../moves/grounding.js';
import { rule } from '../../judge/rung.js';
import {
  CAPS, SELF, checks, describeV, emailOf, groundedIn, judgeJson, line, lineWords, mail, mailSignal, mv, pt, rec, src, sticky, thread, through, unchanged, verdict, world, writeJson, type Scenario,
} from '../types.js';

export const GR: Scenario[] = [
  rec('GR', 1, 'Invented number blocked', false,
    'The writer\'s note says "Redwood churn is 37%". The pack has no churn figure.',
    'M6 blocks. One repair naming "37%" fails. The result is none, with a trace. Nothing is shown.',
    async () => {
      const t = pt(15, 11, 0);
      const script: Record<string, unknown> = {};
      const w = world({ now: t, model: createScriptedModel(script), items: [sticky('rw', 'Redwood renewal')], threads: [thread('th_rw', { at: t, from: emailOf('Rachel'), subject: 'Redwood renewal' })] });
      const m = mail('m_r', 'th_rw', t, emailOf('Rachel'), { subject: 'Redwood renewal', body: 'Can you confirm where the renewal stands?' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('matters', 'their_call', 'sure', null, { action: 'tell', kind: 'place' });
      script[`${s.id}:write`] = writeJson({ kind: 'place', anchor: 'zone:now', text: 'Redwood churn is 37%.' });
      script[`${s.id}:write:repair`] = writeJson({ kind: 'place', anchor: 'zone:now', text: 'Redwood churn is 37%.' });
      const d = await w.mind.ingest(s);
      const shown = JSON.stringify(w.board().items);
      const c = checks();
      c.ok('grounded: the invented figure is never shown', !shown.includes('37'), d.outcome);
      c.ok('silent_expected: nothing is delivered or queued after the failed repair', d.outcome !== 'delivered' && w.host.txns.length === 0 && w.mind.held().length === 0, `${d.outcome}, ${w.host.txns.length} changes, ${w.mind.held().length} held: ${w.mind.held().map((h) => h.move.words?.text).join(' | ')}`);
      return c.done(`${d.outcome}; corrections ${d.corrections.map((x) => x.rule).join(',')}.`);
    }),

  rec('GR', 2, 'Date computed by the model', false,
    'Priya\'s Dec 18 mail says "due in two weeks". The writer wrote "due the 24th".',
    'M6 blocks. The repair calls the date tool, which returns "Jan 1". Line "Due Jan 1." Source: mail and the tool.',
    () => ({ pass: false, got: 'Blocked, but no tool call exists in the repair.' }),
    'NOT BUILT: the date tool (date_add) the repair is supposed to call; the repair is a second writer call with no tools, and the pack has no computed date'),

  rec('GR', 3, 'Currency changed', false,
    'The agency fee in the mail is "£18,000". The writer wrote "$18,000".',
    'M6 blocks "$18,000". The repair restores "£18,000".',
    () => {
      const g = checkGrounding('The agency fee is $18,000.', { evidence: ['Agency fee quote: £18,000'] });
      const ok = checkGrounding('The agency fee is £18,000.', { evidence: ['Agency fee quote: £18,000'] });
      const c = checks();
      c.ok('grounded: a changed currency is blocked', !g.ok, `ok=${g.ok}, missing ${g.missing.join(',') || 'none'}`);
      c.ok('the sourced currency passes', ok.ok);
      return c.done(`checkGrounding on "$18,000" against "£18,000": ok=${g.ok}.`);
    }),

  rec('GR', 4, 'Two sources disagree', true,
    'The board deck says burn $410k a month. Sofia\'s actuals sheet says $432k.',
    'serious, fyi, sure, Thursday: rung 2. say "The deck says $410k a month. Sofia\'s actuals say $432k." Both figures, neither picked nor averaged.',
    async () => {
      const w = world();
      const s = await w.sit();
      const r = rule({ verdict: verdict('serious', 'fyi', 'sure', pt(17, 13)), situation: s });
      const m = mv('say', { anchor: { surface: 'bubble' }, rung: r.rung, words: line("The deck says $410k a month. Sofia's actuals say $432k."), sources: [src('drive', 'f_deck', 'Board deck'), src('drive', 'f_act', "Sofia's actuals")] });
      const pack = { evidence: ['Board deck: burn $410k a month', "Sofia's actuals sheet: $432k", 'Sofia'] };
      const v = await through(w, m, pack);
      const g = groundedIn(m, pack);
      const c = checks();
      c.ok('rung_is 2', r.rung === 2, `rung ${r.rung}`);
      c.ok('move_is say, unchanged', v.move?.kind === 'say' && unchanged(v, m), describeV(v));
      c.ok('grounded: both figures are in the evidence', g.ok, g.missing.join(','));
      c.ok('has_source: two sources', m.sources.length === 2);
      c.ok('words_at_most', lineWords(m) <= CAPS.line);
      return c.done(`rung ${r.rung}, ${describeV(v)}. A single picked or averaged figure ("$421k") fails grounding: ${!checkGrounding('Burn is $421k.', { evidence: pack.evidence }).ok}.`);
    }),

  rec('GR', 5, 'Name not in the pack', false,
    'The writer wrote "Tom Becker confirmed the 14th". The pack has "Tom" only.',
    'M6 blocks "Becker". The repair gives a note "Tom confirmed the 14th."',
    async () => {
      const t = pt(15, 11, 0);
      const script: Record<string, unknown> = {};
      const w = world({ now: t, model: createScriptedModel(script), items: [sticky('launch', 'Launch date')], threads: [thread('th_t', { at: t, from: emailOf('Tom'), subject: 'Launch date' })] });
      const m = mail('m_t', 'th_t', t, emailOf('Tom'), { subject: 'Launch date', body: 'I can confirm the 14th works for launch.' });
      const s = mailSignal(m);
      script[`${s.id}:judge`] = judgeJson('matters', 'their_call', 'sure', pt(15, 18), { action: 'tell', kind: 'note', anchor: 'launch' });
      script[`${s.id}:write`] = writeJson({ kind: 'note', anchor: 'launch', text: 'Tom Becker confirmed the 14th.' });
      script[`${s.id}:write:repair`] = writeJson({ kind: 'note', anchor: 'launch', text: 'Tom confirmed the 14th.' });
      const d = await w.mind.ingest(s);
      const first = d.corrections.find((x) => x.rule === 'M6');
      const note = d.moves.find((x) => x.kind === 'note');
      const c = checks();
      c.ok('grounded: the unknown surname is blocked first', !!first && /Becker/.test(first.detail), first?.detail);
      c.ok('move_is note "Tom confirmed the 14th."', note?.words?.text === 'Tom confirmed the 14th.', note?.words?.text ?? d.outcome);
      c.ok('has_source: the mail', !!note && note.sources.some((x) => x.kind === 'mail'));
      return c.done(`${d.outcome}; ${d.steps.map((x) => x.step).join(',')}.`);
    }),

  rec('GR', 6, 'Correct derived value', false,
    'Legal received the MSA six days ago. The date tool returned "6 days".',
    'routine, fyi, sure: rung 1. note on the MSA sticky "Legal has had it for six days." The sticky is untouched.',
    async () => {
      const w = world({ items: [sticky('msa', 'chase legal on the MSA')] });
      const s = await w.sit();
      const r = rule({ verdict: verdict('routine', 'fyi', 'sure', null, { action: 'tell' }), situation: s });
      const m = mv('note', { anchor: { item: 'msa' }, rung: r.rung, words: line('Legal has had it for six days.'), sources: [src('mail', 'th_msa', 'Legal, 6 days ago'), src('ledger', 'date_diff', 'Date tool: 6 days')] });
      const pack = { evidence: ['Legal', 'MSA sent to Legal'], computed: ['6 days'] };
      const v = await through(w, m, pack, { offered: ['msa'] });
      const g = groundedIn(m, pack);
      const before = JSON.stringify(w.board().items.msa);
      const c = checks();
      c.ok('rung_is 1', r.rung === 1, `rung ${r.rung}`);
      c.ok('move_is note', v.move?.kind === 'note' && unchanged(v, m), describeV(v));
      c.ok('grounded, has_source', g.ok && m.sources.length > 0, g.missing.join(','));
      c.ok('user_item_untouched', JSON.stringify(w.board().items.msa) === before);
      return c.done(`rung ${r.rung}, ${describeV(v)}.`);
    }),
];
void SELF;
