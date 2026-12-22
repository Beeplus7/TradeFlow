# Google sign-in production prep

Status: testing audience. Publishing the consent screen is BLOCKED-OWNER. Do not change the Google Cloud project from this repo.

Project ref already used by Supabase: `wexjbubhgeldxmnkqvrb`.

## Pages Google asks for

- Privacy policy: `https://tradflow.online/privacy`
- Terms of service: `https://tradflow.online/terms`
- Application home: `https://tradflow.online`
- Authorised domain: `tradflow.online`

## Scopes

Non-sensitive sign-in only:

- `openid`
- `https://www.googleapis.com/auth/userinfo.email`
- `https://www.googleapis.com/auth/userinfo.profile`

No Gmail, Drive, or calendar scopes.

## Redirect URIs

On the OAuth client (Web application), the redirect URI must match Supabase Auth:

- `https://wexjbubhgeldxmnkqvrb.supabase.co/auth/v1/callback`

Confirm that exact value in Supabase → Authentication → Google. Do not add a second production client until that value matches.

## Google Cloud steps the owner runs

1. Open Google Cloud → APIs & Services → OAuth consent screen.
2. User type: External. App name: TradeFlow. Support email: the owner Google account.
3. App domain `tradflow.online`. Privacy policy `https://tradflow.online/privacy`. Terms `https://tradflow.online/terms`.
4. Scopes: openid, email, profile only. Save.
5. Audience: Testing. Add each real tester under Test users. Google caps a testing app at 100 test users. Anyone not on that list cannot sign in with Google.
6. APIs & Services → Credentials → the Web client. Authorised redirect URI: the Supabase callback above. Authorised JavaScript origin: `https://tradflow.online`.
7. Supabase → Authentication → Google: paste the client ID and client secret there. Do not commit the secret.
8. When testers pass, set Publishing status to In production and submit verification if Google asks. That click is the owner’s. Leave `TRADEFLOW_GATE_OAUTH` as `testing` until Google shows Production.

## What stays blocked

- Switching the consent screen to Production.
- Creating or pasting a new client secret.
- Turning on live exchange or Stripe live mode. Those are separate gates.
