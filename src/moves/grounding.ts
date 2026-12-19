/**
 * Grounding (M6). Every number, date, time and proper noun Jody shows must be found in the
 * evidence it was given. A string check: it costs nothing and catches the failure that matters
 * most to an executive, a confident wrong figure. COMMON_SENSE_SPEC section 7.
 */
import { norm } from '../util/text.js';

export interface Grounding { ok: boolean; missing: string[]; checked: string[] }

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec'];
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'mon', 'tue', 'tues', 'wed', 'thu', 'thur', 'thurs', 'fri', 'sat', 'sun'];
const DAY_FULL: Record<string, string> = { mon: 'monday', tue: 'tuesday', tues: 'tuesday', wed: 'wednesday', thu: 'thursday', thur: 'thursday', thurs: 'thursday', fri: 'friday', sat: 'saturday', sun: 'sunday' };

/** Capitalized words that are ordinary English, so not names. Kept short on purpose: when unsure, check. */
const COMMON = new Set(`a an the this that these those there here it its he she they we you i your my our their his her
yes no not ok okay done moved ready sent signed added filed booked held kept closed opened declined accepted drafted
reply replied draft drafts doc docs deck prep board brief note notes call meeting invite hold mail email thread sheet
link slot slots plan agenda today tomorrow yesterday tonight morning afternoon evening noon week month quarter year
first second third last next new old same other both all none one two three four five six seven eight nine ten
is are was were be been has have had do does did will would can could should may might must
and or but so because if when while after before since until unless then also still just only already again
on in at to for of from with by about into over under between without within per as than
nothing something anything everything nobody someone anyone everyone
mostly maybe probably likely assumed assuming waiting wants needs asked asks wrote says said told paused confirmed
free busy open due late early soon now later sooner
send see show change fix move mark forward wrong right keep stop start look looks check cheapest best
their theirs yours mine ours who what which where why how
no-reply fyi re fwd cc vs eg ie
jody slack gmail drive calendar zoom meet docs`.split(/\s+/));

const num = (raw: string): number | null => {
  const m = /^([$€£]?)(-?\d[\d,]*(?:\.\d+)?)(k|m|b|bn|%)?$/i.exec(raw);
  if (!m) return null;
  let n = Number(m[2]!.replace(/,/g, ''));
  const suf = (m[3] ?? '').toLowerCase();
  if (suf === 'k') n *= 1e3; else if (suf === 'm') n *= 1e6; else if (suf === 'b' || suf === 'bn') n *= 1e9;
  return n;
};

const TIME = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|\b(\d{1,2}):(\d{2})\b/gi;
const NUMBER = /[$€£]?-?\d[\d,]*(?:\.\d+)?(?:k|m|bn|b|%)?(?:st|nd|rd|th)?/gi;

interface Tokens { numbers: { raw: string; value: number; money: boolean; cur: string; pct: boolean }[]; times: { raw: string; h: number; m: number; ampm: string }[]; days: string[]; months: string[]; names: string[] }

