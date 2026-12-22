import { getServiceSupabase } from './supabaseAdmin.mjs';
import { paymentConfirmEmailHtml, sendMemberEmail } from './mailer.mjs';

export async function createNotification({
  userId,
  category,
  title,
  body = '',
  href = null,
  metadata = {},
  emailTo = null,
  emailSubject = null,
  emailHtml = null,
  emailText = null,
}) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };

  let emailStatus = 'none';
  let emailSentAt = null;
  let emailMeta = {};

  if (emailTo && emailSubject && emailHtml) {
    const mail = await sendMemberEmail({
      to: emailTo,
      subject: emailSubject,
      html: emailHtml,
      text: emailText,
    });
    emailStatus = mail.status || (mail.ok ? 'sent' : 'failed');
    if (mail.ok) emailSentAt = new Date().toISOString();
    emailMeta = { mail_ok: mail.ok, mail_error: mail.error || null, mail_id: mail.id || null };
  }

  const { data, error } = await sb
    .from('member_notifications')
    .insert({
      user_id: userId,
      category,
      title,
      body,
      href,
      email_status: emailStatus,
      email_sent_at: emailSentAt,
      metadata: { ...metadata, ...emailMeta },
    })
    .select('*')
    .single();

  if (error) return { ok: false, error: error.message };
  return { ok: true, notification: data, email_status: emailStatus };
}

export async function listNotifications(userId, { limit = 50, unreadOnly = false } = {}) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured', items: [], unread: 0 };

  let q = sb
    .from('member_notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(Math.min(100, Number(limit) || 50));
  if (unreadOnly) q = q.is('read_at', null);

  const { data, error } = await q;
  if (error) return { ok: false, error: error.message, items: [], unread: 0 };

  const { count } = await sb
    .from('member_notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .is('read_at', null);

  return { ok: true, items: data || [], unread: count || 0 };
}

export async function markNotificationRead(userId, notificationId) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };
  const { data, error } = await sb
    .from('member_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .eq('user_id', userId)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, notification: data };
}

export async function markAllNotificationsRead(userId) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };
  const { error } = await sb
    .from('member_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('read_at', null);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function notifyPaymentCredited({
  userId,
  email,
  displayName,
  packGbp,
  tfcAmount,
  tier,
  sessionId,
  available,
}) {
  const title = `Payment confirmed · £${packGbp} → ${Number(tfcAmount).toLocaleString()} TFC`;
  const body = tier
    ? `Wallet credited. Tier: ${tier}. Available: ${Number(available).toLocaleString()} TFC.`
    : `Wallet credited. Available: ${Number(available).toLocaleString()} TFC.`;
  const href = `/app/payment-confirm?session_id=${encodeURIComponent(sessionId)}`;
  return createNotification({
    userId,
    category: 'payment',
    title,
    body,
    href,
    metadata: { pack_gbp: packGbp, tfc_amount: tfcAmount, tier, session_id: sessionId },
    emailTo: email,
    emailSubject: `TradFlow payment confirmed · ${Number(tfcAmount).toLocaleString()} TFC`,
    emailHtml: paymentConfirmEmailHtml({
      displayName,
      packGbp,
      tfcAmount,
      tier,
      sessionId,
      available,
    }),
    emailText: `${title}\n${body}\nOpen: https://tradflow.online${href}`,
  });
}
