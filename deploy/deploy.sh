#!/usr/bin/env bash
# TradFlow → VPS isolated deploy (tradflow.online)
# Usage (from repo root, with .env loaded):
#   bash deploy/deploy.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

: "${VPS_HOST:?VPS_HOST required}"
: "${VPS_USER:?VPS_USER required}"
: "${VPS_DEPLOY_PATH:=/var/www/tradeflow}"
VPS_SSH_PORT="${VPS_SSH_PORT:-22}"

SSH_BASE=(ssh -p "$VPS_SSH_PORT" -o StrictHostKeyChecking=accept-new)
RSYNC_SSH="ssh -p $VPS_SSH_PORT -o StrictHostKeyChecking=accept-new"

if [[ -n "${VPS_SSH_KEY_PATH:-}" && -f "$VPS_SSH_KEY_PATH" ]]; then
  SSH_BASE+=( -i "$VPS_SSH_KEY_PATH" )
  RSYNC_SSH="ssh -p $VPS_SSH_PORT -i $VPS_SSH_KEY_PATH -o StrictHostKeyChecking=accept-new"
elif [[ -n "${TRADEFLOW_DEPLOY_ALLOW_PASSWORD:-}" && "${TRADEFLOW_DEPLOY_ALLOW_PASSWORD}" == "1" ]] \
  && command -v sshpass >/dev/null && [[ -n "${VPS_INITIAL_PASSWORD:-}" ]]; then
  echo "WARN: password SSH only because TRADEFLOW_DEPLOY_ALLOW_PASSWORD=1" >&2
  export SSHPASS="$VPS_INITIAL_PASSWORD"
  SSH_BASE=(sshpass -e ssh -p "$VPS_SSH_PORT" -o PreferredAuthentications=password -o PubkeyAuthentication=no -o StrictHostKeyChecking=accept-new)
  RSYNC_SSH="sshpass -e ssh -p $VPS_SSH_PORT -o PreferredAuthentications=password -o PubkeyAuthentication=no -o StrictHostKeyChecking=accept-new"
else
  echo "BLOCKED: production deploy requires VPS_SSH_KEY_PATH pointing to an existing private key file." >&2
  echo "  Host: ${VPS_USER}@${VPS_HOST} port ${VPS_SSH_PORT}" >&2
  echo "  Set VPS_SSH_KEY_PATH in .env and install the matching public key in the VPS authorized_keys." >&2
  echo "  Password fallback is disabled (set TRADEFLOW_DEPLOY_ALLOW_PASSWORD=1 only for one-off recovery)." >&2
  exit 2
fi

echo "==> Build trading station (TIKCAST-style floater)"
npm run build:station

echo "==> Build Captain Ignition + TFC wallet"
npm run build:captain-ignition

echo "==> Build Admin Command OS"
npm run build:admin-command-os

echo "==> Build UPRM dashboard (main home)"
npm run build:uprm-dashboard

echo "==> Export web"
npm run export:web

COMMIT="$(git rev-parse --short HEAD)"
BUILT_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
printf '{"commit":"%s","built_at":"%s"}\n' "$COMMIT" "$BUILT_AT" > server/build-info.json
echo "==> Build info commit ${COMMIT}"

echo "==> Ensure remote dirs"
"${SSH_BASE[@]}" "${VPS_USER}@${VPS_HOST}" "mkdir -p '$VPS_DEPLOY_PATH' /var/log/tradeflow /etc/nginx/sites-available"

echo "==> Sync code (no node_modules / .git / .env)"
rsync -az --delete \
  --exclude node_modules \
  --exclude .git \
  --exclude .expo \
  --exclude .env \
  --exclude .env.* \
  --exclude '!.env.example' \
  --exclude data/ \
  --exclude backups/ \
  -e "$RSYNC_SSH" \
  "$ROOT/" "${VPS_USER}@${VPS_HOST}:${VPS_DEPLOY_PATH}/"

