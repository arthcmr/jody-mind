/**
 * The widget catalog: the library the Judge can pick from, how code shortlists it, what happens when
 * a widget is asked for or added without being asked, and what the widget ledger recorded. All of it is the real
 * library run against a small simulated host. The shortlist and the tags are code, never a model.
 */
import {
  CASE_TAGS, CONTENT_TAGS, RHYTHM_TAGS, WIDGET_LIMITS, buildSituation, contextTags, createMind, describeShortlist, missingNeeds, proposeWidgetShifts, shortlistWidgets,
} from '../../../src/index.js';
import type { CalEvent, Decision, Mind, Person, Signal, WidgetCard, WidgetEvent } from '../../../src/index.js';
import { SIM_CATALOG, SIM_EXTRA_CARDS, createScriptedModel, createSimHost, type SimHost } from '../../../src/sim/index.js';
import { drawBoard } from '../board.js';
import { h } from '../dom.js';
import { SELF, TUE_10, TZ } from '../sample.js';
import { btn, card, gateList, pageHeader } from '../ui.js';
import { didSentence, plain, timeLine } from '../words.js';

const CATALOG: WidgetCard[] = [...SIM_CATALOG, ...SIM_EXTRA_CARDS];
const at = (day: number, h24: number, m = 0) => Date.UTC(2026, 11, day, h24 + 8, m);

const PEOPLE: Person[] = [
  { id: 'p-alex', name: 'Alex Rivera', email: SELF, role: 'self', confirmed: true },
  { id: 'p-rachel', name: 'Rachel Kim', email: 'rachel@redwoodutilities.com', role: 'customer', org: 'Redwood Utilities', confirmed: true },
];

/* ---------------------------------------------------------------- the moments */

interface Moment {
  id: string;
  label: string;
  now: number;
  events: CalEvent[];
  source?: 'mail' | 'calendar' | 'chat' | 'board' | 'ask' | 'insight';
  role?: Person['role'];
  text?: string;
  about: string;
}
const ev = (id: string, title: string, start: number, end: number): CalEvent =>
  ({ id, title, start, end, attendees: [{ email: SELF, response: 'accepted', self: true }, { email: 'rachel@redwoodutilities.com', response: 'accepted' }] });

const MOMENTS: Moment[] = [
  { id: 'renewal', label: 'Customer renewal mail', now: TUE_10, events: [], source: 'mail', role: 'customer', text: 'Redwood renewal pricing question', about: 'Tuesday 10:00. A customer writes about a renewal.' },
  { id: 'board_week', label: 'Board week, deal open', now: TUE_10, events: [ev('ev-board', 'Board meeting', at(17, 9), at(17, 10))], source: 'mail', role: 'customer', text: 'Redwood renewal contract', about: 'Tuesday 10:00. The board meets on Thursday and a renewal is open.' },
  { id: 'monday', label: 'Monday morning', now: at(14, 7, 45), events: [], about: 'Monday 7:45. Nothing has come in yet.' },
  { id: 'hiring', label: 'Hiring thread', now: TUE_10, events: [], source: 'mail', role: 'peer', text: 'Interview loop and candidate feedback for the senior engineer', about: 'Tuesday 10:00. A mail about candidates and interviews.' },
  { id: 'meeting', label: 'Meeting in 30 minutes', now: TUE_10, events: [ev('ev-soon', 'Redwood renewal call', TUE_10 + 30 * 60000, TUE_10 + 60 * 60000)], source: 'calendar', about: 'Tuesday 10:00. A call starts at 10:30.' },
];

const CONNECTIONS: { id: string; label: string }[] = [{ id: 'mail', label: 'Mail' }, { id: 'calendar', label: 'Calendar' }, { id: 'drive', label: 'Drive' }];
/** What a card says it needs, in words. */
const NEED_NAME: Record<string, string> = { gmail: 'Mail', gcal: 'Calendar', gdrive: 'Drive', page: 'The open page' };
const GROUPS: { label: string; of: readonly string[] }[] = [{ label: 'Case', of: CASE_TAGS }, { label: 'Rhythm', of: RHYTHM_TAGS }, { label: 'Content', of: CONTENT_TAGS }];
const tagText = (t: string) => t.replace(/_/g, ' ');

/* ---------------------------------------------------------------- state that survives a redraw */

interface Pick { moment: string; on: Set<string>; firstWeek: boolean }
const pick: Pick = { moment: 'renewal', on: new Set(CONNECTIONS.map((c) => c.id)), firstWeek: false };
const typed = { text: 'add the hiring widget' };

