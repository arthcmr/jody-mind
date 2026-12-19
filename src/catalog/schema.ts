/**
 * A small checker for the subset of JSON Schema that widget cards use: `type`, `properties`,
 * `required`, `enum`, `items`, `maxItems`, `maxLength`. Pure, no library (rule 10).
 * Keys a schema does not list are dropped, not refused, so one stray key never blocks a refresh.
 */

export interface Fit {
  ok: boolean;
  /** The value with unknown keys removed. Only meaningful when `ok`. */
  value: unknown;
  /** Paths of the keys that were dropped: "lines", "rows/0/extra". */
  dropped: string[];
  /** What does not fit, as "path: reason". */
  errors: string[];
}

type Schema = Record<string, unknown>;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

const typeOf = (v: unknown): string =>
  v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v;

function typeOk(v: unknown, type: unknown): boolean {
  const want = Array.isArray(type) ? type : [type];
  const got = typeOf(v);
  return want.some((t) => t === got || (t === 'number' && got === 'integer'));
}

export function fit(value: unknown, schema: unknown, path = ''): Fit {
  const out: Fit = { ok: true, value, dropped: [], errors: [] };
  if (!isObj(schema)) return out;
  const s: Schema = schema;
  const at = path || '(root)';
  const fail = (reason: string) => { out.ok = false; out.errors.push(`${at}: ${reason}`); };
  const join = (k: string | number) => (path ? `${path}/${k}` : String(k));
  const take = (child: Fit) => { out.dropped.push(...child.dropped); out.errors.push(...child.errors); if (!child.ok) out.ok = false; return child.value; };

  if (s.type !== undefined && !typeOk(value, s.type)) { fail(`must be ${Array.isArray(s.type) ? s.type.join(' or ') : String(s.type)}`); return out; }
  if (Array.isArray(s.enum) && !s.enum.some((e) => e === value)) fail('is not one of the allowed values');
  if (typeof value === 'string' && typeof s.maxLength === 'number' && value.length > s.maxLength) fail(`is longer than ${s.maxLength} characters`);

  if (Array.isArray(value)) {
    if (typeof s.maxItems === 'number' && value.length > s.maxItems) fail(`has more than ${s.maxItems} items`);
    if (s.items !== undefined) out.value = value.map((v, i) => take(fit(v, s.items, join(i))));
  } else if (isObj(value)) {
    const props = isObj(s.properties) ? s.properties : undefined;
    for (const k of Array.isArray(s.required) ? s.required : []) if (typeof k === 'string' && !(k in value)) fail(`needs "${k}"`);
    if (props) {
      const next: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        if (!(k in props)) { out.dropped.push(join(k)); continue; }
        next[k] = take(fit(v, props[k], join(k)));
      }
      out.value = next;
    }
  }
  return out;
}
