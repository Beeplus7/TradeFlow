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
  ensureMemberRecordForSupabaseUser,
  getMemberProfile,
  issueMemberToken,
  linkMemberSupabase,
  loginMember,
  publicProfile,
  registerMember,
  saveMemberOnboarding,
  saveMemberDisplayName,
  verifyMemberToken,
  getMemberSupabaseUserId,
} from './memberStore.mjs';
import {
  advanceCaptain,
  advanceJourneyStage,
  getCaptainJourney,
  igniteCaptain,
  listCaptainJourneys,
  loadCaptainContext,
  pauseCaptain,
  pauseJourneyByIdCaptain,
  placeTfcHolds,
  recordCaptainBotFire,
  resumeCaptain,
  resumeJourneyByIdCaptain,
} from './captainIgnition.mjs';
import { completeJourneyDay, loadUpRmDesk, updateDisplayName } from './uprmDesk.mjs';
import {
  listAnalyticalJourneys,
  loadEliteSignalsDesk,
  loadJourneyFeedForId,
  pauseJourneyById,
  resumeJourneyById,
  useEliteSignal,
  watchEliteWallet,
} from './analyticalDesk.mjs';
import {
  createTfcCheckout,
  getTfcWallet,
  handleStripeWebhook,
  listTfcPacks,
  stripeBillingStatus,
  withdrawUnusedTfc,
  releaseTfcHoldsForJourney,
} from './tfcStripe.mjs';
import { getServiceSupabase, supabaseConfigured } from './supabaseAdmin.mjs';
import { loadProductionGates } from './productionGates.mjs';
import { initApiSentry } from './sentry.mjs';

