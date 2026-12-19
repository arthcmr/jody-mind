import { DEFAULT_BUDGETS, MIN, freeSpot, createMind } from '../../../src/index.js';
import type { CalEvent, Decision, Mind, Person } from '../../../src/index.js';
import { SIM_ZONES, createSimHost, type SimHost } from '../../../src/sim/index.js';
import { drawBoard } from '../board.js';
import { h } from '../dom.js';
import { pushToast } from '../state.js';
import { SELF, TUE_10, TZ } from '../sample.js';
import { btn, card, pageHeader } from '../ui.js';
import { didSentence, gateName, plain } from '../words.js';

const PEOPLE: Person[] = [
  { id: 'p-alex', name: 'Alex Rivera', email: SELF, role: 'self', confirmed: true },
  { id: 'p-marcus', name: 'Marcus Hale', email: 'marcus@lumengrid.com', role: 'report', owns: ['security'], confirmed: true },
  { id: 'p-rachel', name: 'Rachel Kim', email: 'rachel@redwoodutilities.com', role: 'customer', org: 'Redwood Utilities', confirmed: true },
];
const at = (day: number, h24: number, m = 0) => Date.UTC(2026, 11, day, h24 + 8, m);
const EVENTS: CalEvent[] = [
  { id: 'ev-redwood', title: 'Redwood renewal call with Rachel', start: at(16, 15), end: at(16, 15, 30), attendees: [{ email: SELF, response: 'accepted', self: true }, { email: 'rachel@redwoodutilities.com', response: 'accepted' }] },
  { id: 'ev-sync', title: 'Staff sync', start: at(17, 9), end: at(17, 9, 30), attendees: [{ email: SELF, response: 'accepted', self: true }, { email: 'marcus@lumengrid.com', response: 'accepted' }] },
];
const EXAMPLES = ['Review pricing Thursday 3pm', 'Email Marcus about the security review', 'When is the Redwood renewal call?', 'Buy milk'];

interface Session { host: SimHost; mind: Mind; n: number; last: Decision[]; lastText: string; asked: boolean }
let session: Session | undefined;

function create(): Session {
  const host = createSimHost({ now: TUE_10 - 60 * MIN, self: SELF, people: PEOPLE, events: EVENTS, attention: { tab_in_front: true, last_seen_at: TUE_10 - 60 * MIN } });
  const mind = createMind(host.ports, { principal: { name: 'Alex Rivera', role: 'COO', email: SELF, working_hours: ['08:00', '18:00'] }, tz: TZ, access: { connected: ['mail', 'calendar'], missing: [] } });
  mind.on((e) => { if (e.type === 'action') pushToast(`Host would now ${e.action.kind === 'draft' ? 'draft this' : e.action.kind === 'hold' ? 'hold the time on the calendar' : e.action.kind === 'confirm' ? 'look for times' : 'run this'}`); });
  return { host, mind, n: 0, last: [], lastText: '', asked: false };
}

