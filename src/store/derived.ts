/**
 * A reference DerivedStore, in memory. Hosts supply their own over IndexedDB with the same
 * contract: every record expires, and `forget(source)` empties what a source produced.
 * The 30-day ceiling is enforced here, not left to callers.
 */
import type { DerivedStore } from '../ports.js';
import { DAY } from '../util/time.js';

export const MAX_TTL_MS = 30 * DAY;

interface Row { value: unknown; expires_at: number; source?: string; confirmed: boolean }

export function createDerivedStore(clock: { now(): number }): DerivedStore & { size(): number; dump(): Record<string, Record<string, Row>> } {
  const kinds = new Map<string, Map<string, Row>>();
  const of = (kind: string) => { let m = kinds.get(kind); if (!m) kinds.set(kind, (m = new Map())); return m; };
  const alive = (r: Row | undefined, now: number): r is Row => !!r && (r.confirmed || r.expires_at > now);
  return {
    get<T>(kind: string, id: string) { const r = of(kind).get(id); return alive(r, clock.now()) ? (r.value as T) : undefined; },
    list<T>(kind: string) { const now = clock.now(); return [...of(kind).values()].filter((r) => alive(r, now)).map((r) => r.value as T); },
    put(kind, id, value, opts) {
      // Confirmed facts are the principal's own notes and persist. Everything else is capped at 30 days.
      const ttl = Math.min(opts.ttl_ms, MAX_TTL_MS);
      of(kind).set(id, { value, expires_at: clock.now() + ttl, source: opts.source, confirmed: !!opts.confirmed });
    },
    delete(kind, id) { of(kind).delete(id); },
    sweep(now) {
      let n = 0;
      for (const m of kinds.values()) for (const [id, r] of m) if (!alive(r, now)) { m.delete(id); n++; }
      return n;
    },
    forget(source) {
      let n = 0;
      for (const m of kinds.values()) for (const [id, r] of m) if (r.source === source && !r.confirmed) { m.delete(id); n++; }
      return n;
    },
    size() { let n = 0; for (const m of kinds.values()) n += m.size; return n; },
    dump() { const o: Record<string, Record<string, Row>> = {}; for (const [k, m] of kinds) o[k] = Object.fromEntries(m); return o; },
  };
}
