import { runScenarios, summarize, SCENARIOS } from '../../../src/scenarios/index.js';
import type { ScenarioResult } from '../../../src/sim/index.js';
import { h } from '../dom.js';
import { btn, card, field, pageHeader, select } from '../ui.js';
import { plain } from '../words.js';

type Status = 'passes' | 'not_built' | 'known_gap' | 'fails';
const statusOf = (r: ScenarioResult): Status => (r.skipped ? (/^NOT BUILT/i.test(r.detail) ? 'not_built' : 'known_gap') : r.pass ? 'passes' : 'fails');
const STATUS_TEXT: Record<Status, string> = { passes: 'Passes', not_built: 'Not built yet', known_gap: 'Known gap', fails: 'Fails' };
const GROUPS: Record<string, string> = { MV: 'Moves', JD: 'Judgment', AK: 'Already knows', CS: 'Cases', GR: 'Grounding', IN: 'Insights', FW: 'First week' };

let results: ScenarioResult[] | undefined;
let running = false;
const filter = { group: 'all', status: 'all', holdout: 'all' };

export function scenariosView(root: HTMLElement): void {
  const render = () => {
    const head = pageHeader('Scenarios', `${SCENARIOS.length} written situations, each one run against the real code. Some are not built yet or are known gaps, and they are listed as such.`,
      btn(running ? 'Running' : results ? 'Run again' : 'Run all scenarios', () => { void run(); }, { primary: true, disabled: running, id: 'run-scenarios' }));
    if (!results) {
      root.replaceChildren(head, card(null, h('p', { class: 'muted', id: 'scenarios-empty', text: 'Press the button to run every scenario. It takes a moment and nothing leaves this page.' })));
      return;
    }
    const sum = summarize(results);
    const by = (s: Status) => results!.filter((r) => statusOf(r) === s).length;
    const totals = card('Totals',
      h('div', { class: 'totals', id: 'scenario-totals' },
        tot(sum.total, 'Scenarios', 'total'), tot(by('passes'), 'Pass', 'passes'), tot(by('not_built'), 'Not built yet', 'not_built'), tot(by('known_gap'), 'Known gap', 'known_gap'), tot(by('fails'), 'Fail', 'fails'),
        tot(sum.holdout.passed, `Held out and passing, of ${sum.holdout.total}`, 'holdout')));
    const bars = card('By group', h('div', { class: 'bars' }, Object.entries(sum.by_group).map(([g, t]) => {
      const pct = (n: number) => `${(n / Math.max(1, t.total)) * 100}%`;
      return h('div', { class: 'bar-row' }, h('div', { class: 'bar-label', text: `${GROUPS[g] ?? g} (${g})` }),
        h('div', { class: 'bar', role: 'img', aria: { label: `${t.passed} pass, ${t.skipped} not built or known gap, ${t.failed} fail, of ${t.total}` } },
          h('i', { class: 'seg-pass', style: `width:${pct(t.passed)}` }), h('i', { class: 'seg-skip', style: `width:${pct(t.skipped)}` }), h('i', { class: 'seg-fail', style: `width:${pct(t.failed)}` })),
        h('div', { class: 'bar-n', text: `${t.passed} of ${t.total}` }));
    })), h('div', { class: 'bar-key' }, h('span', {}, h('i', { class: 'seg-pass' }), 'Passes'), h('span', {}, h('i', { class: 'seg-skip' }), 'Not built or known gap'), h('span', {}, h('i', { class: 'seg-fail' }), 'Fails')));

    const shown = results.filter((r) => (filter.group === 'all' || r.group === filter.group) && (filter.status === 'all' || statusOf(r) === filter.status) && (filter.holdout === 'all' || (filter.holdout === 'yes') === r.holdout));
    const list = card(`Records (${shown.length})`,
      h('div', { class: 'filters' },
        field('Group', select([{ value: 'all', text: 'All groups' }, ...Object.keys(GROUPS).map((g) => ({ value: g, text: `${GROUPS[g]} (${g})` }))], filter.group, (v) => { filter.group = v; render(); })),
        field('Result', select([{ value: 'all', text: 'All' }, { value: 'passes', text: 'Passes' }, { value: 'not_built', text: 'Not built yet' }, { value: 'known_gap', text: 'Known gap' }, { value: 'fails', text: 'Fails' }], filter.status, (v) => { filter.status = v; render(); })),
        field('Held out', select([{ value: 'all', text: 'Either' }, { value: 'yes', text: 'Held out only' }, { value: 'no', text: 'Not held out' }], filter.holdout, (v) => { filter.holdout = v; render(); }))),
      h('ul', { class: 'records', id: 'records' }, shown.map((r) => {
        const s = statusOf(r);
        return h('li', { class: `rec ${s}` }, h('div', { class: 'rec-head' }, h('span', { class: 'rec-id', text: r.id }), h('span', { class: 'rec-title', text: r.title }),
          r.holdout ? h('span', { class: 'tag', text: 'Held out' }) : null, h('span', { class: `tag st-${s}`, text: STATUS_TEXT[s] })),
          h('p', { class: 'rec-detail', text: plain(r.detail) }));
      })));
    root.replaceChildren(head, totals, h('div', { class: 'stack' }, bars, list));
  };
  const run = async () => { running = true; render(); results = await runScenarios(); running = false; render(); };
  render();
}

const tot = (n: number, label: string, id: string) => h('div', { class: 'stat', data: { total: id } }, h('div', { class: 'num', text: String(n) }), h('div', { class: 'lbl', text: label }));
