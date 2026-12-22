import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function backupDir() {
  return process.env.TRADEFLOW_BACKUP_DIR || path.join(root, 'backups');
}

export function backupProofPath() {
  return process.env.TRADEFLOW_BACKUP_PROOF_FILE || path.join(backupDir(), 'latest-proof.json');
}

export function backupLogPath() {
  return path.join(backupDir(), 'backup-log.jsonl');
}

/** Hours since proof. Alert when older than 24h. No secrets. */
export function backupAgeStatus(proofAt, now = Date.now()) {
  if (!proofAt) return { backup_age_hours: null, backup_age_alert: true };
  const at = Date.parse(proofAt);
  if (!Number.isFinite(at)) return { backup_age_hours: null, backup_age_alert: true };
  const hours = (now - at) / 36e5;
  return {
    backup_age_hours: Math.round(hours),
    backup_age_alert: hours > 24,
  };
}

export function readBackupProof() {
  try {
    const saved = JSON.parse(fs.readFileSync(backupProofPath(), 'utf8'));
    if (saved && saved.ok === true && saved.proof_at) {
      return {
        ok: true,
        proof_at: String(saved.proof_at),
        dump_name: saved.dump_name ? String(saved.dump_name) : null,
        method: saved.method ? String(saved.method) : null,
      };
    }
  } catch {
    /* missing or unreadable proof is not a crash */
  }
  return null;
}

export function newerProofAt(fileAt, envAt) {
  const fileMs = fileAt ? Date.parse(fileAt) : NaN;
  const envMs = envAt ? Date.parse(envAt) : NaN;
  if (Number.isFinite(fileMs) && Number.isFinite(envMs)) return fileMs >= envMs ? fileAt : envAt;
  if (Number.isFinite(fileMs)) return fileAt;
  if (Number.isFinite(envMs)) return envAt;
  return null;
}

export function appendBackupLog(entry) {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const line = JSON.stringify({
    at: new Date().toISOString(),
    ok: Boolean(entry.ok),
    error: entry.error || null,
    dump_name: entry.dump_name || null,
  });
  fs.appendFileSync(backupLogPath(), `${line}\n`);
}
