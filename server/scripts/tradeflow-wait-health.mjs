#!/usr/bin/env node
/**
 * Wait until web /healthz and API /api/health return 200 and the expected commit.
 * Exit 1 on timeout. Never prints secrets.
 *
 *   node server/scripts/tradeflow-wait-health.mjs --commit abc1234
 *   node server/scripts/tradeflow-wait-health.mjs --web http://127.0.0.1:3030 --api http://127.0.0.1:4100 --commit abc1234 --tries 30 --delay-ms 2000
 */
const args = process.argv.slice(2);
function flag(name, fallback) {
  const i = args.indexOf(name);
  if (i >= 0 && args[i + 1]) return args[i + 1];
  return fallback;
}

const webBase = flag('--web', 'http://127.0.0.1:3030').replace(/\/$/, '');
const apiBase = flag('--api', 'http://127.0.0.1:4100').replace(/\/$/, '');
const expected = String(flag('--commit', '')).trim();
const tries = Number(flag('--tries', '30'));
const delayMs = Number(flag('--delay-ms', '2000'));

if (!expected) {
  console.error(JSON.stringify({ ok: false, error: 'commit_required' }));
  process.exit(1);
}

async function probe(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { body = null; }
    return { status: res.status, commit: body?.commit || null };
  } catch (err) {
    return { status: 0, commit: null, error: err instanceof Error ? err.message : 'fetch_failed' };
  }
}

function matches(probeResult) {
  return probeResult.status === 200 && String(probeResult.commit || '') === expected;
}

let last = null;
for (let attempt = 1; attempt <= tries; attempt += 1) {
  const web = await probe(`${webBase}/healthz`);
  const api = await probe(`${apiBase}/api/health`);
  last = { attempt, web, api };
  if (matches(web) && matches(api)) {
    console.log(JSON.stringify({ ok: true, attempt, commit: expected }));
    process.exit(0);
  }
  if (attempt < tries) await new Promise((r) => setTimeout(r, delayMs));
}

console.error(JSON.stringify({
  ok: false,
  error: 'health_wait_timeout',
  expected,
  last,
}));
process.exit(1);
