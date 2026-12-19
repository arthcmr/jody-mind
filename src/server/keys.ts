/**
 * Server side, part 1: starter keys. Framework-agnostic: a function a route handler calls.
 *
 * A new person should not have to make an OpenRouter account before Jody does anything. The
 * server holds one management key and mints each person a capped key of their own. The person's
 * client then talks to OpenRouter directly with that key. The server never sees a prompt, a
 * reply, a calendar or a message: it sees a user id and returns a key.
 */
import { OPENROUTER_URL } from '../openrouter/client.js';

export interface MintOptions {
  /** The management (provisioning) key. Server environment only. Never sent to a client. */
  managementKey: string;
  /** An opaque id, used as the key's name. Not an email or a person's name. */
  userId: string;
  /** Spend cap in US dollars. */
  limit_usd?: number;
  limit_reset?: 'daily' | 'weekly' | 'monthly';
  /** When the key stops working. */
  expires_at?: Date;
  fetch?: typeof fetch;
  baseUrl?: string;
}

export interface MintedKey {
  /** Shown once. Hand it to the client and do not store it. */
  key: string;
  /** For revoking later. Safe to store. */
  hash: string;
  limit_usd: number;
  expires_at: string | null;
}

export class KeyError extends Error {
  constructor(public readonly status: number) { super(`OpenRouter key request failed (${status})`); this.name = 'KeyError'; }
}

const OPAQUE = /^[A-Za-z0-9_-]{6,64}$/;

export async function mintStarterKey(o: MintOptions): Promise<MintedKey> {
  // An email or a name in the key label would leak who the person is to a third party.
  if (!OPAQUE.test(o.userId)) throw new TypeError('userId must be an opaque id of 6 to 64 letters, digits, "_" or "-"');
  const limit = o.limit_usd ?? 5;
  const expires = o.expires_at ? o.expires_at.toISOString().replace(/\.\d{3}Z$/, 'Z') : null;
  const res = await (o.fetch ?? fetch)(`${o.baseUrl ?? OPENROUTER_URL}/keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${o.managementKey}` },
    body: JSON.stringify({ name: `jody-${o.userId}`, limit, ...(o.limit_reset ? { limit_reset: o.limit_reset } : {}), ...(expires ? { expires_at: expires } : {}) }),
  });
  if (!res.ok) throw new KeyError(res.status);
  const body = (await res.json()) as { key?: string; data?: { hash?: string } };
  if (!body.key) throw new KeyError(502);
  return { key: body.key, hash: body.data?.hash ?? '', limit_usd: limit, expires_at: expires };
}

export async function revokeKey(o: { managementKey: string; hash: string; fetch?: typeof fetch; baseUrl?: string }): Promise<void> {
  const res = await (o.fetch ?? fetch)(`${o.baseUrl ?? OPENROUTER_URL}/keys/${encodeURIComponent(o.hash)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${o.managementKey}` } });
  if (!res.ok && res.status !== 404) throw new KeyError(res.status);
}
