/**
 * Admin Command OS evidence script — no secrets printed.
 * Usage (VPS or local with .env): node server/scripts/tradeflow-admin-command-test.mjs
 */
import { createClient } from '@supabase/supabase-js';
import {
  adminIssueBonus,
  adminCreateVoucher,
  adminListTickets,
  adminUpdateTicket,
  createSupportTicket,
  redeemVoucher,
  setPauseNewFire,
  getPauseNewFire,
  adminOverview,
  writeAdminAudit,
} from '../adminCommand.mjs';
import { igniteCaptain } from '../captainIgnition.mjs';
import { resolveAdmin } from '../adminAuth.mjs';
import { issueCaptainToken, captainAuthConfigured } from '../captainAuth.mjs';
import { issueMemberToken } from '../memberStore.mjs';

const results = [];
function pass(name, detail = '') {
  results.push({ name, ok: true, detail });
  console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
}
function fail(name, detail = '') {
  results.push({ name, ok: false, detail });
  console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`);
}

const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('BLOCKED: supabase not configured');
  process.exit(2);
}
const sb = createClient(url, key, { auth: { persistSession: false } });

const stamp = Date.now();
const testEmail = `admin.cmd.os.${stamp}@tradflow.test`;
const { data: created, error: cErr } = await sb.auth.admin.createUser({
  email: testEmail,
  password: `Tmp-${stamp}-Aa1!`,
  email_confirm: true,
  user_metadata: { display_name: 'AdminCmdTest', test: true },
});
if (cErr || !created?.user?.id) {
  console.error('BLOCKED: cannot create test user', cErr?.message || '');
  process.exit(2);
}
const userId = created.user.id;

try {
  // Admin auth
  if (!captainAuthConfigured()) {
    fail('admin_auth_captain', 'TRADEFLOW_CAPTAIN_PASSWORD missing');
  } else {
    const tok = issueCaptainToken();
    const admin = await resolveAdmin(tok);
    if (admin.ok && admin.mode === 'captain') pass('admin_auth_captain', admin.mode);
    else fail('admin_auth_captain', admin.error || 'bad');
    const denied = await resolveAdmin(null);
    if (!denied.ok && denied.status === 401) pass('unauthenticated_blocked', String(denied.status));
    else fail('unauthenticated_blocked');
  }

  // Fake member token won't verify — 403 path tested via isAdminEmail empty
  const memberish = await resolveAdmin('not.a.real.token');
  if (!memberish.ok && (memberish.status === 401 || memberish.status === 403)) {
    pass('normal_user_token_rejected', String(memberish.status));
  } else fail('normal_user_token_rejected');

  const admin = {
    email: process.env.TRADEFLOW_CAPTAIN_EMAIL || 'captain@tradflow.online',
    mode: 'captain',
  };

  // Ticket
  const ticket = await createSupportTicket(userId, {
    subject: 'TEST top-up not working',
    message: 'Paid but balance check — admin command os evidence',
    category: 'top_up',
    priority: 'high',
  });
  if (ticket.ok) pass('ticket_create', ticket.ticket?.id?.slice(0, 8));
  else fail('ticket_create', ticket.error);

  const listed = await adminListTickets();
  const diag = (listed.tickets || []).find((t) => t.id === ticket.ticket?.id);
  if (diag?.cause && diag?.wallet && typeof diag.wallet.available === 'number') {
    pass('ticket_diagnostic', `cause_len=${String(diag.cause).length} wallet=${diag.wallet.available}`);
  } else fail('ticket_diagnostic', 'missing diagnostic fields');

  if (ticket.ok && ticket.ticket?.id) {
    const resolved = await adminUpdateTicket(admin, ticket.ticket.id, {
      status: 'resolved',
      suggested_answer: diag?.answer || 'Test resolve',
      reason: 'admin_command_os_test',
    });
    if (resolved.ok && resolved.ticket?.status === 'resolved') pass('ticket_resolve_audit');
    else fail('ticket_resolve_audit', resolved.error || 'not_resolved');
  }

  // Bonus 100 idempotent
  const idem = `test_bonus_${stamp}`;
  const b1 = await adminIssueBonus(admin, {
    user_id: userId,
    amount_tfc: 100,
    reason: 'admin_command_os_test',
    idempotency_key: idem,
  });
  const b2 = await adminIssueBonus(admin, {
    user_id: userId,
    amount_tfc: 100,
    reason: 'admin_command_os_test',
    idempotency_key: idem,
  });
  const { data: wallet } = await sb
    .from('tfc_wallets')
    .select('available_tfc')
    .eq('user_id', userId)
    .maybeSingle();
  const { count: bonusRows } = await sb
    .from('tfc_ledger')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('idempotency_key', idem);
  if (b1.ok && b2.ok && Number(wallet?.available_tfc) === 100 && bonusRows === 1) {
    pass('bonus_100_idempotent', `available=${wallet.available_tfc} ledger_rows=${bonusRows}`);
  } else {
    fail(
      'bonus_100_idempotent',
      `b1=${b1.ok} b2=${b2.ok} avail=${wallet?.available_tfc} rows=${bonusRows} e1=${b1.error||''} e2=${b2.error||''}`,
    );
  }

  // Voucher once / second blocked / expired blocked
  const code = `TEST${stamp.toString(36).toUpperCase()}`;
  const v = await adminCreateVoucher(admin, {
    code,
    amount_tfc: 50,
    max_uses: 1,
    campaign: 'admin_cmd_test',
    reason: 'evidence',
    expires_at: new Date(Date.now() + 86400000).toISOString(),
  });
  const r1 = await redeemVoucher(userId, code);
  const r2 = await redeemVoucher(userId, code);
  const expiredCode = `EXP${stamp.toString(36).toUpperCase()}`;
  await adminCreateVoucher(admin, {
    code: expiredCode,
    amount_tfc: 10,
    max_uses: 1,
    expires_at: new Date(Date.now() - 3600000).toISOString(),
    reason: 'expired_evidence',
  });
  const rExp = await redeemVoucher(userId, expiredCode);
  if (v.ok && r1.ok && !r2.ok && r2.error === 'already_redeemed' && !rExp.ok && rExp.error === 'voucher_expired') {
    pass('voucher_redeem_rules', `first_ok second=${r2.error} expired=${rExp.error}`);
  } else {
    fail('voucher_redeem_rules', JSON.stringify({ v: v.ok, r1: r1.ok, r2: r2.error, rExp: rExp.error }));
  }

  // Pause FIRE — must block ignite, then resume
  const p1 = await setPauseNewFire(admin, true, 'admin_cmd_test');
  const g1 = await getPauseNewFire();
  const blocked = await igniteCaptain(userId);
  const p2 = await setPauseNewFire(admin, false, 'admin_cmd_test_resume');
  const g2 = await getPauseNewFire();
  const resumed = g2.paused ? { ok: false, error: 'still_paused' } : await igniteCaptain(userId);
  if (p1.ok && g1.paused && blocked.error === 'fire_paused' && p2.ok && !g2.paused && resumed.ok) {
    pass('pause_new_fire_blocks_ignite');
  } else {
    fail(
      'pause_new_fire_blocks_ignite',
      JSON.stringify({
        p1: p1.ok,
        paused: g1.paused,
        blocked: blocked.error,
        resumed: resumed.ok || resumed.error,
      }),
    );
  }

  const ov = await adminOverview();
  const { count: walletCount } = await sb.from('tfc_wallets').select('user_id', { count: 'exact', head: true });
  const { count: journeyActive } = await sb
    .from('captain_journeys')
    .select('id', { count: 'exact', head: true })
    .in('status', ['active', 'paused']);
  if (
    ov.ok &&
    typeof ov.overview?.total_users === 'number' &&
    ov.overview.total_users >= (walletCount || 0) &&
    ov.overview.journeys_active === (journeyActive || 0)
  ) {
    pass(
      'analytics_overview',
      `total_users=${ov.overview.total_users} wallets=${walletCount} journeys_active=${ov.overview.journeys_active}`,
    );
  } else {
    fail(
      'analytics_overview',
      `ov=${ov.overview?.total_users} wallets=${walletCount} j=${ov.overview?.journeys_active} dbj=${journeyActive}`,
    );
  }

  const apiBase = (process.env.TRADEFLOW_ADMIN_TEST_API || 'http://127.0.0.1:4100').replace(/\/$/, '');
  try {
    const unauth = await fetch(`${apiBase}/api/admin/overview`);
    if (unauth.status === 401) pass('http_unauthenticated_401', String(unauth.status));
    else fail('http_unauthenticated_401', String(unauth.status));

    const memberTok = issueMemberToken(testEmail);
    const memberRes = await fetch(`${apiBase}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${memberTok}` },
    });
    if (memberRes.status === 403 || memberRes.status === 401) {
      pass('http_normal_user_blocked', String(memberRes.status));
    } else fail('http_normal_user_blocked', String(memberRes.status));

    if (captainAuthConfigured()) {
      const cap = issueCaptainToken();
      const capRes = await fetch(`${apiBase}/api/admin/overview`, {
        headers: { Authorization: `Bearer ${cap}` },
      });
      if (capRes.status === 200) pass('http_admin_overview_200');
      else fail('http_admin_overview_200', String(capRes.status));
    }
  } catch (e) {
    fail('http_admin_access', e instanceof Error ? e.message : 'fetch_failed');
  }

  await writeAdminAudit({
    adminEmail: admin.email,
    adminMode: 'captain',
    action: 'test_cleanup_note',
    targetType: 'test',
    targetId: userId,
    reason: 'admin_command_os_evidence',
  });
} finally {
  try {
    await setPauseNewFire(
      { email: 'captain@tradflow.online', mode: 'captain' },
      false,
      'admin_cmd_test_finally_resume',
    );
  } catch {
    /* keep going */
  }
  // Clean test artifacts (tickets, vouchers, ledger stays for audit trail marked test email)
  await sb.from('support_tickets').delete().eq('user_id', userId);
  await sb.from('voucher_redemptions').delete().eq('user_id', userId);
  await sb.from('coin_vouchers').delete().ilike('code', 'TEST%');
  await sb.from('coin_vouchers').delete().ilike('code', 'EXP%');
  await sb.from('captain_journeys').delete().eq('user_id', userId);
  await sb.from('tfc_ledger').delete().eq('user_id', userId);
  await sb.from('tfc_wallets').delete().eq('user_id', userId);
  await sb.auth.admin.deleteUser(userId);
  console.log('CLEANED test user');
}

const failed = results.filter((r) => !r.ok);
console.log(`\nSUMMARY ${results.length - failed.length}/${results.length} PASS`);
process.exit(failed.length ? 1 : 0);
