# Stripe TFC billing (test mode)

**Canonical webhook:** VPS API only — `POST https://tradflow.online/api/stripe/webhook`  
**Not canonical for TFC wallet credit:** Supabase Edge `stripe-tradeflow-webhook` (subscription/billing prefs legacy path).

## Stripe Dashboard setup (test mode)

1. **Developers → API keys:** use `sk_test_…` / `pk_test_…` only on VPS (`.env.production`). Never `sk_live_` until legal review.
2. **Developers → Webhooks → Add endpoint:**
   - URL: `https://tradflow.online/api/stripe/webhook`
   - Events: `checkout.session.completed` (TFC packs)
   - Copy signing secret into VPS env: `STRIPE_WEBHOOK_SECRET`. `STRIPE_TFC_WEBHOOK_SECRET` is an optional alias for the same endpoint, not a second required secret.
3. **Disable or remove** any second endpoint pointing at Supabase Edge for TFC pack checkout, to avoid double delivery.

## TFC pack checkout

**Rate:** £1 = 100 TFC.

| Pack GBP | TFC credited | Tier unlock |
|----------|--------------|-------------|
| £10 | 1,000 | — |
| £20 | 2,000 | — |
| £49 | 4,900 | Starter (10% fee) |
| £99 | 9,900 | Pro (7.5% fee) |
| £299 | 29,900 | Elite (5% fee) |

Journey fee: `max(500, amount_gbp × rate × 100)` TFC + FIRE buffer **+500** TFC required. Demo trial: 1,000 Demo TFC (separate column, not withdrawable).

- UI: Captain Ignition wallet → pack buttons → `POST /api/tfc/checkout` → Stripe Checkout (test).
- Quote: `GET /api/tfc/quote?amount_gbp=50&tier=starter`
- Metadata on session: `type=tfc_pack`, `user_id`, `tfc_amount`, `pack_gbp`, `tier`.
- Success URL: `https://tradflow.online/app/payment-confirm?session_id={CHECKOUT_SESSION_ID}` (confirmation page — not Trade Journey).
- Cancel URL: `https://tradflow.online/app/payment-confirm?cancelled=1`
- After credit: mailbox row + optional Resend email (`RESEND_API_KEY`).
- **Checkout URL delivery:** always one unbroken line (Stripe Checkout fragments break if spaces/newlines are inserted). Prefer a markdown link: `[Pay £49 Starter (test)](https://checkout.stripe.com/…)` with no line wrap inside the URL.

## Webhook behaviour (VPS)

| Step | Behaviour |
|------|-----------|
| Verify signature | `Stripe-Signature` header + `STRIPE_WEBHOOK_SECRET` |
| Event | `checkout.session.completed` with TFC metadata |
| Credit | RPC `credit_tfc_purchase` |
| Idempotency key | `stripe:<event.id>` on `tfc_ledger.idempotency_key` |
| Replay | Second delivery → HTTP 200 `{ ok: true, duplicate: true }` — no double credit |

## Owner test card flow (test mode)

1. Sign in on https://tradflow.online/app/login (member session).
2. Open Trade Journey / Captain Ignition (`/app/trade-journey`).
3. Buy **£49 Starter** pack (4,900 TFC) → Stripe test card `4242 4242 4242 4242`, any future expiry, any CVC.
4. After redirect, confirm:
   - `GET /api/tfc/wallet` → `available` increased once
   - `GET /api/uprm/desk` → `tfc.available_tfc` matches wallet
   - Supabase `tfc_ledger` → one `purchase` row; replay same webhook in Dashboard → still one credit

## Local proof script (no card UI)

```bash
node server/scripts/tradeflow-tfc-proof.mjs
```

Requires `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and optionally `STRIPE_WEBHOOK_SECRET` for signed replay test.

## Edge function deprecation

`supabase/functions/stripe-tradeflow-webhook` handles **subscription** checkout metadata (`plan`, `billing_prefs`). It does **not** call `credit_tfc_purchase`. Keep it only if Stripe subscription webhooks still target Supabase; otherwise disable that endpoint in Stripe and use VPS routes for all TradFlow billing events you still need.