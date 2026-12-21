# Monitoring (owner setup — agent does not register accounts)

## UptimeRobot (recommended)

Create a free account at [uptimerobot.com](https://uptimerobot.com/sign-up). Add **HTTP(s)** monitors:

| Name | URL | Interval | Alert |
|------|-----|----------|--------|
| tradflow-healthz | `https://tradflow.online/healthz` | 5 min | Email / SMS |
| tradflow-api-health | `https://tradflow.online/api/health` | 5 min | Email |
| tradflow-api-readiness | `https://tradflow.online/api/readiness` | 15 min | Email |

### Readiness keyword check (optional)

- Monitor type: **Keyword**
- URL: `https://tradflow.online/api/readiness`
- Keyword must exist: `"captain_schema":"READY"` (or `"captain_schema": "READY"` depending on formatter)
- Keyword must **not** exist for go-live: `"production_complete":true` until security + backup gates are PASS

## Sentry (optional)

Wiring is in-repo and **disabled** when env is empty.

| Env | Surface |
|-----|---------|
| `SENTRY_DSN` | Node API (`server/sentry.mjs`) |
| `EXPO_PUBLIC_SENTRY_DSN` | Expo web app (`src/lib/monitoring/sentry.ts`) |

Owner: create project at [sentry.io](https://sentry.io/signup), copy DSN into VPS `.env.production` and local `.env`, redeploy API + web. **Do not commit DSN values.**

Until registered: **no PASS** for Sentry — monitors are **READY NOT REGISTERED**.

## PM2 / VPS

After SSH deploy, spot-check:

```bash
pm2 list
curl -sS http://127.0.0.1:3030/healthz
curl -sS http://127.0.0.1:4100/api/health
```

## Security note

Never paste VPS passwords or API secrets into chat or git. Use SSH keys (`VPS_SSH_KEY_PATH`) and GitHub Actions secrets for CI.