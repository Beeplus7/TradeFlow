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
import { serviceMeta } from './buildMeta.mjs';
import { parseIgniteRequestBody } from './igniteRequest.mjs';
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
  saveMemberBank,
  memberBank,
  setMemberPassword,
  verifyMemberToken,
  getMemberSupabaseUserId,
  memberSaltState,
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
  recordCaptainBotFire,
  resumeCaptain,
  resumeJourneyByIdCaptain,
  abandonJourneyByIdCaptain,
  deleteAbandonedJourneyByIdCaptain,
} from './captainIgnition.mjs';
import {
  approveAssessmentGate,
  keepScanningJourney,
  pauseAssessmentScan,
} from './gateScan.mjs';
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
  getCheckoutSessionStatus,
  handleStripeWebhook,
  listTfcPacks,
  quoteJourneyFee,
  RATE_LABEL,
  stripeBillingStatus,
  withdrawUnusedTfc,
  releaseTfcHoldsForJourney,
} from './tfcStripe.mjs';
import {
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} from './notifications.mjs';
import { isAdminEmail, resolveAdmin } from './adminAuth.mjs';
import {
  adminAckAlert,
  adminCreateVoucher,
  adminGrantAccess,
  adminIssueBonus,
  adminListAccess,
  adminListAudit,
  adminListPayments,
  adminListTickets,
  adminListUsers,
  adminListVouchers,
  adminLiveFeed,
  adminMonitor,
  adminOverview,
  adminRefundDecision,
  adminRevokeAccess,
  adminRunMonitor,
  adminUpdateTicket,
  adminUserDetail,
  createSupportTicket,
  listMemberTickets,
  redeemVoucher,
  setPauseNewFire,
} from './adminCommand.mjs';
import { getServiceSupabase, supabaseConfigured, verifySupabasePassword } from './supabaseAdmin.mjs';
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

const server = http.createServer((req, res) => {
  handleApiRequest(req, res).catch((err) => {
    logError('api_unhandled', { message: err instanceof Error ? err.message : 'error' });
    if (!res.headersSent) {
      json(req, res, 500, { ok: false, error: 'server_error' });
    }
  });
});

