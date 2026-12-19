import { DEFAULT_TABLE, rule, clock12, dayLabel } from '../../../src/index.js';
import type { NeedsThem, Sure, Stakes, Verdict, WakeUpRule } from '../../../src/index.js';
import { h } from '../dom.js';
import { DEADLINES, MOMENTS, NEEDS, STAKES, TZ, deadlineAt, nowFor, situationFor, type Deadline, type Moment } from '../sample.js';
import { card, field, pageHeader, select } from '../ui.js';
import { RUNGS, plain } from '../words.js';

const st = { stakes: 'serious' as Stakes, needs: 'only_they_can' as NeedsThem, sure: 'sure' as Sure, deadline: '30min' as Deadline, moment: 'desk' as Moment, nudges: 0, wake: false };

export function judgmentView(root: HTMLElement): void {
  const render = () => {
    const now = nowFor(st.moment);
    const situation = situationFor({ moment: st.moment, nudges: st.nudges });
    const verdict: Verdict = {
      situation: 'A sample message.', stakes: st.stakes, needs_them: st.needs, deadline: deadlineAt(st.deadline, now), sure: st.sure,
      action: 'stage', intent: { kind: 'place', anchor: 'new' }, reason: 'A sample.',
    };
    const wake: WakeUpRule[] = [{ id: 'wake-sample', label: 'Board member, outage or resignation', confirmed: true, match: { keywords: ['outage'] } }];
    const ruling = rule({ verdict, situation, ...(st.wake ? { wake_ups: wake, signal: { text: 'There is an outage' } } : {}) });
    const rerender = () => render();

    const controls = card('What the message is like',
      h('div', { class: 'form-grid' },
        field('Stakes', select(STAKES, st.stakes, (v) => { st.stakes = v; rerender(); })),
        field('Needs them', select([...NEEDS], st.needs, (v) => { st.needs = v; rerender(); })),
        field('How sure Jody is', select([{ value: 'guess', text: 'A guess' }, { value: 'likely', text: 'Likely' }, { value: 'sure', text: 'Sure' }] as { value: Sure; text: string }[], st.sure, (v) => { st.sure = v; rerender(); })),
        field('Deadline', select(DEADLINES, st.deadline, (v) => { st.deadline = v; rerender(); })),
        field('The moment', select(MOMENTS, st.moment, (v) => { st.moment = v; rerender(); })),
        field('Nudges already sent today', select([0, 1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), text: String(n) })), String(st.nudges), (v) => { st.nudges = Number(v); rerender(); })),
        h('label', { class: 'check-field' },
          h('input', { type: 'checkbox', checked: st.wake, on: { change: (e) => { st.wake = (e.target as HTMLInputElement).checked; rerender(); } } }),
          h('span', { text: 'A wake-up rule matches' }))));

    const when = ruling.deliver_at != null
      ? `${dayLabel(ruling.deliver_at, now, TZ)} at ${clock12(ruling.deliver_at, TZ)} PT`
      : ruling.rung === 0 ? 'Never shown' : ruling.rung === 1 ? 'Right away, quietly' : 'Right away';
    const r = RUNGS[ruling.rung]!;
    const result = card('What Jody does',
      h('div', { class: 'rung-result', id: 'judgment-result' },
        h('div', { class: 'rung-big' }, h('span', { class: 'rung-num jody-ink', text: String(ruling.rung) }), h('div', {}, h('div', { class: 'rung-name', text: r.label }), h('div', { class: 'muted', text: `Delivered: ${when}` })))),
      h('h3', { class: 'sub-h', text: 'Trail' }),
      h('ol', { class: 'trail' }, ruling.trail.map((t) => h('li', { text: plain(t) }))),
      h('h3', { class: 'sub-h', text: 'The moment' }),
      h('dl', { class: 'kv' },
        h('dt', { text: 'Day' }), h('dd', { text: `${situation.now.weekday}, ${situation.now.part.replace(/_/g, ' ')}` }),
        h('dt', { text: 'In a meeting' }), h('dd', { text: situation.calendar.in_meeting ? situation.calendar.in_meeting.title : 'No' }),
        h('dt', { text: 'Can be reached' }), h('dd', { text: situation.next_reachable.kind === 'now' ? 'Now' : situation.next_reachable.kind === 'breakpoint' ? 'At the next break' : 'With the next brief' }),
        h('dt', { text: 'Can it wait' }), h('dd', { text: ruling.can_wait.replace(/_/g, ' ') })));

    const stakesRows = STAKES.map((s) => s.value);
    const cols = NEEDS.map((n) => n.value);
    const table = card('The rung table',
      h('p', { class: 'muted', text: 'Step one looks up the stakes and who needs it. Later steps can only lower the rung, except a wake-up rule.' }),
      h('table', { class: 'rung-table', id: 'rung-table' },
        h('thead', {}, h('tr', {}, h('th', { text: '' }), NEEDS.map((n) => h('th', { text: n.text })))),
        h('tbody', {}, stakesRows.map((s) => h('tr', {}, h('th', { text: STAKES.find((x) => x.value === s)!.text }),
          cols.map((c) => h('td', { class: s === ruling.verdict.stakes && c === ruling.verdict.needs_them ? 'active' : '', title: `${RUNGS[DEFAULT_TABLE[s][c]]!.label}` }, String(DEFAULT_TABLE[s][c]))))))),
      h('div', { class: 'rung-key' }, RUNGS.map((x) => h('span', {}, h('b', { text: String(x.rung) }), ` ${x.label}`))));

    root.replaceChildren(
      pageHeader('Judgment', 'Change the message and the moment, and see how loudly Jody would speak up. The rule is plain code, not a model.'),
      h('div', { class: 'two-col' }, h('div', { class: 'stack' }, controls, result), table));
  };
  render();
}