await initApiSentry();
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
    stripe_checkout: stripeBillingStatus().checkout_ready,
    live_exchange: false,
    eyes_boat_live: false,
  },
};

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readJsonBody(req) {
  return readRawBody(req).then((buf) => {
    const raw = buf.toString('utf8');
    return raw ? JSON.parse(raw) : {};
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

  if (
    (url === '/api/stripe/webhook' || url === '/stripe/webhook') &&
    req.method === 'POST'
  ) {
    try {
      const raw = await readRawBody(req);
      const sig = req.headers['stripe-signature'];
      const result = await handleStripeWebhook(raw.toString('utf8'), sig);
      const code = result.status ?? (result.ok ? 200 : 400);
      return json(req, res, code, result);
    } catch (err) {
      logError('stripe_webhook', { error: String(err) });
      return json(req, res, 400, { ok: false, error: 'webhook_failed' });
    }
  }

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
    const tfcBilling = stripeBillingStatus();
    const sb = supabaseConfigured() ? getServiceSupabase() : null;
    const gates = await loadProductionGates(sb);
    return json(req, res, 200, {
      ok: true,
      ...readiness,
      gates,
      tfc_billing: tfcBilling,
      tfc_packs: listTfcPacks(),
      scanned_at: new Date().toISOString(),
    });
  }

  if ((url === '/api/tfc/billing' || url === '/tfc/billing') && req.method === 'GET') {
    return json(req, res, 200, {
      ok: true,
      packs: listTfcPacks(),
      billing: stripeBillingStatus(),
      rate: '1 TFC = £1',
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

  if (
    (url === '/member/bridge' || url === '/api/member/bridge') &&
    req.method === 'POST'
  ) {
    const supabaseJwt = bearerToken(req);
    if (!supabaseJwt) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const sb = getServiceSupabase();
    if (!sb) {
      return json(req, res, 503, { ok: false, error: 'supabase_not_configured' });
    }
  try {
      const { data, error } = await sb.auth.getUser(supabaseJwt);
      if (error || !data.user?.email) {
        return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
      }
      const ensured = ensureMemberRecordForSupabaseUser(data.user);
      if (!ensured.ok) {
        return json(req, res, 400, { ok: false, error: ensured.error });
      }
      const token = issueMemberToken(ensured.email);
      return json(req, res, 200, { ok: true, token, email: ensured.email });
    } catch (err) {
      logError('member_bridge', { error: String(err) });
      return json(req, res, 500, { ok: false, error: 'member_bridge_failed' });
    }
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
    (url === '/member/display-name' || url === '/api/member/display-name') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, { ok: false, error: 'invalid_session' });
    }
    try {
      const body = await readJsonBody(req);
      const result = saveMemberDisplayName(memberEmail, body.display_name ?? body.displayName);
      if (!result.ok) {
        return json(req, res, 400, { ok: false, error: result.error });
      }
      const userId = result.supabaseUserId || getMemberSupabaseUserId(memberEmail);
      if (userId) {
        await updateDisplayName(userId, String(body.display_name ?? body.displayName).trim());
      }
      return json(req, res, 200, { ok: true, profile: result.profile });
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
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
    (url === '/api/captain/context' || url === '/captain/context') &&
    req.method === 'GET'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) {
      return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    }
    const ctx = await loadCaptainContext(userId);
    return json(req, res, ctx.ok ? 200 : 503, ctx);
  }

  if (
    (url === '/api/captain/ignite' || url === '/captain/ignite') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) {
      return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    }
    const result = await igniteCaptain(userId);
    return json(req, res, result.ok ? 200 : 503, result);
  }

  if (
    (url === '/api/captain/pause' || url === '/captain/pause') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await pauseCaptain(userId);
    return json(req, res, result.ok ? 200 : 409, result);
  }

  if (
    (url === '/api/captain/resume' || url === '/captain/resume') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await resumeCaptain(userId);
    return json(req, res, result.ok ? 200 : 409, result);
  }

  if ((url === '/api/captain/journeys' || url === '/captain/journeys') && req.method === 'GET') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await listCaptainJourneys(userId);
    return json(req, res, result.ok ? 200 : 503, result);
  }

  const captainJourneyGet = url.match(/^\/api\/captain\/journeys\/([^/]+)$/);
  if (captainJourneyGet && req.method === 'GET') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await getCaptainJourney(userId, captainJourneyGet[1]);
    const code = result.ok ? 200 : result.status === 403 ? 403 : 404;
    return json(req, res, code, result);
  }

  const captainJourneyAdvance = url.match(/^\/api\/captain\/journeys\/([^/]+)\/advance-stage$/);
  if (captainJourneyAdvance && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    try {
      const body = await readJsonBody(req);
      const result = await advanceJourneyStage(userId, captainJourneyAdvance[1], body);
      const code = result.ok ? 200 : result.error === 'insufficient_tfc' ? 402 : 403;
      return json(req, res, code, result);
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if ((url === '/api/tfc/holds/release' || url === '/tfc/holds/release') && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    try {
      const body = await readJsonBody(req);
      const journeyId = String(body.journey_id || '');
      if (!journeyId) return json(req, res, 400, { ok: false, error: 'journey_id_required' });
      const result = await releaseTfcHoldsForJourney(userId, journeyId);
      const code = result.ok ? 200 : result.status === 404 ? 404 : 409;
      return json(req, res, code, result);
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if ((url === '/api/tfc/holds' || url === '/tfc/holds') && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    try {
      const body = await readJsonBody(req);
      const journeyId = String(body.journey_id || '');
      const amount = Number(body.amount_gbp);
      if (!journeyId || !amount) {
        return json(req, res, 400, { ok: false, error: 'journey_id_and_amount_required' });
      }
      const result = await placeTfcHolds(userId, journeyId, amount);
      const code = result.ok ? 200 : result.error === 'insufficient_tfc' ? 402 : 409;
      return json(req, res, code, result);
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if (
    (url === '/api/captain/advance' || url === '/captain/advance') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    try {
      const body = await readJsonBody(req);
      const result = await advanceCaptain(userId, body);
      const code = result.ok ? 200 : result.error === 'insufficient_tfc' ? 402 : 409;
      return json(req, res, code, result);
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if ((url === '/api/tfc/wallet' || url === '/tfc/wallet') && req.method === 'GET') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const wallet = await getTfcWallet(userId);
    return json(req, res, wallet.ok ? 200 : 503, wallet);
  }

  if (
    (url === '/api/tfc/checkout' || url === '/tfc/checkout') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    try {
      const body = await readJsonBody(req);
      const result = await createTfcCheckout(userId, body.pack_gbp, memberEmail);
      return json(req, res, result.ok ? 200 : 503, result);
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if (
    (url === '/api/tfc/withdraw-unused' || url === '/tfc/withdraw-unused') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await withdrawUnusedTfc(userId);
    return json(req, res, result.ok ? 200 : 409, result);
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
      const journeyQ = new URL(req.url || '/', `http://${HOST}:${PORT}`).searchParams.get(
        'journey',
      );
      const desk = await loadUpRmDesk(userId, {
        selectedJourneyId: journeyQ || undefined,
      });
      return json(req, res, desk.ok ? 200 : 503, desk);
    } catch (err) {
      logError('uprm_desk', { error: String(err) });
      return json(req, res, 500, { ok: false, error: 'uprm_desk_failed' });
    }
  }

  if ((url === '/api/uprm/journeys' || url === '/uprm/journeys') && req.method === 'GET') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await listAnalyticalJourneys(userId);
    return json(req, res, result.ok ? 200 : 503, result);
  }

  const journeyFeed = url.match(/^\/api\/uprm\/journeys\/([^/]+)\/feed$/);
  if (journeyFeed && req.method === 'GET') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await loadJourneyFeedForId(userId, journeyFeed[1]);
    return json(req, res, result.ok ? 200 : 404, result);
  }

  const journeyPause = url.match(/^\/api\/captain\/journeys\/([^/]+)\/pause$/);
  if (journeyPause && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await pauseJourneyByIdCaptain(userId, journeyPause[1]);
    const code = result.ok ? 200 : result.status === 403 ? 403 : 409;
    return json(req, res, code, result);
  }

  const journeyResume = url.match(/^\/api\/captain\/journeys\/([^/]+)\/resume$/);
  if (journeyResume && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await resumeJourneyByIdCaptain(userId, journeyResume[1]);
    const resumeCode = result.ok ? 200 : result.status === 403 ? 403 : 409;
    return json(req, res, resumeCode, result);
  }

  if ((url === '/api/elite/signals' || url === '/elite/signals') && req.method === 'GET') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const sb = getServiceSupabase();
    if (!sb) return json(req, res, 503, { ok: false, error: 'supabase_not_configured' });
    const market = new URL(req.url || '/', `http://${HOST}:${PORT}`).searchParams.get('market') || 'all';
    const elite = await loadEliteSignalsDesk(sb, userId, market);
    return json(req, res, 200, { ok: true, ...elite });
  }

  const eliteUse = url.match(/^\/api\/elite\/signals\/([^/]+)\/use$/);
  if (eliteUse && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    try {
      const body = await readJsonBody(req);
      const journeyId = String(body.journey_id || '');
      if (!journeyId) return json(req, res, 400, { ok: false, error: 'journey_id_required' });
      const result = await useEliteSignal(userId, eliteUse[1], journeyId);
      return json(req, res, result.ok ? 200 : 409, result);
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  const eliteWatch = url.match(/^\/api\/elite\/signals\/([^/]+)\/watch$/);
  if (eliteWatch && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    try {
      const body = await readJsonBody(req);
      const walletId = String(body.wallet_id || eliteWatch[1]);
      const result = await watchEliteWallet(userId, walletId);
      return json(req, res, result.ok ? 200 : 409, result);
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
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
        const uid = getMemberSupabaseUserId(memberEmail);
        if (uid) await recordCaptainBotFire(uid, botId, 'api');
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