import { clock12, dayLabel } from '../../../src/index.js';
import { h } from '../dom.js';
import { app, notify, subscribe } from '../state.js';
import { btn, card, pageHeader } from '../ui.js';
import { KIND, rungLabel, plain, money } from '../words.js';

export function journalView(root: HTMLElement): () => void {
  const render = () => {
    const day = app.day;
    const mind = day.mind;
    const now = day.host.clock.now();
    const entries = mind.journal.list();
    const held = mind.held();
    const s = mind.summary();
    const when = (t: number) => `${dayLabel(t, now, day.tz)} ${clock12(t, day.tz)} PT`;
    root.replaceChildren(
      pageHeader('Journal', 'Everything Jody did today, with the reason, and a way to take each thing back. It reads the same day as the day view.'),
      h('div', { class: 'two-col even' },
        card('The day so far',
          h('dl', { class: 'kv wide', id: 'day-summary' },
            h('dt', { text: 'Came in' }), h('dd', { text: String(s.came_in) }), h('dt', { text: 'Reached Alex' }), h('dd', { text: String(s.reached) }),
            h('dt', { text: 'Filtered as noise' }), h('dd', { text: String(s.filtered) }), h('dt', { text: 'Already knew' }), h('dd', { text: String(s.already_knew) }),
            h('dt', { text: 'Stayed quiet' }), h('dd', { text: String(s.quiet) }), h('dt', { text: 'Waiting' }), h('dd', { text: String(s.waiting) }),
            h('dt', { text: 'Quietly on the board' }), h('dd', { text: String(s.on_board_quietly) }), h('dt', { text: 'Handled while waiting' }), h('dd', { text: String(s.handled_while_waiting) }),
            h('dt', { text: 'Nudges' }), h('dd', { text: String(s.nudges) }), h('dt', { text: 'Model calls' }), h('dd', { text: `${s.model_calls}${app.mode === 'live' ? '' : ' (scripted)'}` }),
            h('dt', { text: 'Cost' }), h('dd', { text: money(s.cost_usd) }))),
        card(`Held for later (${held.length})`, held.length
          ? h('ul', { class: 'records compact', id: 'held-list' }, held.map((x) => h('li', { class: 'rec' }, h('div', { class: 'rec-head' }, h('span', { class: 'rec-title', text: plain(x.fact) })),
            h('p', { class: 'rec-detail', text: `Comes out ${when(x.deliver_at)}. ${plain(x.reason)} Rung ${x.move.rung}: ${rungLabel(x.move.rung).toLowerCase()}.` }))))
          : h('p', { class: 'muted', text: 'Nothing is waiting.' }))),
      card(`What Jody did (${entries.length})`, entries.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'data', id: 'journal-table' },
          h('thead', {}, h('tr', {}, ['Time', 'What', 'Why', 'Rung', 'Sources', ''].map((t) => h('th', { text: t })))),
          h('tbody', {}, entries.map((e) => h('tr', { class: e.undone_at ? 'undone' : '' },
            h('td', { class: 'mono nowrap', text: when(e.at) }), h('td', {}, h('div', { text: plain(e.label) }), h('div', { class: 'muted', text: KIND[e.kind] })),
            h('td', { text: plain(e.why) }), h('td', { class: 'n', text: `${e.rung}`, title: rungLabel(e.rung) }), h('td', { text: e.sources.map((x) => x.label).join('; ') || 'None' }),
            h('td', {}, e.undone_at ? h('span', { class: 'muted', text: 'Undone' }) : btn('Undo', () => { mind.undo(e.move_id); notify(); }, { small: true })))))))
        : h('p', { class: 'muted', text: 'Nothing yet. Run some steps in the day view and the entries appear here.' })));
  };
  render();
  return subscribe(render);
}
