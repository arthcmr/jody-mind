/** Time helpers. All wall-clock reading goes through a timezone, never the host's locale. Pure. */

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

export interface Local { y: number; m: number; d: number; hh: number; mm: number; weekday: string; date: string; minutes: number }

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', weekday: 'long',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export function local(at: number, tz: string): Local {
  const p: Record<string, string> = {};
  for (const part of fmt(tz).formatToParts(new Date(at))) p[part.type] = part.value;
  const y = Number(p.year), m = Number(p.month), d = Number(p.day), hh = Number(p.hour), mm = Number(p.minute);
  return { y, m, d, hh, mm, weekday: p.weekday ?? '', date: `${p.year}-${p.month}-${p.day}`, minutes: hh * 60 + mm };
}

export const hm = (s: string): number => { const [h, m] = s.split(':'); return Number(h) * 60 + Number(m ?? 0); };

/** The ms timestamp of the next time the wall clock in `tz` reads `time` ("07:30"), strictly after `at`. */
export function nextLocalTime(at: number, tz: string, time: string, skip?: (l: Local) => boolean): number {
  const target = hm(time);
  let l = local(at, tz);
  let t = at + (target - l.minutes) * MIN;
  for (let i = 0; i < 10; i++) {
    if (t > at) {
      // Correct for a daylight-saving shift between `at` and `t`.
      const drift = target - local(t, tz).minutes;
      if (drift !== 0 && Math.abs(drift) <= 120) t += drift * MIN;
      l = local(t, tz);
      if (!skip || !skip(l)) return t;
    }
    t += DAY;
  }
  return t;
}

export function clock12(at: number, tz: string): string {
  const l = local(at, tz);
  const h = l.hh % 12 === 0 ? 12 : l.hh % 12;
  return `${h}:${String(l.mm).padStart(2, '0')}${l.hh < 12 ? ' am' : ' pm'}`;
}

export function dayLabel(at: number, now: number, tz: string): string {
  const a = local(at, tz), n = local(now, tz);
  if (a.date === n.date) return 'today';
  if (local(now + DAY, tz).date === a.date) return 'tomorrow';
  if (local(now - DAY, tz).date === a.date) return 'yesterday';
  return a.weekday.slice(0, 3);
}

export const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }): boolean =>
  a.start < b.end && b.start < a.end;