/** Letters and digits only, accents folded, so "José", "Jean-Luc" and "Rachel:" all compare cleanly. */
const flat = (s: string): string => norm(s).replace(/['’]s(?=\s|$)/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Words that follow the subject of a sentence. "Zephyr wants terms" starts with a name. "Release hold" does not. */
const AFTER_A_SUBJECT = new Set(`is was has had will would can could should may might must and or
needs wants asks asked said says wrote sent replied owns owes thinks expects agreed confirmed declined accepted approved
signed called emailed mentioned joined left plans prefers requested proposed suggests suggested moved cancelled canceled
booked shared told gave got made paid raised flagged escalated promised offered wants wanted needed expected
invited joined leads runs reports works hopes knows believes decided chose picked`.split(/\s+/));

/**
 * The checkable things in a text. `known` are names Jody knows: the first word of a sentence is
 * capitalized whatever it is, so there a word counts as a name only when it is known, carries a
 * possessive, leads a longer name ("Summit Peak"), or is followed by a verb.
 */
export function extract(text: string, known: ReadonlySet<string> = new Set()): Tokens {
  const t: Tokens = { numbers: [], times: [], days: [], months: [], names: [] };
  let rest = text;
  for (const m of text.matchAll(TIME)) {
    const h = Number(m[1] ?? m[4]), mm = Number(m[2] ?? m[5] ?? 0), ap = (m[3] ?? '').toLowerCase();
    t.times.push({ raw: m[0], h, m: mm, ampm: ap });
    rest = rest.replace(m[0], ' ');
  }
  for (const m of rest.matchAll(NUMBER)) {
    const raw = m[0].replace(/(st|nd|rd|th)$/i, '');
    const v = num(raw);
    if (v != null) t.numbers.push({ raw: m[0], value: v, money: /^[$€£]/.test(raw), cur: /^[$€£]/.test(raw) ? raw[0]! : '', pct: raw.endsWith('%') });
  }
  for (const sentence of rest.split(/(?<=[.!?:;])\s+|\n+|\s[-•]\s/)) {
    const tokens = sentence.split(/[^\p{L}\p{N}'’-]+/u).filter(Boolean);
    tokens.forEach((tok, i) => {
      const bare = tok.replace(/['’]s$/, '');
      const low = norm(bare);
      if (DAYS.includes(low)) { t.days.push(DAY_FULL[low] ?? low); return; }
      if (MONTHS.includes(low) && /^\p{Lu}/u.test(tok)) { t.months.push(low.slice(0, 3)); return; }
      if (COMMON.has(low) || /^\p{N}/u.test(tok)) return;
      const caps = /^\p{Lu}{2,}\p{N}*$/u.test(bare);
      if (!caps && !(/^\p{Lu}/u.test(tok) && /\p{Ll}/u.test(tok))) return;
      if (i === 0 && !caps) {
        const next = tokens[1];
        const leadsName = !!next && /^\p{Lu}\p{Ll}/u.test(next) && !COMMON.has(norm(next));
        const subject = !!next && AFTER_A_SUBJECT.has(norm(next));
        if (!known.has(flat(bare)) && bare === tok && !leadsName && !subject) return;
      }
      t.names.push(bare);
    });
  }
  return t;
}

export interface GroundingContext {
  /** Everything the writer was shown: source labels and quotes, thread text, event titles, tool results. */
  evidence: string[];
  /** Strings code computed and handed over ("tomorrow 3:00", today's weekday). Always allowed. */
  computed?: string[];
  /** Names that are always fine: the principal, product names. */
  allow?: string[];
  /**
   * Names Jody knows (the org map). The first word of a sentence is capitalized whether or not it
   * is a name, so there it is only checked when it is one of these, or is followed by another
   * capitalized word. Anywhere else in a sentence every capitalized word is checked.
   */
  names?: string[];
}

export function checkGrounding(text: string, ctx: GroundingContext): Grounding {
  const known = new Set((ctx.names ?? []).flatMap((a) => flat(a).split(' ')));
  const out = extract(text, known);
  const pack = [...ctx.evidence, ...(ctx.computed ?? [])].join('\n');
  const ev = extract(pack);
  const packLow = ` ${flat(pack)} `;
  const allow = new Set((ctx.allow ?? []).flatMap((a) => flat(a).split(' ')));
  const missing: string[] = [];
  const checked: string[] = [];

  for (const n of out.numbers) {
    checked.push(n.raw);
    // Same value, and money stays money in the same currency: "$420k" matches "$420,000", never "420 seats" or "£420k".
    const hit = ev.numbers.some((e) => Math.abs(e.value - n.value) < 1e-9 && (!n.money || (e.money && e.cur === n.cur)) && (!n.pct || e.pct))
      // A bare day or hour number can come from a time or an ordinal in the evidence ("the 14th", "2:00").
      || (!n.money && !n.pct && ev.times.some((e) => e.h === n.value));
    if (!hit) missing.push(n.raw);
  }
  for (const tm of out.times) {
    checked.push(tm.raw);
    const h24 = (x: { h: number; ampm: string }) => (x.ampm === 'pm' && x.h < 12 ? x.h + 12 : x.ampm === 'am' && x.h === 12 ? 0 : x.h);
    const hit = ev.times.some((e) => e.m === tm.m && (h24(e) === h24(tm) || (!e.ampm || !tm.ampm) && e.h % 12 === tm.h % 12));
    if (!hit) missing.push(tm.raw);
  }
  for (const d of out.days) { checked.push(d); if (!ev.days.includes(d)) missing.push(d); }
  for (const m of out.months) { checked.push(m); if (!ev.months.includes(m)) missing.push(m); }
  for (const name of out.names) {
    const low = flat(name);
    if (!low) continue;
    checked.push(name);
    if (allow.has(low)) continue;
    if (!packLow.includes(` ${low} `)) missing.push(name);
  }
  return { ok: missing.length === 0, missing: [...new Set(missing)], checked };
}
