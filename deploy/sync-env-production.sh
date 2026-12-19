#!/usr/bin/env bash
# Push .env public + server keys to VPS .env.production (no DB password). No values echoed.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
[[ -f .env ]] || exit 1
set -a
# shellcheck disable=SC1091
source .env
set +a
: "${VPS_HOST:?}"
: "${VPS_USER:?}"
VPS_SSH_PORT="${VPS_SSH_PORT:-22}"
VPS_DEPLOY_PATH="${VPS_DEPLOY_PATH:-/var/www/tradflow}"
SSH_BASE=(ssh -p "$VPS_SSH_PORT" -o StrictHostKeyChecking=accept-new)
if [[ -n "${VPS_SSH_KEY_PATH:-}" && -f "$VPS_SSH_KEY_PATH" ]]; then
  SSH_BASE+=( -i "$VPS_SSH_KEY_PATH" )
elif command -v sshpass >/dev/null && [[ -n "${VPS_INITIAL_PASSWORD:-}" ]]; then
  export SSHPASS="$VPS_INITIAL_PASSWORD"
  SSH_BASE=(sshpass -e ssh -p "$VPS_SSH_PORT" -o PreferredAuthentications=password -o PubkeyAuthentication=no -o StrictHostKeyChecking=accept-new)
fi
TMP_ENV="$(mktemp)"
grep -E '^(EXPO_PUBLIC_|NEXT_PUBLIC_|SUPABASE_|GOOGLE_|STRIPE_|REDIS_|TRADEFLOW_|NODE_ENV=)' .env | grep -v '^SUPABASE_DB_PASSWORD=' > "$TMP_ENV" || true
if ! grep -q '^NEXT_PUBLIC_SUPABASE_URL=' "$TMP_ENV"; then
  u="$(grep '^EXPO_PUBLIC_SUPABASE_URL=' .env | head -1 | cut -d= -f2-)"
  [[ -n "$u" ]] && echo "NEXT_PUBLIC_SUPABASE_URL=$u" >> "$TMP_ENV"
fi
if ! grep -q '^NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=' "$TMP_ENV"; then
  k="$(grep '^NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=' .env | head -1 | cut -d= -f2-)"
  [[ -n "$k" ]] && echo "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$k" >> "$TMP_ENV"
fi
echo "NODE_ENV=production" >> "$TMP_ENV"
"${SSH_BASE[@]}" "${VPS_USER}@${VPS_HOST}" "cat > '$VPS_DEPLOY_PATH/.env.production'" < "$TMP_ENV"
rm -f "$TMP_ENV"
"${SSH_BASE[@]}" "${VPS_USER}@${VPS_HOST}" bash -s <<REMOTE
set -euo pipefail
cd '$VPS_DEPLOY_PATH'
set -a
source .env.production
set +a
pm2 restart tradeflow-web tradeflow-api --update-env
REMOTE
echo "vps_env_sync_ok"