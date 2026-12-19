import type { Decision, Presence } from '../../../src/index.js';
import { textOf } from '../../../src/index.js';
import { drawBoard, boardUi } from '../board.js';
import { h, icon, type IconName } from '../dom.js';
import { app, buildDay, nextStep, play, runAll, select, subscribe, notify, type ModelMode, recorded } from '../state.js';
import { btn, pageHeader, segmented, statusMark } from '../ui.js';
import { CHANNEL, KIND, OUTCOME, RUNGS, didSentence, gateName, money, plain } from '../words.js';

export function dayView(root: HTMLElement): () => void {
  const render = () => {
    const keep = { tl: root.querySelector('.timeline')?.scrollTop ?? 0, dt: root.querySelector('.detail')?.scrollTop ?? 0 };
    const fresh = app.fresh;
    app.fresh = new Set();
    root.replaceChildren(
      pageHeader('A day at Lumen Grid', 'Watch Jody read one working day, step by step, and decide what deserves Alex’s attention.'),
      controls(),
      funnel(),
      ...(app.error ? [h('div', { class: 'notice bad', role: 'alert', text: app.error })] : []),
      h('div', { class: 'day-grid' }, timeline(), boardColumn(fresh), detail()),
    );
    const tl = root.querySelector('.timeline'); if (tl) tl.scrollTop = keep.tl;
    const dt = root.querySelector('.detail'); if (dt) dt.scrollTop = keep.dt;
    // Keep the current step in view during play.
    const cur = root.querySelector('.step.current'); if (cur && app.playing) cur.scrollIntoView({ block: 'nearest' });
  };
  const off = subscribe(render);
  render();
  return off;
}

/** What was sent to the model for this signal, word for word, and what came back. */
function sentPanels(signalId: string): HTMLElement[] {
  const calls = recorded.get(signalId) ?? [];
  if (!calls.length) return [];
  const STEP: Record<string, string> = { judge: 'Judge', write: 'Writer', repair: 'Writer, second try' };
  const block = (title: string, text: string) => h('div', { class: 'sent-block' }, h('div', { class: 'sent-label', text: title }), h('pre', { class: 'code sent', text }));
  return [h('h4', { class: 'sent-head', text: 'What was sent to the model' }), ...calls.map((c) => {
    const kind = c.tag.split(':').pop() ?? '';
    return h('details', { class: 'sent-call' },
      h('summary', {}, h('span', { text: `${STEP[kind] ?? kind} prompt` }), h('span', { class: 'muted', text: ` ${c.lane}${c.error ? `, failed (${c.error})` : ''}` })),
      block('System', c.system),
      ...c.messages.map((m) => block(m.role === 'user' ? 'Message' : 'Earlier reply', m.content)),
      c.schema ? h('p', { class: 'muted', text: `The reply must be JSON in the "${c.schema}" shape.` }) : null,
      c.reply != null ? block(`Reply${c.model ? ` from ${c.model}` : ''}`, pretty(c.reply)) : block('Reply', c.error ? `No reply. The call failed: ${c.error}.` : 'No reply yet.'),
      h('details', { class: 'sent-raw' }, h('summary', { text: 'The exact request body' }), h('pre', { class: 'code sent', text: c.body }),
        h('p', { class: 'muted', text: 'The key is sent as a header and is never part of this.' })));
  })];
}
const pretty = (text: string): string => { try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; } };

// ---- Controls and funnel -------------------------------------------------------------------

function controls(): HTMLElement {
  const done = app.next >= app.day.steps.length;
  const modes: { value: ModelMode; text: string }[] = [{ value: 'scripted', text: 'Scripted' }, { value: 'none', text: 'No model' }];
  if (app.mode === 'live') modes.push({ value: 'live', text: 'Live' });
  return h('div', { class: 'controls' },
    btn('Next step', () => { void nextStep(); }, { primary: true, disabled: done || app.busy || app.playing, id: 'btn-next' }),
    btn(app.playing ? 'Pause' : 'Play', () => play(), { disabled: done || app.busy && !app.playing, id: 'btn-play' }),
    btn('Run all', () => { void runAll(); }, { disabled: done || app.busy, id: 'btn-all' }),
    btn('Reset', () => buildDay(app.mode), { id: 'btn-reset' }),
    h('span', { class: 'spacer' }),
    h('span', { class: 'ctl-label', text: 'Model' }),
    segmented('Model', modes, app.mode, (m) => buildDay(m)),
    h('span', { class: 'progress', text: `Step ${Math.min(app.next, app.day.steps.length)} of ${app.day.steps.length}` }),
  );
}

