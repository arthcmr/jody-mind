/** Small text helpers shared by the caps, grounding and detectors. Pure. */

export const words = (s: string): string[] => s.trim().split(/\s+/).filter(Boolean);
export const wordCount = (s: string | undefined): number => (s ? words(s).length : 0);

export function truncateWords(s: string, max: number): string {
  const w = words(s);
  return w.length <= max ? s.trim() : w.slice(0, max).join(' ').replace(/[,;:]$/, '') + '.';
}

export const sentences = (s: string): string[] =>
  s.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);

/** A coarse shape of an output, to notice three alike in a row. */
export function skeleton(kind: string, text: string | undefined): string {
  if (!text) return `${kind}:0`;
  const n = sentences(text).length;
  const first = (words(text)[0] ?? '').toLowerCase().replace(/[^a-z]/g, '');
  const open = /^(yes|no|done|moved|ready)$/.test(first) ? first : /^[A-Z][a-z]+$/.test(words(text)[0] ?? '') ? 'name' : 'other';
  return `${kind}:${n}:${open}`;
}

let counter = 0;
/** Ids are sequential per process so runs are reproducible. Hosts may pass their own. */
export const newId = (prefix: string): string => `${prefix}_${(++counter).toString(36)}`;
export const resetIds = (): void => { counter = 0; };

export const norm = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

export function overlap(a: string, b: string): number {
  const stop = new Set(['the', 'a', 'an', 'to', 'of', 'and', 'for', 'on', 'in', 'is', 're', 'fwd', 'fw', 'with', 'at', 'by']);
  const tok = (s: string) => new Set(norm(s).split(/[^a-z0-9$]+/).filter((t) => (t.length > 1 || /\d/.test(t)) && !stop.has(t)));
  const A = tok(a), B = tok(b);
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const t of A) if (B.has(t)) hit++;
  return hit / Math.min(A.size, B.size);
}
