import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureAuthUser, upsertProfileForUser } from './supabaseAdmin.mjs';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.TRADEFLOW_DATA_DIR || path.join(__dirname, '..', 'data');
const STORE_PATH = path.join(DATA_DIR, 'members.json');

const SALT = process.env.TRADEFLOW_MEMBER_SALT || 'tradflow-member-v1';

/** missing | default | set. Never returns the salt value. */
export function memberSaltState() {
  const raw = process.env.TRADEFLOW_MEMBER_SALT;
  if (!raw || !String(raw).trim()) return 'missing';
  if (String(raw) === SALT && String(raw) === 'tradflow-member-v1') return 'default';
  return 'set';
}

function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    fs.writeFileSync(STORE_PATH, JSON.stringify({ users: {} }, null, 2));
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

function hashPassword(password, email) {
  return crypto.scryptSync(password, `${SALT}:${email.toLowerCase()}`, 64).toString('base64url');
}

function memberSecret(email) {
  return `${process.env.TRADEFLOW_CAPTAIN_PASSWORD || 'tradflow'}:${email.toLowerCase()}`;
}

export function ensureMemberRecordForSupabaseUser(supabaseUser) {
  const email = String(supabaseUser.email || '').trim().toLowerCase();
  if (!email) return { ok: false, error: 'email_missing' };
  const store = readStore();
  let user = store.users[email];
  if (!user) {
    const displayName =
      supabaseUser.user_metadata?.full_name ||
      supabaseUser.user_metadata?.display_name ||
      email.split('@')[0];
    user = {
      email,
      passwordHash: hashPassword(crypto.randomBytes(32).toString('hex'), email),
      displayName,
      onboardingComplete: false,
      createdAt: new Date().toISOString(),
      supabaseUserId: supabaseUser.id,
    };
    store.users[email] = user;
    writeStore(store);
  } else if (!user.supabaseUserId) {
    user.supabaseUserId = supabaseUser.id;
    store.users[email] = user;
    writeStore(store);
  }
  return { ok: true, email, user };
}