export function watchView(root: HTMLElement): void {
  session ??= create();
  const s = session;
  const render = () => {
    const now = s.host.clock.now();
    const used = s.mind.ledgers.counters(now).reactions;
    const cap = DEFAULT_BUDGETS.board_reactions_per_day;
    const input = h('input', { type: 'text', id: 'note-input', placeholder: 'Write a note as Alex', autocomplete: 'off', spellcheck: true, aria: { label: 'Write a note as Alex' } });
    const submit = async (text: string) => {
      const t = text.trim();
      if (!t) return;
      s.n++;
      const id = `note-${s.n}`;
      const t0 = s.host.clock.now();
      const spot = freeSpot(s.host.board(), SIM_ZONES.to_sort, 160, 112);
      // The person writes the note: this is their edit, not an agent change.
      s.host.userApply([{ op: 'add', item: { id, type: 'sticky', ...spot, w: 160, h: 112, by: 'you', born: t0, data: { text: t } } }]);
      const heard = await s.mind.ingest({ kind: 'board', id: `sig-${id}`, at: t0, signal: { kind: 'created', at: t0, item: id, jodys: false } });
      // Move the clock past the settle time, so Jody treats the note as still.
      s.host.clock.advance((s.mind.config.settle_ms ?? 4000) + 1000);
      const reacted = await s.mind.tick();
      s.last = [heard, ...reacted];
      s.lastText = t;
      s.asked = true;
      render();
    };
    const form = h('form', { class: 'note-form', on: { submit: (e) => { e.preventDefault(); void submit(input.value); } } },
      input, h('button', { class: 'btn primary', type: 'submit', id: 'note-submit', text: 'Add note' }));

    root.replaceChildren(
      pageHeader('Board watcher', 'Write a note on the board as Alex. If Jody can save a step, it leaves one quiet note beside it. Most notes need nothing.'),
      h('div', { class: 'watch-grid' },
        h('section', { class: 'board-col' },
          h('div', { class: 'board-head' }, h('h2', { class: 'card-title', text: 'A small board' }), h('span', { class: 'spacer' }),
            h('span', { class: 'legend' }, h('i', { class: 'swatch plain' }), 'Alex', h('i', { class: 'swatch jody' }), 'Jody')),
          h('div', { class: 'board-frame' }, drawBoard({ board: s.host.board(), mind: s.mind, host: s.host, fresh: new Set(), onChange: render }))),
        h('div', { class: 'stack' },
          card('Write a note as Alex', form,
            h('div', { class: 'examples' }, h('span', { class: 'muted', text: 'Try one:' }), EXAMPLES.map((ex) => btn(ex, () => { void submit(ex); }, { small: true }))),
            h('div', { class: 'budget', id: 'reaction-budget' },
              h('div', { class: 'budget-line' }, h('span', { text: 'Reactions today' }), h('b', { text: `${used} of ${cap}` })),
              h('div', { class: 'meter', role: 'img', aria: { label: `${used} of ${cap} reactions used` } }, h('i', { style: `width:${Math.min(100, (used / cap) * 100)}%` })),
              h('p', { class: 'muted', text: 'Jody reacts to one note once, and at most three times a day.' }))),
          explain(s))));
  };
  render();
}

function explain(s: Session): HTMLElement {
  if (!s.asked) return card('What Jody made of it', h('p', { class: 'muted', text: 'Add a note and the reasoning shows here.' }));
  const reacted = s.last.filter((d) => d.outcome !== 'learned');
  const body: (Node | null)[] = [h('p', { class: 'quote', text: `“${s.lastText}”` })];
  if (!reacted.length) {
    body.push(h('p', { id: 'watch-verdict', text: 'Jody read it and found nothing it could do for you, so it said nothing. That is the usual answer.' }));
    const heard = s.last[0];
    if (heard) body.push(h('ol', { class: 'gates' }, heard.steps.map((x) => h('li', {}, h('span', { class: 'gate', text: gateName(x.step) }), h('span', { class: 'gate-detail', text: plain(x.detail) })))));
  } else {
    for (const d of reacted) {
      const move = d.moves[0];
      body.push(h('p', { id: 'watch-verdict', text: didSentence(d) }));
      if (move?.words) body.push(h('p', { class: 'jody-edge say-line', text: plain(move.words.text) }));
      if (move) body.push(h('p', { class: 'muted', text: `Why: ${plain(move.why)}` }));
      body.push(h('ol', { class: 'gates' }, d.steps.map((x) => h('li', {}, h('span', { class: 'gate', text: gateName(x.step) }), h('span', { class: 'gate-detail', text: plain(x.detail) })))));
      if (move?.sources.length) body.push(h('p', { class: 'muted', text: `Sources: ${move.sources.map((x) => x.label).join('; ')}` }));
    }
  }
  return card('What Jody made of it', ...body);
}