interface Session {
  host: SimHost; mind: Mind; script: Record<string, unknown>; access: { connected: string[]; missing: string[] };
  n: number; fresh: Set<string>; result: { title: string; line: string; decision: Decision; undo?: string } | null;
}
let session: Session | undefined;

function create(): Session {
  const script: Record<string, unknown> = {};
  const host = createSimHost({
    now: TUE_10, self: SELF, people: PEOPLE, catalog: CATALOG, attention: { tab_in_front: true, last_seen_at: TUE_10 },
    model: createScriptedModel(script, { name: 'scripted' }),
  });
  const access = { connected: [...pick.on], missing: [] as string[] };
  const mind = createMind(host.ports, { principal: { name: 'Alex Rivera', role: 'COO', email: SELF, working_hours: ['08:00', '18:00'] }, tz: TZ, access });
  return { host, mind, script, access, n: 0, fresh: new Set(), result: null };
}

/* ---------------------------------------------------------------- small pieces */

const tagChip = (t: string, hit = false) => h('span', { class: `tag${hit ? ' hit' : ''}`, text: tagText(t) });

function tagGroups(tags: readonly string[], hits: readonly string[] = []): HTMLElement[] {
  return GROUPS.flatMap((g) => {
    const mine = tags.filter((t) => g.of.includes(t));
    return mine.length ? [h('div', { class: 'tag-group' }, h('span', { class: 'gl', text: g.label }), mine.map((t) => tagChip(t, hits.includes(t))))] : [];
  });
}

/* ---------------------------------------------------------------- the library */

function library(connected: readonly string[]): HTMLElement {
  const rows = CATALOG.map((c) => {
    const missing = missingNeeds(c, connected);
    return h('tr', { data: { key: c.key } },
      h('td', {}, h('div', { class: 'cand-name', text: c.name }), h('div', { class: 'mono muted', text: c.key })),
      h('td', {}, h('div', { text: c.shows }), h('div', { class: 'muted', text: `Use it ${c.use_when}.` })),
      h('td', {}, c.needs.length
        ? c.needs.map((n) => h('div', { text: `${NEED_NAME[n] ?? n}: ${missing.includes(n) ? 'not connected here' : 'connected here'}` }))
        : h('span', { class: 'muted', text: 'Nothing' })),
      h('td', {}, tagGroups(c.tags)),
      h('td', {}, h('div', { class: 'flags' },
        h('span', { class: 'tag', text: c.accepts ? 'Jody may refresh it' : 'Jody may not refresh it' }),
        h('span', { class: 'tag', text: c.singleton ? 'One at a time' : 'Several allowed' }),
        h('span', { class: 'tag', text: c.uses_model ? 'Uses a model' : 'No model' }))));
  });
  return card(`The library (${CATALOG.length} cards)`,
    h('p', { class: 'cat-lead', text: 'Every widget Jody can reach for. Jody never sees this whole list. Code picks a few cards for each moment, and only those reach the Judge.' }),
    h('div', { class: 'table-wrap' }, h('table', { class: 'data', id: 'catalog-table' },
      h('thead', {}, h('tr', {}, ['Widget', 'What it shows and when to use it', 'What it needs', 'Tags', 'How Jody may use it'].map((t) => h('th', { text: t })))),
      h('tbody', {}, rows))));
}

/* ---------------------------------------------------------------- try a moment */

