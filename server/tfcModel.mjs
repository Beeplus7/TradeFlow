/**
 * TradFlow Captain wallet model (canonical).
 * £1 = 100 TFC. Packs credit TFC; tiers set journey fee rate.
 */

export const TFC_PER_GBP = 100;
export const MIN_FEE_TFC = 500;
export const FIRE_BUFFER_TFC = 500;
export const DEMO_TRIAL_TFC = 1000;

export const TFC_TIERS = {
  starter: { key: 'starter', label: 'Starter', rate: 0.1 },
  pro: { key: 'pro', label: 'Pro', rate: 0.075 },
  elite: { key: 'elite', label: 'Elite', rate: 0.05 },
};

/** Stripe test packs — pack_gbp is Checkout charge in GBP. */
export const TFC_PACKS = [
  {
    pack_key: 'tfc_10',
    pack_gbp: 10,
    tfc_amount: 1000,
    label: '1,000 TFC',
    tier: null,
    popular: false,
  },
  {
    pack_key: 'tfc_20',
    pack_gbp: 20,
    tfc_amount: 2000,
    label: '2,000 TFC',
    tier: null,
    popular: false,
  },
  {
    pack_key: 'tfc_49_starter',
    pack_gbp: 49,
    tfc_amount: 4900,
    label: 'Starter · 4,900 TFC',
    tier: 'starter',
    popular: true,
  },
  {
    pack_key: 'tfc_99_pro',
    pack_gbp: 99,
    tfc_amount: 9900,
    label: 'Pro · 9,900 TFC',
    tier: 'pro',
    popular: false,
  },
  {
    pack_key: 'tfc_299_elite',
    pack_gbp: 299,
    tfc_amount: 29900,
    label: 'Elite · 29,900 TFC',
    tier: 'elite',
    popular: false,
  },
];

export function listTfcPacks() {
  return TFC_PACKS.map((p) => ({
    pack_key: p.pack_key,
    pack_gbp: p.pack_gbp,
    tfc_amount: p.tfc_amount,
    gbp_pence: Math.round(p.pack_gbp * 100),
    label: p.label,
    tier: p.tier,
    popular: p.popular,
    rate_label: '£1 = 100 TFC',
  }));
}

export function packByGbp(packGbp) {
  return TFC_PACKS.find((p) => p.pack_gbp === Number(packGbp)) || null;
}

export function packValid(packGbp) {
  return Boolean(packByGbp(packGbp));
}

export function normalizeTier(tier) {
  const t = String(tier || 'starter').trim().toLowerCase();
  return TFC_TIERS[t] ? t : 'starter';
}

/**
 * Journey fee quote (TFC).
 * fee = max(MIN_FEE_TFC, round(amountGbp * rate * TFC_PER_GBP))
 * required = fee + FIRE_BUFFER_TFC
 */
export function quoteJourneyFee(amountGbp, tier = 'starter') {
  const gbp = Number(amountGbp);
  if (!Number.isFinite(gbp) || gbp <= 0) {
    return { ok: false, error: 'invalid_amount_gbp' };
  }
  const tierKey = normalizeTier(tier);
  const meta = TFC_TIERS[tierKey];
  const rawFee = Math.round(gbp * meta.rate * TFC_PER_GBP);
  const feeTfc = Math.max(MIN_FEE_TFC, rawFee);
  const requiredTfc = feeTfc + FIRE_BUFFER_TFC;
  return {
    ok: true,
    amount_gbp: gbp,
    tier: tierKey,
    tier_label: meta.label,
    rate: meta.rate,
    rate_pct: meta.rate * 100,
    tfc_per_gbp: TFC_PER_GBP,
    fee_tfc: feeTfc,
    fire_buffer_tfc: FIRE_BUFFER_TFC,
    min_fee_tfc: MIN_FEE_TFC,
    required_tfc: requiredTfc,
    rate_label: '£1 = 100 TFC',
  };
}

export const RATE_LABEL = '£1 = 100 TFC';
