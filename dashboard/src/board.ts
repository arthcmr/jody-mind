/**
 * Draws a BoardSnapshot. Every element comes from an item the library put on the board (or from
 * the person's own notes). Positions are world units, inside a container that is scaled to fit.
 */
import { isJodys, metaOf, textOf } from '../../src/index.js';
import type { BoardSnapshot, Item, Mind } from '../../src/index.js';
import type { SimHost } from '../../src/sim/index.js';
import { h } from './dom.js';
import { plain } from './words.js';

export const WORLD = { w: 1320, h: 840 };
/** Height of the world being drawn right now, so bottom anchored chips line up. */
let worldH = WORLD.h;
const ZONE_LABEL: Record<string, string> = { to_sort: 'To sort', now: 'Now', later: 'Later', delegate: 'Delegate', eliminate: 'Eliminate' };
const STAGE_LABEL: Record<string, string> = { working: 'Working', needs: 'Needs you', review: 'Ready to review', done: 'Done' };

export interface BoardOpts {
  board: BoardSnapshot;
  mind: Mind;
  host: SimHost;
  fresh: Set<string>;
  /** Items to ring, such as the ones the selected step made. */
  mark?: Set<string>;
  /** Called after the board changed, so the view can redraw. */
  onChange: () => void;
}

/** View state that survives a redraw: zoom, and the pinned why popover. */
export const boardUi = { zoom: 'fit' as 'fit' | 'large', pinned: null as string | null };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const dataOf = (it: Item) => it.data as Record<string, unknown>;

function place(el: HTMLElement, it: Item, growUp = false): HTMLElement {
  el.style.left = `${it.x}px`;
  el.style.width = `${it.w}px`;
  if (growUp) { el.style.bottom = `${worldH - (it.y + it.h)}px`; el.style.minHeight = `${it.h}px`; }
  else { el.style.top = `${it.y}px`; el.style.minHeight = `${it.h}px`; }
  return el;
}

