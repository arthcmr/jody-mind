/** A tiny element builder. No framework: views are plain functions that return elements. */
type Child = Node | string | number | null | undefined | false | Child[];
type Props = {
  class?: string;
  text?: string;
  title?: string;
  style?: string;
  type?: string;
  value?: string;
  placeholder?: string;
  disabled?: boolean;
  checked?: boolean;
  href?: string;
  rows?: number;
  autocomplete?: string;
  spellcheck?: boolean;
  id?: string;
  for?: string;
  role?: string;
  tabindex?: number;
  data?: Record<string, string | number | boolean | undefined>;
  aria?: Record<string, string | boolean | number | undefined>;
  on?: { [K in keyof HTMLElementEventMap]?: (e: HTMLElementEventMap[K]) => void };
};

const append = (el: Node, c: Child): void => {
  if (c === null || c === undefined || c === false) return;
  if (Array.isArray(c)) { c.forEach((x) => append(el, x)); return; }
  el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
};

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  const { on, data, aria, text, ...rest } = props;
  for (const [k, v] of Object.entries(rest)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'style') el.setAttribute('style', String(v));
    else if (k === 'for') el.setAttribute('for', String(v));
    else if (k === 'value' || k === 'checked' || k === 'disabled') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  if (data) for (const [k, v] of Object.entries(data)) if (v !== undefined) el.dataset[k] = String(v);
  if (aria) for (const [k, v] of Object.entries(aria)) if (v !== undefined) el.setAttribute(`aria-${k}`, String(v));
  if (on) for (const [k, fn] of Object.entries(on)) el.addEventListener(k, fn as EventListener);
  if (text !== undefined) el.textContent = text;
  append(el, children);
  return el;
}

export const svgIcon = (paths: string, size = 16): SVGSVGElement => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', String(size));
  s.setAttribute('height', String(size));
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.6');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = paths;
  return s;
};

export const ICON = {
  tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cross: '<path d="M6 6l12 12M18 6L6 18"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14" rx="2"/><path d="M4 10h16M9 3.5v4M15 3.5v4"/>',
  chat: '<path d="M5 6.5h14v9H10l-4 3.5v-3.5H5z"/>',
  board: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 10v10"/>',
  you: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-4 3.5-6 7-6s6.2 2 7 6"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  detector: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  gap: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.01"/>',
} as const;
export type IconName = keyof typeof ICON;
export const icon = (n: IconName, size = 16) => svgIcon(ICON[n], size);
