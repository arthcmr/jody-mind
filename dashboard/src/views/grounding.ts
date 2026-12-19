import { checkGrounding } from '../../../src/index.js';
import { h, icon } from '../dom.js';
import { btn, card, field, pageHeader } from '../ui.js';

const PRESETS = {
  pass: {
    label: 'A line that passes',
    evidence: 'Rachel Kim at Redwood Utilities wrote on Monday: please confirm the renewal terms by 3pm.\nThe renewal is 420k for 24 months.',
    say: 'Rachel wants the 420k renewal confirmed by 3pm.',
  },
  fail: {
    label: 'A line with an invented figure',
    evidence: 'Rachel Kim at Redwood Utilities wrote on Monday: please confirm the renewal terms by 3pm.\nThe renewal is 420k for 24 months.',
    say: 'Rachel wants the 450k renewal confirmed by 3pm.',
  },
};
const st = { evidence: PRESETS.pass.evidence, say: PRESETS.pass.say };

export function groundingView(root: HTMLElement): void {
  const result = h('div', { id: 'grounding-result' });
  const ev = h('textarea', { rows: 6, id: 'g-evidence', value: st.evidence, spellcheck: false, aria: { label: 'The evidence' } });
  const say = h('textarea', { rows: 3, id: 'g-say', value: st.say, spellcheck: false, aria: { label: 'What Jody wants to say' } });

  const check = () => {
    st.evidence = ev.value; st.say = say.value;
    const g = checkGrounding(say.value, { evidence: ev.value.split('\n').filter((l) => l.trim()), names: ['Rachel Kim'] });
    const missing = new Set(g.missing);
    const okItems = g.checked.filter((c) => !missing.has(c));
    result.replaceChildren(
      h('div', { class: `verdict ${g.ok ? 'ok' : 'bad'}`, id: 'grounding-verdict' }, icon(g.ok ? 'tick' : 'cross', 18),
        h('span', { text: g.ok ? 'Everything Jody wants to say is in the evidence. It can say this.' : 'Something is not in the evidence. Jody would not say this.' })),
      h('div', { class: 'two-lists' },
        h('div', {}, h('h3', { class: 'sub-h', text: 'Checked and found' }),
          okItems.length ? h('ul', { class: 'chips' }, okItems.map((c) => h('li', { class: 'chip ok', text: c }))) : h('p', { class: 'muted', text: g.checked.length ? 'None of them were found.' : 'Nothing to check yet. Plain words need no evidence.' })),
        h('div', {}, h('h3', { class: 'sub-h', text: 'Missing from the evidence' }),
          g.missing.length ? h('ul', { class: 'chips' }, g.missing.map((c) => h('li', { class: 'chip bad', text: c }))) : h('p', { class: 'muted', text: 'Nothing is missing.' }))));
  };
  ev.addEventListener('input', check);
  say.addEventListener('input', check);
  const setPreset = (k: keyof typeof PRESETS) => { ev.value = PRESETS[k].evidence; say.value = PRESETS[k].say; check(); };

  root.replaceChildren(
    pageHeader('Grounding', 'Every number, date, time and name Jody shows must appear in what it was given. This is a plain text check, run by code.'),
    h('div', { class: 'two-col' },
      card('Try it', field('The evidence', ev, 'What Jody was shown: one fact per line.'), field('What Jody wants to say', say),
        h('div', { class: 'row' }, btn(PRESETS.pass.label, () => setPreset('pass'), { small: true, id: 'preset-pass' }), btn(PRESETS.fail.label, () => setPreset('fail'), { small: true, id: 'preset-fail' }))),
      card('Result', result)));
  check();
}