function moment(rerender: () => void, connected: string[]): HTMLElement {
  const m = MOMENTS.find((x) => x.id === pick.moment) ?? MOMENTS[0]!;
  const sit = buildSituation({
    now: m.now, tz: TZ, events: m.events, attention: { tab_in_front: true, last_seen_at: m.now, typing_to_jody: false, meeting_tab_in_front: false },
    board: { items: {}, order: [], view: { x: 0, y: 0, w: 1320, h: 840 } },
    principal: { name: 'Alex Rivera', role: 'COO', email: SELF, working_hours: ['08:00', '18:00'], brief_at: '07:30' },
    counters: { nudges_today: 0, last_nudge_at: null, questions_today: 0, reactions_today: 0 }, last_outputs: [], access: { connected, missing: [] },
  });
  const tags = contextTags({ situation: sit, ...(m.source ? { source: m.source } : {}), ...(m.role ? { role: m.role } : {}), ...(m.text ? { text: m.text } : {}), first_week: pick.firstWeek });
  const ctx = { tags, on_board: [] as string[], connected, blocked: [] as string[] };
  const list = shortlistWidgets(CATALOG, ctx);
  // The same pick if every connection were on: the difference is what a missing connection cost.
  const everything = shortlistWidgets(CATALOG, { ...ctx, connected: ['mail', 'calendar', 'drive', 'page'], max: CATALOG.length });
  const shownKeys = new Set(list.map((c) => c.key));
  const lost = everything.filter((c) => !shownKeys.has(c.key) && missingNeeds(c, connected).length);

  const presets = h('div', { class: 'examples', id: 'moment-presets' }, MOMENTS.map((x) =>
    h('button', { class: `btn small${x.id === pick.moment ? ' chosen' : ''}`, type: 'button', text: x.label, aria: { pressed: x.id === pick.moment }, on: { click: () => { pick.moment = x.id; rerender(); } } })));
  const toggles = h('div', { class: 'toggles', id: 'connection-toggles' },
    h('span', { class: 'ctl-label', text: 'Connected in this simulation' }),
    CONNECTIONS.map((c) => h('label', { class: 'toggle' },
      h('input', { type: 'checkbox', checked: pick.on.has(c.id), on: { change: (e) => { if ((e.target as HTMLInputElement).checked) pick.on.add(c.id); else pick.on.delete(c.id); if (session) session.access.connected = [...pick.on]; rerender(); } } }), c.label)),
    h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked: pick.firstWeek, on: { change: (e) => { pick.firstWeek = (e.target as HTMLInputElement).checked; rerender(); } } }), 'First week with Jody'));

  const cands = list.length
    ? list.map((c, i) => {
      const hit = c.tags.filter((t) => tags.includes(t));
      return h('li', { class: 'cand', data: { key: c.key } },
        h('span', { class: 'cand-n', text: String(i + 1) }),
        h('div', {}, h('div', {}, h('span', { class: 'cand-name', text: c.name }), ' ', h('span', { class: 'mono muted', text: c.key })),
          h('div', { class: 'muted', text: c.use_when ? `Use it ${c.use_when}.` : c.shows }),
          h('div', { class: 'tag-group' }, h('span', { class: 'gl', text: 'Matched' }), hit.map((t) => tagChip(t, true)))));
    })
    : [h('li', { class: 'muted', text: 'No card fits this moment, so the Judge sees no widget at all.' })];

  const lines = describeShortlist(list);
  return card('Try a moment',
    h('p', { class: 'cat-lead', text: 'Pick a moment. Code reads it, turns it into tags, and ranks the library against them. No model is asked. The Judge sees five cards at most, however large the library grows.' }),
    presets, toggles,
    h('p', { class: 'muted', id: 'moment-about', text: m.about }),
    h('h3', { class: 'sub-h', text: 'Tags of this moment' }),
    tags.length ? h('div', { class: 'chips', id: 'context-tags' }, tags.map((t) => h('span', { class: 'chip', text: tagText(t) }))) : h('p', { class: 'muted', id: 'context-tags', text: 'None. Nothing in this moment points at a widget.' }),
    h('h3', { class: 'sub-h', text: `The shortlist, best first (${list.length} of at most ${WIDGET_LIMITS.candidates})` }),
    h('ol', { class: 'cands', id: 'shortlist' }, cands),
    lost.length ? h('p', { class: 'muted', id: 'lost-note', text: `Left out because a connection is off: ${lost.map((c) => `${c.name} needs ${missingNeeds(c, connected).map((n) => NEED_NAME[n] ?? n).join(' and ')}`).join('; ')}.` }) : null,
    h('h3', { class: 'sub-h', text: 'What the Judge would read' }),
    lines ? h('pre', { class: 'code', id: 'could-add', text: lines }) : h('p', { class: 'muted', id: 'could-add', text: 'Nothing. With no candidates the prompt has no "Could add" lines.' }));
}

/* ---------------------------------------------------------------- ask for one */

/** The widgets on the board and the notes Jody put on them. */
const widgetsOn = (host: SimHost) => {
  const items = Object.values(host.board().items);
  const ids = new Set(items.filter((i) => i.type === 'widget').map((i) => i.id));
  return items.filter((i) => i.type === 'widget' || (i.type === 'sticker' && !!i.parent && ids.has(i.parent.id)));
};