function funnel(): HTMLElement {
  const s = app.day.mind.summary();
  const stat = (n: number, label: string, id: string) => h('div', { class: 'stat', data: { stat: id } }, h('div', { class: 'num', text: String(n) }), h('div', { class: 'lbl', text: label }));
  return h('section', { class: 'funnel card', aria: { label: 'Funnel' } },
    h('div', { class: 'big', id: 'funnel-big' }, h('span', { class: 'num', text: String(s.came_in) }), ' came in, ', h('span', { class: 'num jody-ink', text: String(s.reached) }), ' reached Alex'),
    h('div', { class: 'stats' },
      stat(s.came_in, 'Came in', 'came_in'), stat(s.filtered, 'Filtered as noise', 'filtered'), stat(s.already_knew, 'Already knew', 'already_knew'),
      stat(s.quiet, 'Stayed quiet', 'quiet'), stat(s.waiting, 'Waiting', 'waiting'), stat(s.on_board_quietly, 'Quietly on the board', 'on_board_quietly'),
      stat(s.reached, 'Reached Alex', 'reached')));
}

// ---- Timeline ------------------------------------------------------------------------------

function timeline(): HTMLElement {
  const list = h('ol', { class: 'steps' });
  app.day.steps.forEach((st, i) => {
    const r = app.results[i];
    const cls = ['step', r ? 'finished' : 'upcoming', i === app.next ? 'current' : '', i === app.selected ? 'selected' : ''].filter(Boolean).join(' ');
    const row = h('button', { class: 'step-btn', type: 'button', disabled: !r, aria: { current: i === app.next ? 'step' : undefined }, on: { click: () => select(i) } },
      h('span', { class: 'step-time', text: st.time }),
      h('span', { class: 'step-body' },
        h('span', { class: 'step-chan' }, icon((st.channel in CHANNEL ? st.channel : 'detector') as IconName, 13), CHANNEL[st.channel] ?? st.channel,
          st.gap ? h('span', { class: 'gap-tag', title: st.gap, text: 'Known gap' }) : null),
        h('span', { class: 'step-label', text: st.label })),
      statusMark(r ? r.ok : null, app.mode !== 'scripted'));
    list.append(h('li', { class: cls, data: { step: st.id } }, row));
  });
  return h('aside', { class: 'timeline card', aria: { label: 'Timeline' } }, h('h2', { class: 'card-title', text: 'The day' }), list);
}

// ---- Board column --------------------------------------------------------------------------

const decisionsOf = (): Decision[] => (app.selected >= 0 ? app.results[app.selected]?.decisions ?? [] : []);

function boardColumn(fresh: Set<string>): HTMLElement {
  const sel = decisionsOf();
  const mark = new Set<string>();
  for (const d of sel) for (const m of d.moves) for (const id of app.day.mind.journal.get(m.id)?.created ?? []) mark.add(id);
  const board = app.day.host.board();
  const items = Object.values(board.items);
  const jody = items.filter((i) => i.by === 'jody' && i.type !== 'result' && i.type !== 'edge').length;
  return h('section', { class: 'board-col' },
    h('div', { class: 'board-head' },
      h('h2', { class: 'card-title', text: 'The board' }),
      h('span', { class: 'muted', text: `${items.filter((i) => i.by !== 'jody').length} of Alex’s items, ${jody} of Jody’s` }),
      h('span', { class: 'spacer' }),
      h('span', { class: 'legend' }, h('i', { class: 'swatch plain' }), 'Alex', h('i', { class: 'swatch jody' }), 'Jody'),
      segmented('Board size', [{ value: 'fit', text: 'Fit' }, { value: 'large', text: 'Large' }], boardUi.zoom, (z) => { boardUi.zoom = z; notify(); })),
    h('div', { class: 'board-frame' }, drawBoard({ board, mind: app.day.mind, host: app.day.host, fresh, mark, onChange: notify })),
    presenceStrip(sel));
}

