# Stripe webhook secret trace

Stripe mode on production is test. This note prints no secret values.

## Live TFC credit path

- Endpoint: `POST /api/stripe/webhook` (also `/stripe/webhook`) on the Node API.
- Public URL: `https://tradflow.online/api/stripe/webhook`
- Handler: `handleStripeWebhook` in `server/tfcStripe.mjs`
- Event that credits TFC: `checkout.session.completed` with TFC pack metadata
- Credit RPC: `credit_tfc_purchase`
- Idempotency key: `stripe:<event.id>`
- Duplicate event id: HTTP 200 `{ ok: true, duplicate: true }`, no second credit
- Bad signature: HTTP 400 `{ error: "invalid_signature" }`

## Which secret verifies it

`handleStripeWebhook` reads `STRIPE_WEBHOOK_SECRET`, then falls back to `STRIPE_TFC_WEBHOOK_SECRET`.

Production env has `STRIPE_WEBHOOK_SECRET`. `STRIPE_TFC_WEBHOOK_SECRET` is absent.

`STRIPE_TFC_WEBHOOK_SECRET` is an optional alias for the same Node endpoint. It is not a second live credit endpoint.

## Edge function

`supabase/functions/stripe-tradeflow-webhook` reads Deno `STRIPE_WEBHOOK_SECRET` only. It is not the TFC wallet credit path. See `docs/STRIPE_TFC.md`.

## Env audit

`STRIPE_TFC_WEBHOOK_SECRET` is no longer a required missing name. The audit reports `stripe_webhook_secret_present` from either name, and `stripe_tfc_webhook_secret_alias` as `optional_fallback` when the alias is unset.

No owner secret creation is required while `STRIPE_WEBHOOK_SECRET` stays set.
