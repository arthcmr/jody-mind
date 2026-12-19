import './style.css';
import { h } from './dom.js';
import { app, buildDay, modelBadge, subscribe, startMode } from './state.js';
import { dateLine } from './words.js';
import { dayView } from './views/day.js';
import { judgmentView } from './views/judgment.js';
import { watchView } from './views/watch.js';
import { groundingView } from './views/grounding.js';
import { scenariosView } from './views/scenarios.js';
import { modelsView } from './views/models.js';
import { journalView } from './views/journal.js';
import { catalogView } from './views/catalog.js';

type View = (root: HTMLElement) => void | (() => void);
const ROUTES: { path: string; label: string; view: View }[] = [
  { path: '/day', label: 'A day at Lumen Grid', view: dayView },
  { path: '/judgment', label: 'Judgment', view: judgmentView },
  { path: '/watch', label: 'Board watcher', view: watchView },
  { path: '/catalog', label: 'Widget catalog', view: catalogView },
  { path: '/grounding', label: 'Grounding', view: groundingView },
  { path: '/scenarios', label: 'Scenarios', view: scenariosView },
  { path: '/models', label: 'Models', view: modelsView },
  { path: '/journal', label: 'Journal', view: journalView },
];

buildDay(startMode());

const appEl = document.getElementById('app')!;
const nav = h('nav', { class: 'nav', aria: { label: 'Views' } });
const badge = h('span', { class: 'badge', id: 'model-badge', role: 'status' });
const dateEl = h('span', { class: 'date', id: 'day-date' });
const main = h('main', { class: 'main', id: 'main' });
const toasts = h('div', { class: 'toasts', role: 'status', aria: { live: 'polite' } });

appEl.append(
  h('div', { class: 'shell' },
    h('aside', { class: 'side' }, h('div', { class: 'brand' }, h('span', { class: 'brand-dot', aria: { hidden: true } }), 'Jody mind'), nav,
      h('p', { class: 'side-note', text: 'The real library runs in this page. Only the outside world is simulated.' })),
    h('div', { class: 'content' },
      h('header', { class: 'top' }, h('span', { class: 'product', text: 'Jody mind' }), h('span', { class: 'spacer' }), dateEl, badge),
      main)),
  toasts);

let cleanup: void | (() => void);
const current = () => ROUTES.find((r) => `#${r.path}` === location.hash) ?? ROUTES[0]!;

function route(): void {
  if (typeof cleanup === 'function') cleanup();
  const r = current();
  nav.replaceChildren(...ROUTES.map((x) => h('a', { class: `nav-link${x === r ? ' on' : ''}`, href: `#${x.path}`, aria: { current: x === r ? 'page' : undefined }, text: x.label })));
  main.scrollTop = 0;
  main.replaceChildren();
  cleanup = r.view(main);
}

function chrome(): void {
  const b = modelBadge();
  badge.textContent = b.text;
  badge.className = `badge ${b.kind}`;
  badge.title = b.kind === 'scripted' ? 'Answers are written in advance. No real model is asked.' : b.kind === 'none' ? 'No model at all. Code judges and writes with templates.' : 'A real model through OpenRouter, with your key.';
  dateEl.textContent = dateLine(app.day.day_start, app.day.tz);
  toasts.replaceChildren(...app.toasts.map((t) => h('div', { class: 'toast', text: t.text })));
}

subscribe(chrome);
window.addEventListener('hashchange', route);
if (!location.hash) location.hash = '#/day';
chrome();
route();