function presenceStrip(ds: Decision[]): HTMLElement {
  const out: HTMLElement[] = [];
  const board = app.day.host.board();
  ds.forEach((d) => d.presence.forEach((p: Presence, i) => {
    const move = d.moves[i];
    if (p.bubble) {
      const refs = p.bubble.refs.map((id) => board.items[id]).filter((x) => !!x).map((it) => h('span', { class: 'ref', text: textOf(it!).slice(0, 28) }));
      out.push(h('div', { class: 'bubble jody-edge', data: { kind: 'bubble' } }, h('div', { class: 'pres-kind', text: 'Jody says' }), h('div', { text: plain(p.bubble.text) }), refs.length ? h('div', { class: 'refs' }, refs) : null));
    }
    if (p.notification) {
      out.push(h('div', { class: 'notif jody-edge', data: { kind: 'notification' } }, h('div', { class: 'pres-kind', text: 'Notification sent to Alex' }), h('div', { class: 'notif-title', text: plain(p.notification.title) }), h('div', { text: plain(p.notification.body) })));
    }
    if (p.toast && move) {
      out.push(h('div', { class: 'toast-line jody-edge', data: { kind: 'toast' } }, h('span', { text: `${plain(p.toast.title)}.` }),
        btn('Undo', () => { app.day.mind.undo(move.id); notify(); }, { small: true })));
    }
  }));
  if (!out.length) return h('div', { class: 'presence empty muted', text: ds.length ? 'Nothing was said out loud in this step.' : 'What Jody says out loud will show here: a line in the bubble, a notification or an undo toast.' });
  return h('div', { class: 'presence' }, out);
}

// ---- Detail --------------------------------------------------------------------------------

function detail(): HTMLElement {
  const r = app.results[app.selected];
  if (!r) return h('aside', { class: 'detail card' }, h('h2', { class: 'card-title', text: 'What happened' }), h('p', { class: 'muted', text: 'Press Next step. Each step shows what a good chief of staff would do, then what Jody did and why.' }));
  const st = r.step;
  const open = r.decisions.findIndex((d) => d.outcome !== 'noise');
  return h('aside', { class: 'detail card', aria: { label: 'Step detail' } },
    h('div', { class: 'detail-head' }, h('span', { class: 'step-time', text: st.time }), h('span', { class: 'detail-title', text: st.label })),
    // The expectations were written for the scripted answers. With a live model or no model, a
    // different answer is a different judgment to read and weigh, not a failed check.
    app.mode === 'scripted'
      ? h('div', { class: `check ${r.ok ? 'ok' : 'bad'}` }, statusMark(r.ok), h('span', { text: r.ok ? `Matches what was expected: ${plain(r.why)}` : `Does not match: ${plain(r.why)}` }))
      : h('div', { class: `check ${r.ok ? 'ok' : 'differs'}` }, statusMark(r.ok, true), h('span', { text: r.ok ? `Same as the scripted run: ${plain(r.why)}` : `Differs from the scripted run: ${plain(r.why)} The scripted run is a reference here, not a pass mark. Read the gates below to see why.` })),
    st.gap ? h('div', { class: 'notice' }, h('strong', { text: 'Known gap. ' }), plain(st.gap)) : null,
    h('div', { class: 'compare' },
      h('div', { class: 'cmp' }, h('div', { class: 'cmp-h', text: 'What a good chief of staff would do' }), h('p', { text: plain(st.good) })),
      h('div', { class: 'cmp jody-edge' }, h('div', { class: 'cmp-h', text: 'What Jody did' }),
        r.decisions.length ? h('ul', { class: 'did' }, r.decisions.map((d) => h('li', {}, h('span', { class: 'did-title', text: `${d.title}: ` }), didSentence(d)))) : h('p', { text: 'No decision was made.' }))),
    r.decisions.map((d, i) => decisionBlock(d, r.decisions.length === 1 || i === Math.max(0, open))));
}

