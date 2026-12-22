#!/usr/bin/env node
/**
 * Owner-run health check. Prints status fields only. Never prints env values.
 * Usage: node server/scripts/tradeflow-health-check.mjs [baseUrl]
 */
const base = (process.argv[2] || process.env.TRADEFLOW_BASE_URL || 'https://tradflow.online').replace(/\/$/, '');

const paths = ['/healthz', '/api/health', '/api/readiness'];
let failed = 0;

for (const path of paths) {
  const url = `${base}${path}`;
  try {
    const res = await fetch(url);
    const text = await res.text();
    const secret = /sk_live|sk_test|whsec_|service_role|SUPABASE_SERVICE_ROLE|BEGIN [A-Z ]*PRIVATE/.test(text);
    let summary = `${path} ${res.status}`;
    try {
      const body = JSON.parse(text);
      const gates = body.gates || {};
      summary += ` ok=${body.ok === true} version=${body.version || '-'} commit=${body.commit || '-'} supabase=${body.supabase || '-'} time=${body.timestamp || body.scanned_at || '-'}`;
      if (gates.production_complete != null) {
        summary += ` production_complete=${gates.production_complete} blocked=${(gates.blocked_gates || []).join(',') || '-'} backup_age_alert=${gates.backup_age_alert}`;
      }
    } catch {
      summary += ' unparsed';
    }
    if (secret) {
      summary += ' SECRET_LEAK';
      failed += 1;
    }
    if (res.status !== 200) failed += 1;
    console.log(summary);
  } catch (err) {
    failed += 1;
    console.log(`${path} ERROR ${err instanceof Error ? err.message : 'fetch_failed'}`);
  }
}

process.exit(failed === 0 ? 0 : 1);