async function handleApiRequest(req, res) {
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
      ...serviceMeta('tradeflow-api'),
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
      rate: RATE_LABEL,
    });
  }

  if ((url === '/api/tfc/quote' || url === '/tfc/quote') && req.method === 'GET') {
    const u = new URL(req.url, 'http://localhost');
    const amountGbp = Number(u.searchParams.get('amount_gbp') || u.searchParams.get('amount') || 0);
    const tier = u.searchParams.get('tier') || 'starter';
    const quote = quoteJourneyFee(amountGbp, tier);
    return json(req, res, quote.ok ? 200 : 400, quote);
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
    return json(req, res, 200, {
      ok: true,
      role: 'member',
      email,
      admin: await isAdminEmail(email),
    });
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
    return json(req, res, 200, {
      ok: true,
      profile: { ...publicProfile(user), admin: await isAdminEmail(memberEmail) },
    });
  }

  if (
    (url === '/member/password' || url === '/api/member/password') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, { ok: false, error: 'invalid_session' });
    }
    try {
      const body = await readJsonBody(req);
      const current = String(body.current_password ?? body.currentPassword ?? '');
      const next = String(body.new_password ?? body.newPassword ?? '');
      if (!next || next.length < 8) {
        return json(req, res, 400, { ok: false, error: 'password_too_short' });
      }
      const memberOk = loginMember(memberEmail, current).ok;
      const supabaseOk = memberOk ? true : await verifySupabasePassword(memberEmail, current);
      if (!memberOk && !supabaseOk) {
        return json(req, res, 400, { ok: false, error: 'invalid_credentials' });
      }
      const changed = setMemberPassword(memberEmail, next);
      if (!changed.ok) {
        return json(req, res, 400, { ok: false, error: changed.error });
      }
      const userId = getMemberSupabaseUserId(memberEmail);
      const sb = getServiceSupabase();
      if (userId && sb) {
        const { error } = await sb.auth.admin.updateUserById(userId, { password: next });
        if (error) {
          if (memberOk) setMemberPassword(memberEmail, current);
          return json(req, res, 400, { ok: false, error: error.message });
        }
      }
      return json(req, res, 200, { ok: true });
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if (
    (url === '/member/display-name' ||
      url === '/api/member/display-name' ||
      url === '/member/profile' ||
      url === '/api/member/profile') &&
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
    (url === '/member/bank' || url === '/api/member/bank') &&
    (req.method === 'GET' || req.method === 'POST')
  ) {
    if (!memberEmail) {
      return json(req, res, 401, { ok: false, error: 'invalid_session' });
    }
    const user = getMemberProfile(memberEmail);
    if (!user) {
      return json(req, res, 404, { ok: false, error: 'not_found' });
    }
    if (req.method === 'GET') {
      return json(req, res, 200, { ok: true, bank: memberBank(user) });
    }
    try {
      const body = await readJsonBody(req);
      const result = saveMemberBank(memberEmail, body);
      if (!result.ok) {
        return json(req, res, 400, { ok: false, error: result.error });
      }
      return json(req, res, 200, { ok: true, bank: result.bank });
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if (
    (url === '/member/settings' || url === '/api/member/settings') &&
    (req.method === 'GET' || req.method === 'POST')
  ) {
    if (!memberEmail) {
      return json(req, res, 401, { ok: false, error: 'invalid_session' });
    }
    const billing = stripeBillingStatus();
    return json(req, res, 200, {
      ok: true,
      stripe_mode: billing.stripe_secret === 'live' ? 'live' : 'test',
      live_exchange: false,
      paper: true,
    });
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
    const journeyQ = new URL(req.url || '/', `http://${HOST}:${PORT}`).searchParams.get('journey');
    const ctx = await loadCaptainContext(userId, journeyQ || null);
    return json(req, res, ctx.ok ? 200 : 503, ctx);
  }

  if (
    (url === '/api/captain/ignite' || url === '/captain/ignite') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      logInfo('captain_ignite', { has_session: false, result: 'invalid_session', journey_id: null });
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    let igniteBody;
    try {
      igniteBody = parseIgniteRequestBody(await readRawBody(req));
    } catch {
      logError('captain_ignite', { has_session: true, result: 'invalid_json', journey_id: null });
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
    if (!igniteBody.ok) {
      logInfo('captain_ignite', { has_session: true, result: igniteBody.error, journey_id: null });
      return json(req, res, 400, { ok: false, error: igniteBody.error });
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) {
      logInfo('captain_ignite', { has_session: true, result: 'supabase_user_not_linked', journey_id: null });
      return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    }
    const result = await igniteCaptain(userId, igniteBody.body || {});
    const igniteCode = result.ok
      ? 200
      : result.error === 'fire_paused' || result.error === 'confirm_new_journey'
        ? 409
        : 503;
    logInfo('captain_ignite', {
      has_session: true,
      result: result.ok ? 'ok' : result.error || 'failed',
      journey_id: result.journey_id || result.journey?.id || null,
    });
    return json(req, res, igniteCode, result);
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

  const captainKeepScan = url.match(/^\/api\/captain\/journeys\/([^/]+)\/keep-scan$/);
  if (captainKeepScan && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await keepScanningJourney(userId, captainKeepScan[1]);
    const code = result.ok ? 200 : result.status === 403 ? 403 : 409;
    return json(req, res, code, result);
  }

  const captainApprove = url.match(/^\/api\/captain\/journeys\/([^/]+)\/approve$/);
  if (captainApprove && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await approveAssessmentGate(userId, captainApprove[1]);
    const code = result.ok ? 200 : result.error === 'insufficient_tfc' ? 402 : result.status === 403 ? 403 : 409;
    return json(req, res, code, result);
  }

  const captainPauseScan = url.match(/^\/api\/captain\/journeys\/([^/]+)\/pause-scan$/);
  if (captainPauseScan && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await pauseAssessmentScan(userId, captainPauseScan[1]);
    const code = result.ok ? 200 : result.status === 403 ? 403 : 409;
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
      const result = await approveAssessmentGate(userId, journeyId);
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

  const checkoutSessionMatch = url.match(
    /^\/(?:api\/)?tfc\/checkout-session\/([^/]+)$/,
  );
  if (checkoutSessionMatch && req.method === 'GET') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const sessionId = decodeURIComponent(checkoutSessionMatch[1]);
    const result = await getCheckoutSessionStatus(sessionId, userId);
    const code = result.ok ? 200 : result.status === 403 ? 403 : 400;
    return json(req, res, code, result);
  }

  if ((url === '/api/notifications' || url === '/notifications') && req.method === 'GET') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const u = new URL(req.url, 'http://localhost');
    const result = await listNotifications(userId, {
      limit: Number(u.searchParams.get('limit') || 50),
      unreadOnly: u.searchParams.get('unread') === '1',
    });
    return json(req, res, result.ok ? 200 : 503, result);
  }

  if (
    (url === '/api/notifications/read-all' || url === '/notifications/read-all') &&
    req.method === 'POST'
  ) {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await markAllNotificationsRead(userId);
    return json(req, res, result.ok ? 200 : 503, result);
  }

  const notifRead = url.match(/^\/(?:api\/)?notifications\/([^/]+)\/read$/);
  if (notifRead && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await markNotificationRead(userId, notifRead[1]);
    return json(req, res, result.ok ? 200 : 404, result);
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

  const journeyAbandon = url.match(/^\/api\/captain\/journeys\/([^/]+)\/abandon$/);
  if (journeyAbandon && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    const result = await abandonJourneyByIdCaptain(userId, journeyAbandon[1]);
    const abandonCode = result.ok ? 200 : result.status === 403 ? 403 : 409;
    return json(req, res, abandonCode, result);
  }

  const journeyDelete = url.match(/^\/api\/captain\/journeys\/([^/]+)\/delete$/);
  if (journeyDelete && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch {
      body = {};
    }
    const result = await deleteAbandonedJourneyByIdCaptain(userId, journeyDelete[1], body.confirm);
    const deleteCode = result.ok ? 200 : result.status === 403 ? 403 : result.status === 404 ? 404 : 409;
    return json(req, res, deleteCode, result);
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

  // ---------- Admin Command OS (role enforced) ----------
  const adminPath = url.startsWith('/api/admin') || url.startsWith('/admin');
  if (adminPath) {
    const admin = await resolveAdmin(authToken);
    if (!admin.ok) {
      return json(req, res, admin.status, { ok: false, error: admin.error });
    }

    if ((url === '/api/admin/access' || url === '/admin/access') && req.method === 'GET') {
      return json(req, res, 200, await adminListAccess());
    }
    if ((url === '/api/admin/access' || url === '/admin/access') && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const result = await adminGrantAccess(admin, body);
        return json(req, res, result.ok ? 200 : result.status || 400, result);
      } catch {
        return json(req, res, 400, { ok: false, error: 'invalid_json' });
      }
    }
    if (
      (url === '/api/admin/access/revoke' || url === '/admin/access/revoke') &&
      req.method === 'POST'
    ) {
      try {
        const body = await readJsonBody(req);
        const result = await adminRevokeAccess(admin, body);
        return json(req, res, result.ok ? 200 : result.status || 400, result);
      } catch {
        return json(req, res, 400, { ok: false, error: 'invalid_json' });
      }
    }

    if ((url === '/api/admin/overview' || url === '/admin/overview') && req.method === 'GET') {
      return json(req, res, 200, await adminOverview());
    }
    if ((url === '/api/admin/tickets' || url === '/admin/tickets') && req.method === 'GET') {
      return json(req, res, 200, await adminListTickets());
    }
    const ticketUp = url.match(/^\/(?:api\/)?admin\/tickets\/([^/]+)\/update$/);
    if (ticketUp && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const result = await adminUpdateTicket(admin, decodeURIComponent(ticketUp[1]), body);
        return json(req, res, result.ok ? 200 : result.status || 400, result);
      } catch {
        return json(req, res, 400, { ok: false, error: 'invalid_json' });
      }
    }
    if ((url === '/api/admin/users' || url === '/admin/users') && req.method === 'GET') {
      const u = new URL(req.url, 'http://localhost');
      return json(
        req,
        res,
        200,
        await adminListUsers({
          q: u.searchParams.get('q') || '',
          filter: u.searchParams.get('filter') || 'all',
        }),
      );
    }
    const userDetail = url.match(/^\/(?:api\/)?admin\/users\/([^/]+)$/);
    if (userDetail && req.method === 'GET') {
      const result = await adminUserDetail(decodeURIComponent(userDetail[1]));
      return json(req, res, result.ok ? 200 : result.status || 404, result);
    }
    if ((url === '/api/admin/live' || url === '/admin/live') && req.method === 'GET') {
      return json(req, res, 200, await adminLiveFeed());
    }
    if (
      (url === '/api/admin/system/pause-fire' || url === '/admin/system/pause-fire') &&
      req.method === 'POST'
    ) {
      try {
        const body = await readJsonBody(req);
        const result = await setPauseNewFire(admin, Boolean(body.paused), body.reason);
        return json(req, res, result.ok ? 200 : 503, result);
      } catch {
        return json(req, res, 400, { ok: false, error: 'invalid_json' });
      }
    }
    if ((url === '/api/admin/vouchers' || url === '/admin/vouchers') && req.method === 'GET') {
      return json(req, res, 200, await adminListVouchers());
    }
    if ((url === '/api/admin/vouchers' || url === '/admin/vouchers') && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const result = await adminCreateVoucher(admin, body);
        return json(req, res, result.ok ? 200 : 400, result);
      } catch {
        return json(req, res, 400, { ok: false, error: 'invalid_json' });
      }
    }
    if ((url === '/api/admin/bonuses' || url === '/admin/bonuses') && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const result = await adminIssueBonus(admin, body);
        logInfo('admin_bonus', {
          result: result.ok ? 'ok' : result.error || 'failed',
          target_email: result.target_email || null,
          amount_tfc: result.amount_tfc ?? null,
        });
        return json(req, res, result.ok ? 200 : 400, result);
      } catch {
        logError('admin_bonus', { result: 'invalid_json', target_email: null, amount_tfc: null });
        return json(req, res, 400, { ok: false, error: 'invalid_json' });
      }
    }
    if ((url === '/api/admin/payments' || url === '/admin/payments') && req.method === 'GET') {
      return json(req, res, 200, await adminListPayments());
    }
    const refundDec = url.match(/^\/(?:api\/)?admin\/payments\/([^/]+)\/refund-decision$/);
    if (refundDec && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const result = await adminRefundDecision(admin, decodeURIComponent(refundDec[1]), body);
        return json(req, res, result.ok ? 200 : result.status || 400, result);
      } catch {
        return json(req, res, 400, { ok: false, error: 'invalid_json' });
      }
    }
    if ((url === '/api/admin/monitor' || url === '/admin/monitor') && req.method === 'GET') {
      return json(req, res, 200, await adminMonitor());
    }
    if ((url === '/api/admin/monitor/run' || url === '/admin/monitor/run') && req.method === 'POST') {
      return json(req, res, 200, await adminRunMonitor(admin));
    }
    const alertAck = url.match(/^\/(?:api\/)?admin\/monitor\/alerts\/([^/]+)\/ack$/);
    if (alertAck && req.method === 'POST') {
      const result = await adminAckAlert(admin, decodeURIComponent(alertAck[1]));
      return json(req, res, result.ok ? 200 : 404, result);
    }
    if ((url === '/api/admin/audit' || url === '/admin/audit') && req.method === 'GET') {
      return json(req, res, 200, await adminListAudit());
    }
    return json(req, res, 404, { ok: false, error: 'admin_route_not_found' });
  }

  // ---------- Member support tickets / vouchers ----------
  if ((url === '/api/support/tickets' || url === '/support/tickets') && req.method === 'GET') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    return json(req, res, 200, await listMemberTickets(userId));
  }
  if ((url === '/api/support/tickets' || url === '/support/tickets') && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    try {
      const body = await readJsonBody(req);
      const result = await createSupportTicket(userId, body);
      return json(req, res, result.ok ? 200 : 400, result);
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }
  if ((url === '/api/vouchers/redeem' || url === '/vouchers/redeem') && req.method === 'POST') {
    if (!memberEmail) {
      return json(req, res, 401, clientError('invalid_session', 'Unauthorized'));
    }
    const userId = getMemberSupabaseUserId(memberEmail);
    if (!userId) return json(req, res, 409, { ok: false, error: 'supabase_user_not_linked' });
    try {
      const body = await readJsonBody(req);
      const result = await redeemVoucher(userId, body.code);
      return json(req, res, result.ok ? 200 : 400, result);
    } catch {
      return json(req, res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  return json(req, res, 404, {
    ok: false,
    error: 'not_found',
    hint: 'Use /api/health or /api/readiness',
  });
}

server.on('clientError', (err, socket) => {
  logError('client_error', { message: err.message });
  if (!socket.destroyed) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.listen(PORT, HOST, () => {
  console.log(`tradeflow-api listening on http://${HOST}:${PORT}`);
  if (String(process.env.NODE_ENV || '').trim() === 'production') {
    const saltState = memberSaltState();
    if (saltState !== 'set') {
      logError('member_salt_not_set', { member_salt: saltState });
    }
  }
});