export function issueMemberToken(email) {
  const payload = Buffer.from(
    JSON.stringify({
      exp: Date.now() + 24 * 60 * 60 * 1000,
      role: 'member',
      email: email.toLowerCase(),
    }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', memberSecret(email))
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyMemberToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  let body;
  try {
    body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (body.role !== 'member' || !body.email || Date.now() >= body.exp) return null;
  const expected = crypto
    .createHmac('sha256', memberSecret(body.email))
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return body.email;
}

export function registerMember(email, password, displayName) {
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes('@')) {
    return { ok: false, error: 'invalid_email' };
  }
  if (!password || password.length < 8) {
    return { ok: false, error: 'password_too_short' };
  }
  const store = readStore();
  if (store.users[normalized]) {
    return { ok: false, error: 'already_registered' };
  }
  store.users[normalized] = {
    email: normalized,
    passwordHash: hashPassword(password, normalized),
    displayName: displayName || normalized.split('@')[0],
    onboardingComplete: false,
    createdAt: new Date().toISOString(),
    supabaseUserId: null,
  };
  writeStore(store);
  return { ok: true, token: issueMemberToken(normalized) };
}

export function setMemberPassword(email, password) {
  const normalized = email.trim().toLowerCase();
  if (!password || password.length < 8) {
    return { ok: false, error: 'password_too_short' };
  }
  const store = readStore();
  const user = store.users[normalized];
  if (!user) return { ok: false, error: 'not_found' };
  user.passwordHash = hashPassword(password, normalized);
  user.updatedAt = new Date().toISOString();
  store.users[normalized] = user;
  writeStore(store);
  return { ok: true };
}

export function changeMemberPassword(email, currentPassword, nextPassword) {
  const check = loginMember(email, currentPassword);
  if (!check.ok) return { ok: false, error: 'invalid_credentials' };
  return setMemberPassword(email, nextPassword);
}

export function loginMember(email, password) {
  const normalized = email.trim().toLowerCase();
  const store = readStore();
  const user = store.users[normalized];
  if (!user) {
    return { ok: false, error: 'invalid_credentials' };
  }
  const hash = hashPassword(password, normalized);
  const a = Buffer.from(hash);
  const b = Buffer.from(user.passwordHash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'invalid_credentials' };
  }
  return { ok: true, token: issueMemberToken(normalized) };
}

export function upsertMemberFromEnv() {
  const email = process.env.TRADEFLOW_MEMBER_EMAIL?.trim().toLowerCase();
  const password = process.env.TRADEFLOW_MEMBER_PASSWORD;
  if (!email || !password) return;
  const store = readStore();
  store.users[email] = {
    email,
    passwordHash: hashPassword(password, email),
    displayName: process.env.TRADEFLOW_MEMBER_NAME || email.split('@')[0],
    onboardingComplete: false,
    createdAt: store.users[email]?.createdAt || new Date().toISOString(),
    supabaseUserId: store.users[email]?.supabaseUserId ?? null,
  };
  writeStore(store);
}

export async function bootstrapMembers() {
  upsertMemberFromEnv();
  const email = process.env.TRADEFLOW_MEMBER_EMAIL?.trim().toLowerCase();
  const password = process.env.TRADEFLOW_MEMBER_PASSWORD;
  if (email && password) {
    await linkMemberSupabase(email, password);
  }
}

export function getMemberSupabaseUserId(email) {
  const user = getMemberProfile(email);
  return user?.supabaseUserId ?? null;
}

export async function linkMemberSupabase(email, password) {
  const normalized = email.trim().toLowerCase();
  const user = getMemberProfile(normalized);
  if (!user) return { ok: false, error: 'not_found' };
  if (user.supabaseUserId) return { ok: true, userId: user.supabaseUserId };

  const result = await ensureAuthUser(normalized, password, {
    display_name: user.displayName,
    onboarding_complete: Boolean(user.onboardingComplete),
    risk_profile: user.riskProfile ?? null,
    risk_pct: user.riskPct ?? null,
  });
  if (!result.ok || !result.userId) return result;

  const store = readStore();
  store.users[normalized].supabaseUserId = result.userId;
  writeStore(store);
  return result;
}

export function getMemberProfile(email) {
  const store = readStore();
  return store.users[email.toLowerCase()] || null;
}

export function saveMemberDisplayName(email, displayName) {
  const normalized = email.trim().toLowerCase();
  const name = String(displayName || '').trim();
  if (!name) return { ok: false, error: 'display_name_required' };
  const store = readStore();
  const user = store.users[normalized];
  if (!user) return { ok: false, error: 'not_found' };
  user.displayName = name;
  user.updatedAt = new Date().toISOString();
  store.users[normalized] = user;
  writeStore(store);
  return { ok: true, profile: publicProfile(user), supabaseUserId: user.supabaseUserId ?? null };
}

function cleanBankText(value, max) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function memberBank(user) {
  const bank = user?.bank;
  if (!bank) return null;
  return {
    account_holder: bank.accountHolder || '',
    bank_name: bank.bankName || '',
    sort_code: bank.sortCode || '',
    account_number: bank.accountNumber || '',
    updated_at: bank.updatedAt || null,
  };
}

export function saveMemberBank(email, input) {
  const normalized = email.trim().toLowerCase();
  const store = readStore();
  const user = store.users[normalized];
  if (!user) return { ok: false, error: 'not_found' };
  const accountHolder = cleanBankText(input.account_holder ?? input.accountHolder, 80);
  const bankName = cleanBankText(input.bank_name ?? input.bankName, 80);
  const sortCode = String(input.sort_code ?? input.sortCode ?? '').replace(/\D/g, '').slice(0, 6);
  const accountNumber = String(input.account_number ?? input.accountNumber ?? '').replace(/\D/g, '').slice(0, 10);
  if (accountHolder.length < 2) return { ok: false, error: 'account_holder_required' };
  if (bankName.length < 2) return { ok: false, error: 'bank_name_required' };
  if (sortCode.length !== 6) return { ok: false, error: 'sort_code_invalid' };
  if (accountNumber.length < 6 || accountNumber.length > 10) return { ok: false, error: 'account_number_invalid' };
  user.bank = {
    accountHolder,
    bankName,
    sortCode,
    accountNumber,
    updatedAt: new Date().toISOString(),
  };
  user.updatedAt = user.bank.updatedAt;
  store.users[normalized] = user;
  writeStore(store);
  return { ok: true, bank: memberBank(user) };
}

export async function saveMemberOnboarding(email, input) {
  const normalized = email.toLowerCase();
  const store = readStore();
  const user = store.users[normalized];
  if (!user) return { ok: false, error: 'not_found' };
  user.displayName = input.displayName ?? user.displayName;
  user.riskProfile = input.riskProfile;
  user.riskPct = input.riskPct;
  user.experienceLevel = input.experienceLevel;
  user.exchangeMode = input.exchangeMode;
  user.onboardingComplete = true;
  user.updatedAt = new Date().toISOString();
  store.users[normalized] = user;
  writeStore(store);
  if (user.supabaseUserId) {
    await upsertProfileForUser(user.supabaseUserId, {
      display_name: user.displayName,
      risk_profile: user.riskProfile,
      risk_pct: user.riskPct,
      onboarding_complete: true,
    });
  }
  return { ok: true, profile: publicProfile(user) };
}

export function publicProfile(user) {
  return {
    id: user.email,
    email: user.email,
    display_name: user.displayName,
    risk_profile: user.riskProfile ?? null,
    risk_pct: user.riskPct ?? null,
    experience_level: user.experienceLevel ?? null,
    exchange_mode: user.exchangeMode ?? null,
    onboarding_complete: Boolean(user.onboardingComplete),
  };
}