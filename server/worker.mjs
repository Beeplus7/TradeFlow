/**
 * TradeFlow worker — heartbeat + scheduled Admin Command OS monitor checks.
 */
import { adminRunMonitor } from './adminCommand.mjs';
import { backupAgeStatus, newerProofAt, readBackupProof } from './backupProof.mjs';
import { runDueAssessmentScans } from './gateScan.mjs';

const INTERVAL_MS = 60_000;
const MONITOR_EVERY_MS = 5 * 60_000;
let lastMonitor = 0;

console.log(
  `tradeflow-worker idle · redis=${process.env.REDIS_URL || 'unset'} · prefix=${process.env.REDIS_PREFIX || 'tradeflow:'}`,
);

const tick = async () => {
  console.log(`tradeflow-worker heartbeat ${new Date().toISOString()}`);
  const fileProof = readBackupProof();
  const proofAt = newerProofAt(fileProof?.proof_at || null, process.env.TRADEFLOW_GATE_BACKUP_PROOF_AT?.trim() || null);
  const age = backupAgeStatus(proofAt);
  console.log(`tradeflow-worker backup_age_hours=${age.backup_age_hours ?? 'none'} backup_age_alert=${age.backup_age_alert}`);
  try {
    const scans = await runDueAssessmentScans();
    console.log(`tradeflow-worker assessment_scans=${scans.scanned ?? 0}`);
  } catch (err) {
    console.log(`tradeflow-worker assessment_scan_error ${err instanceof Error ? err.message : 'failed'}`);
  }
  if (Date.now() - lastMonitor < MONITOR_EVERY_MS) return;
  lastMonitor = Date.now();
  try {
    const result = await adminRunMonitor({
      email: 'monitor@tradflow.online',
      mode: 'captain',
    });
    const open = (result.alerts || []).filter((a) => !a.acked).length;
    console.log(`tradeflow-worker monitor ok=${Boolean(result.ok)} open_alerts=${open}`);
  } catch (err) {
    console.log(`tradeflow-worker monitor_error ${err instanceof Error ? err.message : 'failed'}`);
  }
};

void tick();
setInterval(() => {
  void tick();
}, INTERVAL_MS);

process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
