// Moderator-key check. Both sides are hashed with SHA-256 first so the comparison is constant-time AND independent
// of the key length. Failed attempts are rate-limited per client (in memory only; the key is never logged or echoed).

import { timingSafeEqual } from '../util';

async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function keyMatches(provided: string, secret: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256Hex(provided), sha256Hex(secret)]);
  return timingSafeEqual(a, b);
}

/** Extracts the token from `Authorization: Bearer <key>`; null when missing/malformed. */
export function bearerToken(header: string | null): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m ? m[1] : null;
}

export class FailLimiter {
  private fails = new Map<string, { n: number; first: number }>();

  constructor(private readonly max = 8, private readonly windowMs = 10 * 60_000, private readonly maxKeys = 2000) {}

  /** Seconds until the client may retry, or 0 when not blocked. */
  retryAfterSec(id: string, now: number): number {
    const e = this.fails.get(id);
    if (!e) return 0;
    if (now - e.first >= this.windowMs) { this.fails.delete(id); return 0; }
    return e.n >= this.max ? Math.ceil((e.first + this.windowMs - now) / 1000) : 0;
  }

  fail(id: string, now: number): void {
    const e = this.fails.get(id);
    if (!e || now - e.first >= this.windowMs) {
      if (this.fails.size >= this.maxKeys) this.evict(now);
      this.fails.set(id, { n: 1, first: now });
    } else e.n++;
  }

  reset(id: string): void {
    this.fails.delete(id);
  }

  private evict(now: number): void {
    for (const [k, v] of this.fails) if (now - v.first >= this.windowMs) this.fails.delete(k);
    if (this.fails.size >= this.maxKeys) this.fails.clear();
  }
}

/** Per-client limiter key: SHA-256 of the IP (kept in isolate memory only). */
export const limiterKey = (ip: string): Promise<string> => sha256Hex(`rl:${ip}`);