async function ask(s: Session, text: string): Promise<void> {
  const t = text.trim();
  if (!t) return;
  const before = new Set(widgetsOn(s.host).map((i) => i.id));
  const d = await s.mind.ask(t);
  const now = widgetsOn(s.host);
  const added = now.filter((i) => !before.has(i.id));
  const put = (i: { data: unknown }) => { const r = (i.data as { recipe?: unknown }).recipe; return CATALOG.find((c) => c.key === r)?.name ?? 'the widget'; };
  const said = d.moves.find((m) => m.words)?.words?.text;
  const line = added.find((i) => (i as { type: string }).type === 'widget') ? `Added ${put(added.find((i) => i.type === 'widget')!)} to the board.`
    : /already here/i.test(said ?? '') ? `${(said ?? '').replace(/ is already here\.?$/i, '')} is already on the board, so nothing new was added.`
    : said ? plain(said) : didSentence(d);
  s.fresh = new Set(added.map((i) => i.id));
  const mv = d.moves.find((m) => m.kind === 'widget' && added.some((i) => i.type === 'widget'));
  s.result = { title: `You asked: "${t}"`, line, decision: d, ...(mv ? { undo: mv.id } : {}) };
}

async function propose(s: Session): Promise<void> {
  s.n++;
  const now = s.host.clock.now();
  const id = `cat-mail-${s.n}`;
  const thread = `cat-thread-${s.n}`;
  s.host.threads.set(thread, { thread_id: thread, subject: 'Renewal pricing for next year', participants: ['rachel@redwoodutilities.com', SELF], read: false, first_at: now - 3600000, last_at: now - 60000, last_from: 'rachel@redwoodutilities.com', to_self: true, message_count: 1, self_replied_at: null, other_replies: [] });
  const sig: Signal = { kind: 'mail', id, at: now - 60000, message: { id: `${id}-m`, thread_id: thread, at: now - 60000, from: { name: 'Rachel Kim', email: 'rachel@redwoodutilities.com' }, to: [SELF], cc: [], subject: 'Renewal pricing for next year', body: 'Hi Alex, can we talk through the renewal pricing for next year? We would like to settle the contract this month. Thanks, Rachel', labels: ['UNREAD'] } };
  // The scripted Judge: routine and for information, so the widget goes on the board with a note on it.
  s.script[`${id}:judge`] = { situation: 'A customer opened a renewal that will run for days.', stakes: 'routine', needs_them: 'fyi', deadline: null, sure: 'likely', action: 'stage', intent_kind: 'widget', intent_anchor: 'widget_new:pipeline', reason: 'A renewal will run for days, and a pipeline view keeps it in one place.' };
  const before = new Set(widgetsOn(s.host).map((i) => i.id));
  const d = await s.mind.ingest(sig);
  const added = widgetsOn(s.host).filter((i) => !before.has(i.id));
  s.fresh = new Set(added.map((i) => i.id));
  const widget = added.find((i) => i.type === 'widget');
  const note = added.find((i) => i.type === 'sticker');
  const held = s.mind.held().length;
  const line = widget ? `Jody added the Pipeline widget with a note on it${note ? `: "${(note.data as { text?: string }).text ?? ''}"` : ''}. Undo takes both back.`
    : held ? 'Jody held the Pipeline widget for the next brief.'
      : d.shortlist?.length ? `A check stopped it: ${plain(d.steps[d.steps.length - 1]?.detail ?? didSentence(d))}`
        : 'Nothing was added. Code offered no widget to the Judge, for example because Mail is off or Jody already added one today.';
  const mv = widget ? d.moves.find((m) => m.kind === 'widget') : undefined;
  s.result = { title: 'A customer mail came in (the Judge answer is scripted)', line, decision: d, ...(mv ? { undo: mv.id } : {}) };
}

