/**
 * Minimal TradFlow API surface until full backend lands.
 * Health + readiness JSON for ops / scorecard probes.
 */
import http from 'node:http';
import {
  captainAuthConfigured,
  issueCaptainToken,
  verifyCaptainPassword,
  verifyCaptainToken,
} from './captainAuth.mjs';
import {
  getMemberProfile,
  loginMember,
  publicProfile,
  registerMember,
  saveMemberOnboarding,
  upsertMemberFromEnv,
  verifyMemberToken,
} from './memberStore.mjs';

upsertMemberFromEnv();

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4100);

const readiness = {
  service: 'tradeflow-api',
  version: '1.0.0',
  mode: 'stub',
  redis: process.env.REDIS_URL || null,
  prefix: process.env.REDIS_PREFIX || 'tradeflow:',
  captain: captainAuthConfigured(),
  member_auth: true,
  surfaces: {
    marketing: true,
    os: true,
    stripe_checkout: true,
    live_exchange: false,
    eyes_boat_live: false,
  },
};

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function bearerToken(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  return h.slice(7).trim();
}

const server = http.createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];
  const json = (code, body) => {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify(body));
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    return res.end();
  }

  if (url === '/health' || url === '/api/health' || url === '/healthz') {
    return json(200, { ok: true, service: 'tradeflow-api' });
  }

  if (url === '/readiness' || url === '/api/readiness') {
    return json(200, { ok: true, ...readiness, scanned_at: new Date().toISOString() });
  }

  if (
    (url === '/captain/login' || url === '/api/captain/login') &&
    req.method === 'POST'
  ) {
    if (!captainAuthConfigured()) {
      return json(503, { ok: false, error: 'captain_auth_not_configured' });
    }
    try {
      const body = await readJsonBody(req);
      if (!verifyCaptainPassword(body.password ?? '')) {
        return json(401, { ok: false, error: 'invalid_password' });
      }
      return json(200, { ok: true, token: issueCaptainToken() });
    } catch {
      return json(400, { ok: false, error: 'invalid_json' });
    }
  }

  if (
    (url === '/captain/session' || url === '/api/captain/session') &&
    req.method === 'GET'
  ) {
    const token = bearerToken(req);
    if (!token || !verifyCaptainToken(token)) {
      return json(401, { ok: false, error: 'invalid_session' });
    }
    return json(200, { ok: true, role: 'captain' });
  }

  if (
    (url === '/member/login' || url === '/api/member/login') &&
    req.method === 'POST'
  ) {
    try {
      const body = await readJsonBody(req);
      const result = loginMember(body.email ?? '', body.password ?? '');
      if (!result.ok) {
        return json(401, { ok: false, error: result.error });
      }
      const email = body.email.trim().toLowerCase();
      return json(200, { ok: true, token: result.token, email });
    } catch {
      return json(400, { ok: false, error: 'invalid_json' });
    }
  }

  if (
    (url === '/member/register' || url === '/api/member/register') &&
    req.method === 'POST'
  ) {
    try {
      const body = await readJsonBody(req);
      const result = registerMember(body.email ?? '', body.password ?? '');
      if (!result.ok) {
        return json(400, { ok: false, error: result.error });
      }
      const email = body.email.trim().toLowerCase();
      return json(200, { ok: true, token: result.token, email });
    } catch {
      return json(400, { ok: false, error: 'invalid_json' });
    }
  }

  if (
    (url === '/member/session' || url === '/api/member/session') &&
    req.method === 'GET'
  ) {
    const token = bearerToken(req);
    const email = token ? verifyMemberToken(token) : null;
    if (!email) {
      return json(401, { ok: false, error: 'invalid_session' });
    }
    return json(200, { ok: true, role: 'member', email });
  }

  const authToken = bearerToken(req);
  const memberEmail = authToken ? verifyMemberToken(authToken) : null;

  if (
    (url === '/member/profile' || url === '/api/member/profile') &&
    req.method === 'GET'
  ) {
    if (!memberEmail) {
      return json(401, { ok: false, error: 'invalid_session' });
    }
    const user = getMemberProfile(memberEmail);
    if (!user) {
      return json(404, { ok: false, error: 'not_found' });
    }
    return json(200, { ok: true, profile: publicProfile(user) });
  }

  if (
    (url === '/member/onboarding' || url === '/api/member/onboarding') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(401, { ok: false, error: 'invalid_session' });
    }
    try {
      const body = await readJsonBody(req);
      const result = saveMemberOnboarding(memberEmail, body);
      if (!result.ok) {
        return json(400, { ok: false, error: result.error });
      }
      return json(200, { ok: true, profile: result.profile });
    } catch {
      return json(400, { ok: false, error: 'invalid_json' });
    }
  }

  return json(404, { ok: false, error: 'not_found', hint: 'Use /api/health or /api/readiness' });
});

server.listen(PORT, HOST, () => {
  console.log(`tradeflow-api listening on http://${HOST}:${PORT}`);
});