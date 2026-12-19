/**
 * VPS-persistent bots + station state (JSON per member email).
 * Mirrors Supabase bots / bot_events / station_sessions until DB is live.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.TRADEFLOW_DATA_DIR || path.join(__dirname, '..', 'data');
const STORE_PATH = path.join(DATA_DIR, 'bots_station.json');

export const BOT_CATALOG = [
  { id: 'eyes', name: 'Eyes Boat', mode: 'paper' },
  { id: 'execution', name: 'Execution', mode: 'paper' },
  { id: 'guardian', name: 'Guardian', mode: 'shield' },
  { id: 'uprm', name: 'UPRM', mode: 'paper' },
  { id: 'simulator', name: 'Simulator', mode: 'paper' },
  { id: 'legacy', name: 'Legacy', mode: 'paper' },
  { id: 'discipline', name: 'Discipline', mode: 'paper' },
  { id: 'journey', name: 'Journey', mode: 'paper' },
];

function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_PATH)) {
    fs.writeFileSync(STORE_PATH, JSON.stringify({ members: {} }, null, 2));
  }
}

function readStore() {
  ensureStore();
  return JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
}

function writeStore(data) {
  ensureStore();
  fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2));
}

function seedMember(email) {
  const bots = {};
  for (const b of BOT_CATALOG) {
    bots[b.id] = {
      bot_key: b.id,
      status: b.id === 'guardian' ? 'armed' : 'ready',
      fired_count: 0,
      last_action_at: null,
      last_action: null,
      pnl_gbp: 0,
      mode: b.mode,
    };
  }
  return {
    station: {
      live: false,
      killed: false,
      kill_switch_at: null,
      go_live_at: null,
      paper_mode: true,
      safety_vault_gbp: 10,
      updated_at: new Date().toISOString(),
    },
    bots,
    events: [],
  };
}

export function getMemberDesk(email) {
  const store = readStore();
  const key = email.toLowerCase();
  if (!store.members[key]) {
    store.members[key] = seedMember(key);
    writeStore(store);
  }
  return store.members[key];
}

function persistMember(email, desk) {
  const store = readStore();
  store.members[email.toLowerCase()] = desk;
  writeStore(store);
}

export function getBotsStatus(email) {
  const desk = getMemberDesk(email);
  return {
    paper_mode: desk.station.paper_mode,
    station: desk.station,
    bots: BOT_CATALOG.map((b) => ({
      ...b,
      ...desk.bots[b.id],
    })),
    recent_events: desk.events.slice(-20).reverse(),
  };
}

export function getStationStatus(email) {
  const desk = getMemberDesk(email);
  return { station: desk.station, paper_mode: true };
}

export function goLive(email) {
  const desk = getMemberDesk(email);
  if (desk.station.killed) {
    return { ok: false, error: 'kill_switch_active', code: 409 };
  }
  desk.station.live = true;
  desk.station.go_live_at = new Date().toISOString();
  desk.station.updated_at = desk.station.go_live_at;
  for (const id of Object.keys(desk.bots)) {
    if (id === 'guardian') {
      desk.bots[id].status = 'armed';
    } else if (desk.bots[id].status === 'paused') {
      desk.bots[id].status = 'ready';
    }
  }
  desk.events.push(eventRow(email, 'station', 'go_live', {}));
  persistMember(email, desk);
  return { ok: true, station: desk.station };
}

export function killSwitch(email) {
  const desk = getMemberDesk(email);
  desk.station.killed = true;
  desk.station.live = false;
  desk.station.kill_switch_at = new Date().toISOString();
  desk.station.updated_at = desk.station.kill_switch_at;
  desk.station.safety_vault_gbp = 10;
  for (const id of Object.keys(desk.bots)) {
    if (id === 'guardian') {
      desk.bots[id].status = 'armed';
    } else {
      desk.bots[id].status = 'paused';
    }
  }
  desk.events.push(
    eventRow(email, 'station', 'kill_switch', { safety_vault_gbp: 10 }),
  );
  persistMember(email, desk);
  return { ok: true, station: desk.station };
}

export function fireBot(email, botId) {
  if (!BOT_CATALOG.some((b) => b.id === botId)) {
    return { ok: false, error: 'unknown_bot', code: 404 };
  }
  const desk = getMemberDesk(email);
  if (desk.station.killed) {
    return { ok: false, error: 'kill_switch_active', code: 409 };
  }
  const bot = desk.bots[botId];
  if (bot.status === 'paused') {
    return { ok: false, error: 'bot_paused', code: 409 };
  }
  bot.fired_count += 1;
  bot.last_action_at = new Date().toISOString();
  bot.last_action = `${botId} fired (paper)`;
  if (desk.station.live || botId === 'guardian' || botId === 'uprm') {
    bot.status = botId === 'guardian' ? 'armed' : 'live';
  }
  const ev = eventRow(email, botId, 'fire', { fired_count: bot.fired_count });
  desk.events.push(ev);
  if (desk.events.length > 500) desk.events = desk.events.slice(-500);
  persistMember(email, desk);
  return { ok: true, bot, event: ev };
}

export function killBot(email, botId) {
  if (!BOT_CATALOG.some((b) => b.id === botId)) {
    return { ok: false, error: 'unknown_bot', code: 404 };
  }
  const desk = getMemberDesk(email);
  if (botId === 'guardian') {
    return { ok: false, error: 'guardian_always_armed', code: 409 };
  }
  const bot = desk.bots[botId];
  bot.status = 'paused';
  bot.last_action_at = new Date().toISOString();
  bot.last_action = `${botId} kill switch`;
  const ev = eventRow(email, botId, 'kill', {});
  desk.events.push(ev);
  persistMember(email, desk);
  return { ok: true, bot, event: ev };
}

function eventRow(email, botKey, action, payload) {
  return {
    id: crypto.randomUUID(),
    member_email: email.toLowerCase(),
    bot_key: botKey,
    action,
    payload,
    created_at: new Date().toISOString(),
  };
}