function askSection(s: Session, rerender: () => void): HTMLElement {
  const input = h('input', { type: 'text', id: 'ask-input', value: typed.text, placeholder: 'Ask for a widget', autocomplete: 'off', spellcheck: true, aria: { label: 'Ask for a widget' },
    on: { input: () => { typed.text = input.value; } } });
  const run = (f: () => Promise<void>) => { void f().then(rerender); };
  const form = h('form', { class: 'note-form', on: { submit: (e) => { e.preventDefault(); run(() => ask(s, input.value)); } } },
    input, h('button', { class: 'btn primary', type: 'submit', id: 'ask-submit', text: 'Ask' }));
  const r = s.result;
  const left = [
    form,
    h('div', { class: 'row' },
      btn('Add one unasked', () => run(() => propose(s)), { id: 'add-unasked', title: 'A customer mail comes in and a scripted Judge answers with the Pipeline widget' }),
      btn('Start over', () => { session = create(); rerender(); }, { id: 'catalog-reset' })),
    h('p', { class: 'muted', text: 'Asking is read by code, so it works with no model. Adding one unasked runs the whole pipeline with a scripted Judge. The widget goes on the board with a short note on it, because Jody was not asked, and Undo takes both back.' }),
    r ? h('div', { class: 'result-line jody', id: 'ask-result' }, h('div', { class: 'muted', text: r.title }), h('div', { class: 'strong-line', text: r.line }),
      r.undo ? btn('Undo', () => { s.mind.undo(r.undo!); s.result = { ...r, line: 'Undone. The widget and its note are gone, and Jody will not add it again for 30 days.' }; delete s.result.undo; s.fresh = new Set(); rerender(); }, { id: 'catalog-undo', title: 'Take the widget and its note off the board' }) : null) : h('p', { class: 'muted', id: 'ask-result', text: 'Nothing asked yet.' }),
    r ? h('div', {}, h('h3', { class: 'sub-h', text: 'Steps' }), gateList(r.decision)) : null,
  ];
  return card('Ask for one',
    h('div', { class: 'ask-grid' },
      h('div', {}, left),
      h('section', { class: 'board-col' },
        h('div', { class: 'board-head' }, h('h3', { class: 'card-title', text: 'A small board' }), h('span', { class: 'spacer' }),
          h('span', { class: 'legend' }, h('i', { class: 'swatch plain' }), 'Alex', h('i', { class: 'swatch jody' }), 'Jody')),
        h('div', { class: 'board-frame', id: 'catalog-board' }, drawBoard({ board: s.host.board(), mind: s.mind, host: s.host, fresh: s.fresh, onChange: () => { s.fresh = new Set(); rerender(); } })))));
}

/* ---------------------------------------------------------------- the ledger */

function eventWords(e: WidgetEvent, name: string): string {
  switch (e.event) {
    case 'proposed': return `Jody added ${name} without being asked, with a note.`;
    case 'added': return `Jody added ${name}.`;
    case 'accepted': return `Alex accepted ${name}.`;
    case 'declined': return `Alex said not now to ${name}.`;
    case 'removed': return `${name} was taken off the board.`;
    case 'wanted': return `Alex added ${name} on their own.`;
    case 'row_opened': return `Alex opened a row in ${name}.`;
  }
}

function ledger(s: Session): HTMLElement {
  const events = s.mind.widgets.events();
  const nameOf = (k: string) => CATALOG.find((c) => c.key === k)?.name ?? k;
  return card('The widget ledger',
    h('p', { class: 'cat-lead', text: 'What happened to each widget key. It holds keys and tags only, never content. Removing a widget, or undoing it, keeps it from being added again for 30 days.' }),
    events.length
      ? h('ul', { class: 'ledger', id: 'widget-ledger' }, events.map((e) => h('li', { data: { event: e.event, key: e.key } },
        h('span', { text: eventWords(e, nameOf(e.key)) }), ' ', h('span', { class: 'muted', text: `${timeLine(e.at, TZ)}${e.tags?.length ? `. Matched: ${e.tags.map(tagText).join(', ')}` : ''}` }))))
      : h('p', { class: 'muted', id: 'widget-ledger', text: 'Nothing yet. Ask for a widget or have Jody add one above.' }),
    widgetShifts(s));
}

/** Suggestions from the ledger. They are for the owner to review and are never applied from here. */
function widgetShifts(s: Session): HTMLElement {
  const list = proposeWidgetShifts({ events: s.mind.widgets.events(), catalog: CATALOG, tagCounts: s.mind.widgets.tagCounts(), now: s.host.clock.now() });
  return h('div', { id: 'widget-shifts' }, h('h3', { class: 'sub-h', text: 'Suggested changes, for the owner to review' }),
    list.length ? h('ul', { class: 'plain-list' }, list.map((x) => h('li', { text: plain(x.why) })))
      : h('p', { class: 'muted', text: 'None yet. It takes several proposals before a pattern shows, and nothing is applied on its own.' }));
}

/* ---------------------------------------------------------------- the view */

export function catalogView(root: HTMLElement): void {
  session ??= create();
  const s = session;
  const render = () => {
    const live = session ?? s;
    const connected = [...pick.on];
    live.access.connected = connected;
    root.replaceChildren(
      pageHeader('Widget catalog', 'The widgets Jody can reach for, how code shortlists a few for each moment, and what happens when one is asked for or added without being asked.'),
      library(connected),
      h('div', { class: 'cat-stack' }, moment(render, connected), askSection(live, render), ledger(live)));
  };
  render();
}
