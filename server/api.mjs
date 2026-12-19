/**
 * TradFlow API — health, member desk, bots + station (paper default).
 */
import http from 'node:http';
import {
  captainAuthConfigured,
  issueCaptainToken,
  verifyCaptainPassword,
  verifyCaptainToken,
} from './captainAuth.mjs';
import {
  fetchBotsDesk,
  rpcFireBot,
  rpcGoLive,
  rpcKillBot,
  rpcKillSwitch,
} from './botSupabase.mjs';
import {
  fireBot,
  getBotsStatus,
  getStationStatus,
  goLive,
  killBot,
  killSwitch,
} from './botStore.mjs';
import {
  clientError,
  jsonHeaders,
  pickCorsOrigin,
  rateLimitFire,
} from './httpSecurity.mjs';
import {
  bootstrapMembers,
  getMemberProfile,
  linkMemberSupabase,
  loginMember,
  publicProfile,
  registerMember,
  saveMemberOnboarding,
  verifyMemberToken,
  getMemberSupabaseUserId,
} from './memberStore.mjs';
import { completeJourneyDay, loadUpRmDesk, updateDisplayName } from './uprmDesk.mjs';
import { getServiceSupabase, supabaseConfigured } from './supabaseAdmin.mjs';

await bootstrapMembers();

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4100);

