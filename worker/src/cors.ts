// Browser origin allow-list. Covers GitHub Pages, the neonbreaker.xyz custom domain, the iOS WKWebView custom scheme (nbapp://game, see
// ios/NeonBreaker/BundleSchemeHandler.swift), Capacitor-style origins, and localhost for development.

export const STATIC_ALLOWED_ORIGINS = [
  'https://kungfudoom.github.io',
  'https://neonbreaker.xyz',
  'https://www.neonbreaker.xyz',
  'nbapp://game',
  'capacitor://localhost',
  'ionic://localhost',
  'https://localhost',
];

const LOCAL_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

export function parseExtraOrigins(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '*');
}

/**
 * `origin` is the Origin request header (null when absent). A missing Origin means a non-browser client
 * (nothing to protect against); the literal string "null" is what WKWebView / sandboxed contexts may send
 * for custom-scheme pages, so it is accepted too. Only public data and anonymous sockets are exposed.
 */
export function isOriginAllowed(origin: string | null, extra: string[] = []): boolean {
  if (origin === null || origin === 'null') return true;
  return STATIC_ALLOWED_ORIGINS.includes(origin) || LOCAL_RE.test(origin) || extra.includes(origin);
}

export function corsHeaders(origin: string | null, extra: string[] = []): Record<string, string> {
  const headers: Record<string, string> = { Vary: 'Origin' };
  if (origin !== null && isOriginAllowed(origin, extra)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}

/** Admin routes only: additionally allow POST and the Authorization header (same origin allow-list). */
export function adminCorsHeaders(origin: string | null, extra: string[] = []): Record<string, string> {
  const headers = corsHeaders(origin, extra);
  if (headers['Access-Control-Allow-Origin']) {
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
  }
  return headers;
}
