/**
 * Optional transactional email.
 * Prefers RESEND_API_KEY; otherwise logs skip (no secrets printed).
 */

function fromAddress() {
  return (
    process.env.TRADEFLOW_MAIL_FROM?.trim() ||
    process.env.RESEND_FROM?.trim() ||
    'TradFlow <noreply@tradflow.online>'
  );
}

export function mailConfigured() {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

/**
 * @param {{ to: string, subject: string, html: string, text?: string }} msg
 */
export async function sendMemberEmail(msg) {
  const to = String(msg.to || '').trim();
  const subject = String(msg.subject || '').trim();
  if (!to || !subject) {
    return { ok: false, error: 'missing_to_or_subject', status: 'failed' };
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      error: 'resend_not_configured',
      status: 'skipped',
      note: 'Set RESEND_API_KEY + TRADEFLOW_MAIL_FROM to enable payment emails',
    };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress(),
        to: [to],
        subject,
        html: msg.html,
        text: msg.text || undefined,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        error: body?.message || `resend_http_${res.status}`,
        status: 'failed',
      };
    }
    return { ok: true, status: 'sent', id: body.id || null };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'mail_send_failed',
      status: 'failed',
    };
  }
}

export function paymentConfirmEmailHtml({
  displayName,
  packGbp,
  tfcAmount,
  tier,
  sessionId,
  available,
}) {
  const name = displayName || 'Captain';
  const tierLine = tier ? `Tier unlocked: <strong>${tier}</strong><br/>` : '';
  return `<!doctype html>
<html><body style="font-family:system-ui,sans-serif;background:#0B1C2E;color:#F5F0E6;padding:24px">
  <div style="max-width:520px;margin:0 auto;border:1px solid #D4AF37;border-radius:16px;padding:24px;background:#12263A">
    <p style="color:#D4AF37;letter-spacing:.2em;font-size:12px;font-weight:800">TRADEFLOW · PAYMENT CONFIRMED</p>
    <h1 style="font-size:22px;margin:8px 0 16px">Payment received, ${name}</h1>
    <p style="line-height:1.5;color:#C9C2B4">Your Stripe <strong>test</strong> pack purchase cleared.</p>
    <ul style="line-height:1.7;color:#F5F0E6">
      <li>Pack: £${packGbp}</li>
      <li>Credited: <strong>${Number(tfcAmount).toLocaleString()} TFC</strong></li>
      <li>${tierLine}Wallet available: <strong>${Number(available).toLocaleString()} TFC</strong></li>
      <li>Rate: £1 = 100 TFC</li>
    </ul>
    <p style="margin-top:20px"><a href="https://tradflow.online/app/payment-confirm?session_id=${encodeURIComponent(sessionId)}" style="color:#0B1C2E;background:#D4AF37;padding:10px 16px;border-radius:999px;text-decoration:none;font-weight:800">View confirmation</a></p>
    <p style="margin-top:24px;font-size:12px;color:#8A8478">Mailbox: https://tradflow.online/app/mailbox</p>
  </div>
</body></html>`;
}
