const DEFAULT_ORIGINS = ['https://tradflow.online'];

export function corsOrigins() {
  const raw = process.env.TRADEFLOW_CORS_ORIGINS || DEFAULT_ORIGINS.join(',');
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function pickCorsOrigin(req) {
  const origin = req.headers.origin;
  const allowed = corsOrigins();
  if (!origin) return allowed[0] ?? null;
  if (allowed.includes(origin)) return origin;
  return null;
}

/** Same-origin frames (Captain) stay allowed. No secrets. */
export function securityHeaders() {
  return {
    'Strict-Transport-Security': 'max-age=15552000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "frame-ancestors 'self'",
  };
}

export function jsonHeaders(req, extra = {}) {
  const origin = pickCorsOrigin(req);
  const h = {
    'Content-Type': 'application/json; charset=utf-8',
    ...securityHeaders(),
    ...extra,
  };
  if (origin) {
    h['Access-Control-Allow-Origin'] = origin;
    h.Vary = 'Origin';
  }
  return h;
}

const fireBuckets = new Map();

/** 1 fire per bot per 2s per member */
export function rateLimitFire(memberEmail, botId) {
  const key = `${memberEmail}:${botId}`;
  const now = Date.now();
  const prev = fireBuckets.get(key) ?? 0;
  if (now - prev < 2000) return false;
  fireBuckets.set(key, now);
  return true;
}

export function clientError(code, message) {
  return { ok: false, error: message, code };
}