echo "==> Upload production env (public + server keys needed at runtime)"
# Build a production env without local-only noise
TMP_ENV="$(mktemp)"
grep -E '^(EXPO_PUBLIC_|NEXT_PUBLIC_|SUPABASE_|GOOGLE_|STRIPE_|REDIS_|RESEND_|TRADEFLOW_|NODE_ENV=)' .env | grep -v '^SUPABASE_DB_PASSWORD=' > "$TMP_ENV" || true
if ! grep -q '^NEXT_PUBLIC_SUPABASE_URL=' "$TMP_ENV"; then
  u="$(grep '^EXPO_PUBLIC_SUPABASE_URL=' .env | head -1 | cut -d= -f2-)"
  if [[ -n "$u" ]]; then echo "NEXT_PUBLIC_SUPABASE_URL=$u" >> "$TMP_ENV"; fi
fi
if ! grep -q '^NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=' "$TMP_ENV"; then
  k="$(grep '^EXPO_PUBLIC_SUPABASE_ANON_KEY=' .env | head -1 | cut -d= -f2-)"
  if [[ -z "$k" ]]; then k="$(grep '^SUPABASE_PUBLISHABLE_KEY=' .env | head -1 | cut -d= -f2-)"; fi
  if [[ -n "$k" ]]; then echo "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$k" >> "$TMP_ENV"; fi
fi
echo "NODE_ENV=production" >> "$TMP_ENV"
# Preserve VPS-only gate proof lines if local .env omitted them (rsync --delete
# already wiped historic .env.production.bak* — never rely on those alone).
REMOTE_GATES="$("${SSH_BASE[@]}" "${VPS_USER}@${VPS_HOST}" \
  "grep -E '^TRADEFLOW_GATE_' '$VPS_DEPLOY_PATH/.env.production' 2>/dev/null || true" || true)"
if [[ -n "$REMOTE_GATES" ]]; then
  while IFS= read -r line; do
    [[ -z "$line" ]] && continue
    key="${line%%=*}"
    if ! grep -q "^${key}=" "$TMP_ENV"; then
      echo "$line" >> "$TMP_ENV"
    fi
  done <<< "$REMOTE_GATES"
fi
"${SSH_BASE[@]}" "${VPS_USER}@${VPS_HOST}" \
  "cp -a '$VPS_DEPLOY_PATH/.env.production' '$VPS_DEPLOY_PATH/.env.production.bak-pre-deploy-\$(date -u +%Y%m%d-%H%M%S)' 2>/dev/null || true; cat > '$VPS_DEPLOY_PATH/.env.production'" < "$TMP_ENV"
rm -f "$TMP_ENV"

echo "==> Install + restart PM2"
"${SSH_BASE[@]}" "${VPS_USER}@${VPS_HOST}" bash -s <<REMOTE
set -euo pipefail
cd '$VPS_DEPLOY_PATH'
# Prefer production install; export already shipped in dist/
npm ci --omit=dev || npm install --omit=dev
cp -f deploy/nginx/tradeflow.conf /etc/nginx/sites-available/tradeflow
ln -sfn /etc/nginx/sites-available/tradeflow /etc/nginx/sites-enabled/tradeflow
nginx -t
systemctl reload nginx
pm2 delete tradeflow-web tradeflow-api tradeflow-worker 2>/dev/null || true
# Load public env for PM2 children
set -a
source .env.production
set +a
pm2 start deploy/ecosystem.config.cjs
pm2 save
node server/scripts/tradeflow-wait-health.mjs --commit '$COMMIT' --tries 30 --delay-ms 2000
echo 'Local probes OK'
REMOTE

echo "==> Done. Point DNS A tradflow.online → $VPS_HOST then:"
echo "    ssh ${VPS_USER}@${VPS_HOST} 'certbot --nginx -d tradflow.online --non-interactive --agree-tos -m ops@tradflow.online --redirect || true'"
