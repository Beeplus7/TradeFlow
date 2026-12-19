import crypto from 'node:crypto';

const TTL_MS = 24 * 60 * 60 * 1000;

function secret() {
  return (process.env.TRADEFLOW_CAPTAIN_PASSWORD || '').trim();
}

export function captainAuthConfigured() {
  return secret().length > 0;
}

export function verifyCaptainPassword(password) {
  const expected = secret();
  if (!expected || typeof password !== 'string') return false;
  const a = Buffer.from(password);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function issueCaptainToken() {
  const exp = Date.now() + TTL_MS;
  const payload = Buffer.from(JSON.stringify({ exp, role: 'captain' }), 'utf8').toString(
    'base64url',
  );
  const sig = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyCaptainToken(token) {
  if (!captainAuthConfigured() || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', secret())
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;
  try {
    const body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return body.role === 'captain' && typeof body.exp === 'number' && Date.now() < body.exp;
  } catch {
    return false;
  }
}