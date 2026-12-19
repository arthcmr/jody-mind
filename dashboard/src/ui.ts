import type { Decision } from '../../src/index.js';
import { h, icon } from './dom.js';
import { gateName, plain } from './words.js';

export const pageHeader = (title: string, sub: string, ...right: (Node | null)[]): HTMLElement =>
  h('header', { class: 'page-head' },
    h('div', {}, h('h1', { text: title }), h('p', { class: 'sub', text: sub })),
    right.length ? h('div', { class: 'page-actions' }, right) : null);

export const card = (title: string | null, ...body: (Node | string | null | false)[]): HTMLElement =>
  h('section', { class: 'card' }, title ? h('h2', { class: 'card-title', text: title }) : null, body);

/** `differs` is for runs with no script to compare against: a different answer is not a failure. */
export const statusMark = (ok: boolean | null, differs = false): HTMLElement =>
  differs && ok === false ? h('span', { class: 'mark differs', role: 'img', title: 'Differs from the scripted run', aria: { label: 'Differs from the scripted run' }, text: '≠' })
  : ok === null ? h('span', { class: 'mark pending', aria: { label: 'Not run yet' } })
    : h('span', { class: `mark ${ok ? 'ok' : 'bad'}`, role: 'img', aria: { label: ok ? 'Passed' : 'Did not pass' } }, icon(ok ? 'tick' : 'cross', 14));

export const btn = (text: string, onClick: () => void, opts: { primary?: boolean; small?: boolean; disabled?: boolean; id?: string; title?: string } = {}): HTMLButtonElement =>
  h('button', { class: `btn${opts.primary ? ' primary' : ''}${opts.small ? ' small' : ''}`, type: 'button', text, disabled: opts.disabled, ...(opts.id ? { id: opts.id } : {}), ...(opts.title ? { title: opts.title } : {}), on: { click: onClick } });

export function segmented<T extends string>(label: string, options: { value: T; text: string }[], value: T, onPick: (v: T) => void): HTMLElement {
  return h('div', { class: 'segmented', role: 'group', aria: { label } },
    options.map((o) => h('button', { class: `seg${o.value === value ? ' on' : ''}`, type: 'button', text: o.text, aria: { pressed: o.value === value }, on: { click: () => onPick(o.value) } })));
}

export const field = (label: string, control: Node, hint?: string): HTMLElement =>
  h('label', { class: 'field' }, h('span', { class: 'field-label', text: label }), control, hint ? h('span', { class: 'hint', text: hint }) : null);

export function select<T extends string>(options: { value: T; text: string }[], value: T, onPick: (v: T) => void): HTMLSelectElement {
  const s = h('select', { on: { change: () => onPick(s.value as T) } }, options.map((o) => h('option', { value: o.value, text: o.text })));
  s.value = value;
  return s;
}

/** The steps a decision went through, in order. The widget shortlist shows its keys as chips. */
export const gateList = (d: Decision): HTMLElement =>
  h('ol', { class: 'gates' }, d.steps.map((x) => h('li', {},
    h('span', { class: 'gate', text: gateName(x.step) }),
    x.step === 'shortlist' && d.shortlist?.length
      ? h('span', { class: 'gate-detail' }, 'Code picked these cards for the Judge to choose from: ', h('span', { class: 'chips inline' }, d.shortlist.map((k) => h('span', { class: 'chip', text: k }))))
      : h('span', { class: 'gate-detail', text: plain(x.detail) }))));