const readiness = {
  service: 'tradeflow-api',
  version: '1.1.0',
  mode: 'member_desk+bots_json+supabase',
  redis: process.env.REDIS_URL ? 'configured' : null,
  prefix: process.env.REDIS_PREFIX || 'tradeflow:',
  captain: captainAuthConfigured(),
  member_auth: true,
  bots_persistence: supabaseConfigured() ? 'supabase_primary' : 'json_vps',
  supabase_linked: supabaseConfigured(),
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

function json(req, res, code, body) {
  res.writeHead(code, jsonHeaders(req));
  res.end(JSON.stringify(body));
}

function logInfo(msg, meta = {}) {
  console.log(
    JSON.stringify({
      level: 'info',
      msg,
      ...meta,
      at: new Date().toISOString(),
    }),
  );
}

function logError(msg, meta = {}) {
  console.error(
    JSON.stringify({
      level: 'error',
      msg,
      ...meta,
      at: new Date().toISOString(),
    }),
  );
}

const server = http.createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];

  if (req.method === 'OPTIONS') {
    const origin = pickCorsOrigin(req);
    if (!origin) {
      res.writeHead(403);
      return res.end();
    }
    res.writeHead(204, {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      Vary: 'Origin',
    });
    return res.end();
  }

  if (url === '/health' || url === '/api/health' || url === '/healthz') {
    let db = 'not_configured';
    if (supabaseConfigured()) {
      const sb = getServiceSupabase();
      const { error } = await sb.from('profiles').select('id').limit(1);
      db = error ? 'error' : 'ok';
    }
    return json(req, res, 200, {
      ok: true,
      service: 'tradeflow-api',
      supabase: db,
      bots_persistence: readiness.bots_persistence,
    });
  }

  if (url === '/readiness' || url === '/api/readiness') {
    return json(req, res, 200, {
      ok: true,
      ...readiness,
      scanned_at: new Date().toISOString(),
    });
  }

  if (
    (url === '/captain/login' || url === '/api/captain/login') &&
    req.method === 'POST'
  ) {
    if (!captainAuthConfigured()) {
      return json(req, res, 503, { ok: false, error: 'captain_auth_not_configured' });
    }
    try {
      const body = await readJsonBody(req);
      if (!verifyCaptainPassword(body.password ?? '')) {
        return json(req, res, 401, { ok: false, error: 'invalid_password' });
      }
      return json(req, res, 200, { ok: true, token: issueCaptainToken() });
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if (
    (url === '/captain/session' || url === '/api/captain/session') &&
    req.method === 'GET'
  ) {
    const token = bearerToken(req);
    if (!token || !verifyCaptainToken(token)) {
      return json(req, res, 401, { ok: false, error: 'invalid_session' });
    }
    return json(req, res, 200, { ok: true, role: 'captain' });
  }

  if (
    (url === '/member/login' || url === '/api/member/login') &&
    req.method === 'POST'
  ) {
    try {
      const body = await readJsonBody(req);
      const result = loginMember(body.email ?? '', body.password ?? '');
      if (!result.ok) {
        return json(req, res, 401, { ok: false, error: result.error });
      }
      const email = body.email.trim().toLowerCase();
      await linkMemberSupabase(email, body.password ?? '');
      logInfo('member_login', { email });
      return json(req, res, 200, { ok: true, token: result.token, email });
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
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
        return json(req, res, 400, { ok: false, error: result.error });
      }
      const email = body.email.trim().toLowerCase();
      await linkMemberSupabase(email, body.password ?? '');
      return json(req, res, 200, { ok: true, token: result.token, email });
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if (
    (url === '/member/session' || url === '/api/member/session') &&
    req.method === 'GET'
  ) {
    const token = bearerToken(req);
    const email = token ? verifyMemberToken(token) : null;
    if (!email) {
      return json(req, res, 401, { ok: false, error: 'invalid_session' });
    }
    return json(req, res, 200, { ok: true, role: 'member', email });
  }

  const authToken = bearerToken(req);
  const memberEmail = authToken ? verifyMemberToken(authToken) : null;

  if (
    (url === '/member/profile' || url === '/api/member/profile') &&
    req.method === 'GET'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, { ok: false, error: 'invalid_session' });
    }
    const user = getMemberProfile(memberEmail);
    if (!user) {
      return json(req, res, 404, { ok: false, error: 'not_found' });
    }
    return json(req, res, 200, { ok: true, profile: publicProfile(user) });
  }

  if (
    (url === '/member/onboarding' || url === '/api/member/onboarding') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, { ok: false, error: 'invalid_session' });
    }
    try {
      const body = await readJsonBody(req);
      const result = await saveMemberOnboarding(memberEmail, body);
      if (!result.ok) {
        return json(req, res, 400, { ok: false, error: result.error });
      }
      return json(req, res, 200, { ok: true, profile: result.profile });
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if (
    (url === '/api/uprm/desk' || url === '/uprm/desk') &&
    req.method === 'GET'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) {
      return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    }
    try {
      const desk = await loadUpRmDesk(userId);
      return json(req, res, desk.ok ? 200 : 503, desk);
    } catch (err) {
      logError('uprm_desk', { error: String(err) });
      return json(req, res, 500, { ok: false, error: 'uprm_desk_failed' });
    }
  }

  if (
    (url === '/api/uprm/journey/complete' || url === '/uprm/journey/complete') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) {
      return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    }
    try {
      const body = await readJsonBody(req);
      const day = String(body.day ?? '');
      if (!['mon', 'tue', 'wed', 'thu', 'fri'].includes(day)) {
        return json(req, res, 400, { ok: false, error: 'invalid_day' });
      }
      const result = await completeJourneyDay(userId, day);
      return json(req, res, result.ok ? 200 : 409, result);
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if (
    (url === '/api/bots/status' || url === '/bots/status') &&
    req.method === 'GET'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    if (supabaseConfigured()) {
      const desk = await fetchBotsDesk(memberEmail);
      if (desk?.bots?.length) {
        return json(req, res, 200, {
          ok: true,
          source: 'supabase',
          paper_mode: desk.paper_mode,
          station: desk.station,
          gate5: desk.gate5,
          bots: desk.bots,
        });
      }
    }
    const status = getBotsStatus(memberEmail);
    return json(req, res, 200, { ok: true, source: 'json', ...status });
  }

  if (
    (url === '/api/station/status' || url === '/station/status') &&
    req.method === 'GET'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    if (supabaseConfigured()) {
      const desk = await fetchBotsDesk(memberEmail);
      if (desk) {
        return json(req, res, 200, {
          ok: true,
          source: 'supabase',
          paper_mode: desk.paper_mode,
          station: desk.station,
          gate5: desk.gate5,
        });
      }
    }
    const status = getStationStatus(memberEmail);
    return json(req, res, 200, { ok: true, source: 'json', ...status });
  }

  const botFire = url.match(/^\/api\/bots\/([a-z-]+)\/fire$/);
  if (botFire && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const botId = botFire[1];
    if (!rateLimitFire(memberEmail, botId)) {
      return json(req, res, 429, clientError('rate_limited', 'Max 1 fire / 2s'));
    }
    if (supabaseConfigured()) {
      const rpc = await rpcFireBot(memberEmail, botId);
      if (rpc.ok) {
        logInfo('bot_fire', { email: memberEmail, botId, source: 'supabase' });
        return json(req, res, 200, {
          ok: true,
          source: 'supabase',
          bot: rpc.bot,
          paper_mode: true,
        });
      }
      if (rpc.error !== 'supabase_link_missing') {
        const code =
          rpc.error?.includes('not fireable') || rpc.error?.includes('paused')
            ? 409
            : 400;
        return json(req, res, code, { ok: false, error: rpc.error });
      }
    }
    const result = fireBot(memberEmail, botId);
    if (!result.ok) {
      return json(req, res, result.code || 400, result);
    }
    logInfo('bot_fire', { email: memberEmail, botId, source: 'json' });
    return json(req, res, 200, { ...result, source: 'json' });
  }

  const botKill = url.match(/^\/api\/bots\/([a-z-]+)\/kill$/);
  if (botKill && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const botId = botKill[1];
    if (supabaseConfigured()) {
      const rpc = await rpcKillBot(memberEmail, botId);
      if (rpc.ok) {
        logInfo('bot_kill', { email: memberEmail, botId, source: 'supabase' });
        return json(req, res, 200, { ...rpc, source: 'supabase' });
      }
      if (rpc.code) {
        return json(req, res, rpc.code, rpc);
      }
    }
    const result = killBot(memberEmail, botId);
    if (!result.ok) {
      return json(req, res, result.code || 400, result);
    }
    logInfo('bot_kill', { email: memberEmail, botId });
    return json(req, res, 200, { ...result, source: 'json' });
  }

  if (
    (url === '/api/station/go-live' || url === '/station/go-live') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    if (supabaseConfigured()) {
      const rpc = await rpcGoLive(memberEmail);
      if (rpc.ok) {
        const desk = await fetchBotsDesk(memberEmail);
        logInfo('station_go_live', { email: memberEmail, source: 'supabase' });
        return json(req, res, 200, {
          ok: true,
          source: 'supabase',
          station: desk?.station,
          session: rpc.session,
        });
      }
      if (rpc.error !== 'supabase_link_missing') {
        return json(req, res, 409, { ok: false, error: rpc.error });
      }
    }
    const result = goLive(memberEmail);
    if (!result.ok) {
      return json(req, res, result.code || 409, result);
    }
    logInfo('station_go_live', { email: memberEmail });
    return json(req, res, 200, { ...result, source: 'json' });
  }

  if (
    (url === '/api/station/kill-switch' || url === '/station/kill-switch') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    if (supabaseConfigured()) {
      const rpc = await rpcKillSwitch(memberEmail, 'api');
      if (rpc.ok) {
        const desk = await fetchBotsDesk(memberEmail);
        logInfo('station_kill_switch', { email: memberEmail, source: 'supabase' });
        return json(req, res, 200, {
          ok: true,
          source: 'supabase',
          station: desk?.station,
          gate5: desk?.gate5,
        });
      }
      if (rpc.error !== 'supabase_link_missing') {
        return json(req, res, 409, { ok: false, error: rpc.error });
      }
    }
    const result = killSwitch(memberEmail);
    logInfo('station_kill_switch', { email: memberEmail });
    return json(req, res, 200, { ...result, source: 'json' });
  }

  return json(req, res, 404, {
    ok: false,
    error: 'not_found',
    hint: 'Use /api/health or /api/readiness',
  });
});

server.on('clientError', (err, socket) => {
  logError('client_error', { message: err.message });
  if (!socket.destroyed) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.listen(PORT, HOST, () => {
  console.log(`tradeflow-api listening on http://${HOST}:${PORT}`);
});