export function drawBoard(o: BoardOpts): HTMLElement {
  const { board, mind, host } = o;
  // The drawn area: the zones and every item, with a little margin. Chips can sit past the zones.
  const rects = [...Object.values(board.zones ?? {}), ...Object.values(board.items).filter((i) => !i.hidden && i.type !== 'edge')].filter((r): r is NonNullable<typeof r> => !!r);
  // An item the library placed left of the zones (a widget when To sort is full) is still drawn.
  const ox = Math.floor(Math.min(...rects.map((r) => r.x), 40) - 16);
  const oy = Math.max(0, Math.floor(Math.min(...rects.map((r) => r.y), 118) - 70));
  const ww = Math.max(WORLD.w, Math.ceil(Math.max(...rects.map((r) => r.x + r.w)) + 16));
  worldH = Math.max(WORLD.h, Math.ceil(Math.max(...rects.map((r) => r.y + r.h)) + 16));
  const viewW = ww - ox, viewH = worldH - oy;
  const stage = h('div', { class: `stage ${boardUi.zoom}` });
  const sizer = h('div', { class: 'sizer' });
  const world = h('div', { class: 'world', style: `width:${ww}px;height:${worldH}px` });
  sizer.append(world);
  stage.append(sizer);

  for (const [name, r] of Object.entries(board.zones ?? {})) {
    if (!r) continue;
    world.append(h('div', { class: `zone zone-${name}`, style: `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px` }, h('span', { class: 'zone-label', text: ZONE_LABEL[name] ?? name })));
  }

  // Edges first, so items sit on top of the lines.
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('class', 'edges');
  svg.setAttribute('width', String(ww));
  svg.setAttribute('height', String(worldH));
  const center = (it: Item) => ({ x: it.x + it.w / 2, y: it.y + it.h / 2 });
  for (const id of board.order) {
    const it = board.items[id];
    if (!it || it.type !== 'edge') continue;
    const d = dataOf(it);
    const a = board.items[str(d.from)], b = board.items[str(d.to)];
    if (!a || !b) continue;
    const l = document.createElementNS(svgNs, 'line');
    const ca = center(a), cb = center(b);
    l.setAttribute('x1', String(ca.x)); l.setAttribute('y1', String(ca.y)); l.setAttribute('x2', String(cb.x)); l.setAttribute('y2', String(cb.y));
    l.setAttribute('class', 'edge');
    svg.append(l);
  }
  world.append(svg);

  const shown = new Map<string, HTMLElement>();
  for (const id of board.order) {
    const it = board.items[id];
    if (!it || it.hidden || it.type === 'edge') continue;
    const el = drawItem(it, o);
    if (!el) continue;
    el.dataset.id = it.id;
    el.dataset.type = it.type;
    if (isJodys(it)) el.classList.add('jody');
    if (dataOf(it).faded) el.classList.add('faded');
    if (o.fresh.has(it.id)) el.classList.add('enter');
    if (o.mark?.has(it.id)) el.classList.add('marked');
    shown.set(it.id, el);
    world.append(el);
  }

  // Scale to the available width. In large mode the stage scrolls instead.
  let scale = 1;
  const applyScale = () => {
    scale = boardUi.zoom === 'large' ? 0.75 : Math.max(0.2, stage.clientWidth / viewW);
    world.style.transform = `scale(${scale}) translate(${-ox}px, ${-oy}px)`;
    sizer.style.width = `${viewW * scale}px`;
    sizer.style.height = `${viewH * scale}px`;
    positionPop();
  };
  new ResizeObserver(applyScale).observe(stage);

  // The why popover lives outside the scaled world, so its text is always readable.
  let pop: HTMLElement | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  const closePop = () => { pop?.remove(); pop = null; };
  function positionPop() {
    if (!pop) return;
    const el = shown.get(pop.dataset.for ?? '');
    const it = el ? board.items[el.dataset.id ?? ''] : undefined;
    if (!it) { closePop(); return; }
    const pw = 250;
    const left = Math.min(Math.max(4, (it.x - ox) * scale), Math.max(4, viewW * scale - pw - 4));
    const below = (it.y + it.h - oy) * scale + 6;
    pop.style.left = `${left}px`;
    pop.style.top = `${below}px`;
    const bottom = below + pop.offsetHeight;
    if (bottom > viewH * scale && (it.y - oy) * scale - pop.offsetHeight - 6 > 0) pop.style.top = `${(it.y - oy) * scale - pop.offsetHeight - 6}px`;
  }
  function openPop(it: Item) {
    const meta = metaOf(it);
    if (!meta) return;
    clearTimeout(hideTimer);
    if (pop?.dataset.for === it.id) return;
    closePop();
    const labels = (meta.sources ?? []).map((s) => s.label);
    pop = h('div', { class: 'why-pop', role: 'dialog', aria: { label: 'Why Jody did this' }, data: { for: it.id },
      on: { mouseenter: () => clearTimeout(hideTimer), mouseleave: () => scheduleHide() } },
      h('div', { class: 'why-title', text: 'Why' }),
      h('p', { class: 'why-text', text: plain(meta.why ?? 'No reason was recorded.') }),
      labels.length ? h('div', { class: 'why-sources' }, h('div', { class: 'why-sub', text: 'Sources' }), h('ul', {}, labels.map((l) => h('li', { text: l })))) : null,
      h('button', { class: 'btn small', type: 'button', text: 'Undo', on: { click: (e) => {
        e.stopPropagation();
        boardUi.pinned = null;
        mind.undo(meta.move);
        o.onChange();
      } } }),
    );
    sizer.append(pop);
    positionPop();
  }
  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (boardUi.pinned == null) closePop(); }, 350);
  }
  for (const [id, el] of shown) {
    const it = board.items[id]!;
    if (!isJodys(it) || !metaOf(it)) continue;
    el.classList.add('has-why');
    el.addEventListener('mouseenter', () => { if (boardUi.pinned == null) openPop(it); });
    el.addEventListener('mouseleave', () => { if (boardUi.pinned == null) scheduleHide(); });
    el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.stopPropagation();
      if (boardUi.pinned === id) { boardUi.pinned = null; closePop(); } else { boardUi.pinned = id; closePop(); openPop(it); }
    });
  }
  stage.addEventListener('click', () => { boardUi.pinned = null; closePop(); });
  // Restore a pinned popover after a redraw, once the scale is known.
  if (boardUi.pinned) {
    const it = board.items[boardUi.pinned];
    if (it) requestAnimationFrame(() => openPop(it)); else boardUi.pinned = null;
  }
  return stage;

  function drawItem(it: Item, op: BoardOpts): HTMLElement | null {
    const d = dataOf(it);
    switch (it.type) {
      case 'sticky':
        return place(h('div', { class: 'item sticky' }, h('div', { class: 'sticky-text', text: str(d.text) })), it);
      case 'sticker': {
        if (d.kind === 'question') {
          const q = d.question as { text: string; options: string[]; answered: number | null };
          const row = h('div', { class: 'q-options' });
          q.options.forEach((label, i) => {
            const picked = q.answered === i;
            row.append(h('button', {
              class: `btn small${picked ? ' chosen' : ''}`, type: 'button', text: label, disabled: q.answered != null,
              on: { click: (e) => { e.stopPropagation(); void answer(it, q, i, op); } },
            }));
          });
          return place(h('div', { class: 'item sticker question' }, h('div', { class: 'q-text', text: q.text }), row), it);
        }
        const act = d.action as { label: string; kind: string } | undefined;
        const chip = h('div', { class: 'item sticker note' }, h('div', { class: 'chip-text', text: str(d.text) }));
        if (act) chip.append(h('button', { class: 'btn small', type: 'button', text: act.label, on: { click: (e) => { e.stopPropagation(); op.mind.act(it.id); op.onChange(); } } }));
        return place(chip, it, true);
      }
      case 'section': {
        const stageName = str(d.stage);
        return place(h('div', { class: 'item section' },
          h('div', { class: 'section-head' },
            h('div', { class: 'section-title', text: str(d.title) || 'Task' }),
            stageName ? h('span', { class: `stage-pill ${stageName}`, text: STAGE_LABEL[stageName] ?? stageName }) : null)), it);
      }
      case 'result': return place(resultCard(d), it);
      case 'widget': {
        const key = typeof d.recipe === 'string' ? d.recipe : str((d.recipe as { key?: unknown } | undefined)?.key);
        const c = op.mind.catalog().find((x) => x.key === key);
        return place(h('div', { class: 'item widget' },
          h('div', { class: 'widget-name', text: c?.name ?? (key.replace(/_/g, ' ') || 'Widget') }),
          h('div', { class: 'widget-shows', text: c?.shows ?? '' })), it);
      }
      case 'proposal': {
        const el = h('div', { class: 'item proposal' },
          d.widget ? h('div', { class: 'proposal-title', text: `Add the ${str(d.title) || str(d.widget).replace(/_/g, ' ')} widget?` }) : null,
          h('div', { class: 'proposal-text', text: str(d.text) || 'A change to the board' }),
          h('div', { class: 'proposal-actions' },
            h('button', { class: 'btn small primary', type: 'button', text: 'Accept', on: { click: (e) => { e.stopPropagation(); op.mind.resolve(it.id, true); op.onChange(); } } }),
            h('button', { class: 'btn small', type: 'button', text: d.widget ? 'Not now' : 'Decline', on: { click: (e) => { e.stopPropagation(); op.mind.resolve(it.id, false); op.onChange(); } } })));
        return place(el, it);
      }
      case 'doc':
        return place(h('div', { class: 'item doc' }, h('div', { class: 'doc-title', text: str(d.title) || 'Page' }), h('div', { class: 'doc-body', text: str(d.body_md).replace(/^[-#*\s]+/gm, '').split('\n').filter(Boolean).slice(0, 3).join(', ') })), it);
      default:
        return place(h('div', { class: 'item sticky' }, h('div', { class: 'sticky-text', text: textOf(it) || it.type })), it);
    }
  }
}

function resultCard(d: Record<string, unknown>): HTMLElement {
  const kind = str(d.kind);
  const card = h('div', { class: 'item result' });
  if (d.state === 'loading') { card.append(h('div', { class: 'result-kind', text: 'Working on it' })); return card; }
  if (kind === 'email' || d.to || d.subject) {
    card.append(
      h('div', { class: 'result-kind', text: 'Draft email' }),
      h('div', { class: 'result-row' }, h('span', { class: 'k', text: 'To' }), h('span', { text: str(d.to) })),
      h('div', { class: 'result-row' }, h('span', { class: 'k', text: 'Subject' }), h('span', { text: str(d.subject) })),
      h('div', { class: 'result-body', text: str(d.body) }),
    );
    return card;
  }
  card.append(h('div', { class: 'result-kind', text: kind ? kind.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : 'Result' }));
  const strings = Object.entries(d).filter(([k, v]) => typeof v === 'string' && !['kind', 'state', 'pointer'].includes(k)).slice(0, 3);
  for (const [k, v] of strings) card.append(h('div', { class: 'result-row' }, h('span', { class: 'k', text: k.replace(/_/g, ' ') }), h('span', { text: String(v) })));
  return card;
}

async function answer(it: Item, q: { text: string; options: string[]; answered: number | null }, index: number, o: BoardOpts): Promise<void> {
  // The person taps an option: the board changes as the person's own edit, then Jody hears about it.
  o.host.userApply([{ op: 'patch', id: it.id, set: {}, data: { question: { ...q, answered: index } } }]);
  await o.mind.ingest({ kind: 'board', id: `sig-answer-${it.id}`, at: o.host.clock.now(), signal: { kind: 'answered', at: o.host.clock.now(), item: it.id, jodys: true, detail: { index } } });
  o.onChange();
}
