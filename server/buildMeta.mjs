import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pkg = require('../package.json');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readCommit() {
  const file = path.join(root, 'server', 'build-info.json');
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved.commit) return String(saved.commit).slice(0, 40);
  } catch {
    /* generated at deploy when git is absent on the VPS */
  }
  const fromEnv = process.env.TRADEFLOW_GIT_SHA;
  if (fromEnv) return String(fromEnv).trim().slice(0, 40);
  try {
    return execSync('git rev-parse --short HEAD', {
      cwd: root,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

/** Public health fields. Never include env values or secrets. */
export function serviceMeta(service) {
  return {
    ok: true,
    service,
    version: pkg.version || null,
    commit: readCommit(),
    timestamp: new Date().toISOString(),
  };
}
