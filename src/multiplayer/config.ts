// Multiplayer server location. Build-time VITE_MULTIPLAYER_WS_URL (e.g. wss://neon-breaker-multiplayer.<acct>.workers.dev).
// Unset => the Online hub shows "Online is unavailable right now"; offline modes are unaffected.

export type ServerUrls = { ws: string; http: string };

/** Pure so it can be tested: turns a configured/overridden URL into ws + http bases, or null if unusable. */
export function resolveServer(raw: string | undefined | null, opts: { allowInsecure: boolean }): ServerUrls | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  const secure = u.protocol === 'wss:' || u.protocol === 'https:';
  const plain = u.protocol === 'ws:' || u.protocol === 'http:';
  if (!secure && !(plain && opts.allowInsecure)) return null;
  const wsProto = secure ? 'wss:' : 'ws:';
  const httpProto = secure ? 'https:' : 'http:';
  const base = `${u.host}${u.pathname.replace(/\/+$/, '')}`;
  return { ws: `${wsProto}//${base}`, http: `${httpProto}//${base}` };
}

export function getServer(): ServerUrls | null {
  const env = (import.meta as unknown as { env?: Record<string, string | boolean | undefined> }).env ?? {};
  const dev = env.DEV === true;
  let raw = typeof env.VITE_MULTIPLAYER_WS_URL === 'string' ? env.VITE_MULTIPLAYER_WS_URL : '';
  if (dev && typeof location !== 'undefined') {
    // Dev-only override: http://localhost:5173/?ws=ws://localhost:8787
    const o = new URLSearchParams(location.search).get('ws');
    if (o) raw = o;
  }
  // Plain ws:// is only accepted in dev builds (local `wrangler dev`); production requires wss://.
  return resolveServer(raw, { allowInsecure: dev });
}