function decisionBlock(d: Decision, open: boolean): HTMLElement {
  const rung = d.ruling?.rung ?? d.moves[0]?.rung;
  const body: (Node | null)[] = [];
  if (d.ruling) {
    const v = d.ruling.verdict;
    body.push(h('div', { class: 'sec' }, h('h4', { text: 'How Jody read it' }),
      h('p', { text: plain(v.situation) }),
      h('dl', { class: 'kv' },
        h('dt', { text: 'Stakes' }), h('dd', { text: v.stakes }), h('dt', { text: 'Needs Alex' }), h('dd', { text: v.needs_them.replace(/_/g, ' ') }),
        h('dt', { text: 'How sure' }), h('dd', { text: v.sure }), h('dt', { text: 'Can it wait' }), h('dd', { text: d.ruling.can_wait.replace(/_/g, ' ') }),
        d.judged_by ? h('dt', { text: 'Judged by' }) : null, d.judged_by ? h('dd', { text: d.judged_by === 'model' ? (app.mode === 'live' ? 'a live model' : 'the scripted model') : d.judged_by === 'rules' ? 'a rule' : 'code' }) : null)));
  }
  body.push(h('div', { class: 'sec' }, h('h4', { text: 'Gates, in order' }),
    d.steps.length ? h('ol', { class: 'gates' }, d.steps.map((s) => h('li', {}, h('span', { class: 'gate', text: gateName(s.step) }), h('span', { class: 'gate-detail', text: plain(s.detail) })))) : h('p', { class: 'muted', text: 'No gate recorded anything.' })));
  body.push(h('div', { class: 'sec' }, h('h4', { text: 'How loud' }), ladder(rung)));
  if (d.ruling?.trail.length) body.push(h('div', { class: 'sec' }, h('h4', { text: 'Ruling trail' }), h('ol', { class: 'trail' }, d.ruling.trail.map((t) => h('li', { text: plain(t) })))));
  if (d.corrections.length) body.push(h('div', { class: 'sec' }, h('h4', { text: 'Corrections by the checks' }),
    h('ul', { class: 'plain-list' }, d.corrections.map((c) => h('li', {}, h('strong', { text: `${c.rule.replace(/[._]/g, ' ')}: ` }), plain(c.detail))))));
  const sources = d.moves.flatMap((m) => m.sources);
  if (sources.length) body.push(h('div', { class: 'sec' }, h('h4', { text: 'Sources' }), h('ul', { class: 'plain-list' }, sources.map((s) => h('li', { text: s.label })))));
  const metaKinds = [...new Set(d.moves.map((m) => KIND[m.kind]))];
  if (metaKinds.length) body.push(h('div', { class: 'sec' }, h('h4', { text: 'Made' }), h('p', { text: metaKinds.join(', ') })));
  body.push(h('div', { class: 'sec' }, h('h4', { text: 'Model calls' }),
    d.model_calls.length ? h('table', { class: 'mini' }, h('thead', {}, h('tr', {}, ['Lane', 'Model', 'In', 'Out', 'Cost'].map((t) => h('th', { text: t })))),
      h('tbody', {}, d.model_calls.map((c) => h('tr', {}, h('td', { text: c.lane }), h('td', { text: app.mode === 'live' ? c.model : `${c.model} (scripted)` }), h('td', { class: 'n', text: String(c.in) }), h('td', { class: 'n', text: String(c.out) }), h('td', { class: 'n', text: money(c.cost_usd) })))))
      : h('p', { class: 'muted', text: 'No model was called for this one.' }),
    d.model_calls.length && app.mode !== 'live' ? h('p', { class: 'muted', text: 'These answers are scripted. No real model was asked, so the cost is zero.' }) : null,
    ...sentPanels(d.signal_id)));
  const el = h('details', { class: 'decision' }, h('summary', {}, h('span', { class: 'dec-title', text: d.title }), h('span', { class: 'dec-outcome', text: OUTCOME[d.outcome] })), body);
  if (open) el.open = true;
  return el;
}

function ladder(rung: number | undefined): HTMLElement {
  if (rung === undefined) return h('p', { class: 'muted', text: 'It never got as far as choosing a rung.' });
  return h('ol', { class: 'ladder' }, RUNGS.map((r) => h('li', { class: r.rung === rung ? 'on' : '' }, h('span', { class: 'rn', text: String(r.rung) }), h('span', { text: r.label }), r.rung === rung ? h('span', { class: 'chosen-tag', text: 'chosen' }) : null)));
}

