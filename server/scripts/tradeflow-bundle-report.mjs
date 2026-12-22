#!/usr/bin/env node
/**
 * Bundle size report for the Expo web export. No secrets.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const webDir = path.join(root, 'dist', '_expo', 'static', 'js', 'web');
const outPath = path.join(root, 'docs', 'evidence', 'bundle-report.json');

function gzipBytes(buf) {
  return zlib.gzipSync(buf).length;
}

function modulesOf(text) {
  const parts = text.split(/\n__d\(/);
  const mods = [];
  for (let i = 0; i < parts.length; i += 1) {
    const chunk = i === 0 ? parts[i] : `__d(${parts[i]}`;
    if (!chunk.includes('__d(') && i === 0) continue;
    const bytes = Buffer.byteLength(chunk);
    let label = 'metro-module';
    const named = chunk.match(/((?:node_modules\/)?(?:@?[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.(?:tsx?|jsx?|mjs)|(?:\.\/)?_layout\.tsx|react-dom-client\.production\.js|react\.production\.js)/);
    if (chunk.includes('CAPTAIN IGNITION') || chunk.includes('Trade Journey')) label = 'trade-journey-screen';
    else if (chunk.includes('CaptainIgnitionFrame')) label = 'CaptainIgnitionFrame';
    else if (named) label = named[1];
    else if (chunk.includes('react-dom')) label = 'react-dom';
    else if (chunk.includes('react-native-web')) label = 'react-native-web';
    else if (chunk.includes('expo-router')) label = 'expo-router';
    else if (chunk.includes('@supabase')) label = 'supabase-js';
    mods.push({ label, bytes });
  }
  mods.sort((a, b) => b.bytes - a.bytes);
  return mods;
}

if (!fs.existsSync(webDir)) {
  console.error(JSON.stringify({ ok: false, error: 'dist_missing' }));
  process.exit(1);
}

const files = fs.readdirSync(webDir).filter((name) => name.endsWith('.js'));
const report = { generated_at: new Date().toISOString(), files: {}, first_load: null };

for (const name of files) {
  const buf = fs.readFileSync(path.join(webDir, name));
  const text = buf.toString('utf8');
  const mods = modulesOf(text);
  report.files[name] = {
    bytes: buf.length,
    gzip_bytes: gzipBytes(buf),
    module_count: mods.length,
    top10: mods.slice(0, 10),
  };
}

const entry = files.find((n) => n.startsWith('entry-'));
const common = files.find((n) => n.startsWith('__common-'));
const runtime = files.find((n) => n.startsWith('__expo-metro-runtime-'));
const journey = files.find((n) => n.startsWith('trade-journey-'));
const captainFile = path.join(root, 'dist', 'artifacts', 'tradeflow-captain-ignition', 'assets', 'index.js');
let captain = null;
if (fs.existsSync(captainFile)) {
  const buf = fs.readFileSync(captainFile);
  captain = { name: 'artifacts/tradeflow-captain-ignition/assets/index.js', bytes: buf.length, gzip_bytes: gzipBytes(buf) };
}

const pick = (name) => (name ? report.files[name] : null);
const parts = [pick(runtime), pick(common), pick(entry), pick(journey), captain].filter(Boolean);
report.first_load = {
  note: 'HTML first scripts plus trade-journey route chunk plus Captain iframe JS. Captain is not inside the trade-journey chunk.',
  runtime: runtime || null,
  common: common || null,
  entry: entry || null,
  trade_journey: journey || null,
  captain,
  raw_bytes: parts.reduce((sum, item) => sum + item.bytes, 0),
  gzip_bytes: parts.reduce((sum, item) => sum + item.gzip_bytes, 0),
  trade_journey_initial_bytes: pick(journey)?.bytes ?? null,
  entry_bytes: pick(entry)?.bytes ?? null,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({
  ok: true,
  report: path.relative(root, outPath),
  entry_bytes: report.first_load.entry_bytes,
  trade_journey_bytes: report.first_load.trade_journey_initial_bytes,
  first_load_raw: report.first_load.raw_bytes,
  first_load_gzip: report.first_load.gzip_bytes,
}, null, 2));
