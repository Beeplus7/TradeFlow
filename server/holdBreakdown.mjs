/** Canonical TFC hold split stored in tfc_holds: simulator / journey / safety. */

export function emptyHoldBreakdown() {
  return { simulator: 0, journey: 0, safety: 0, total: 0 };
}

export function addHoldRow(breakdown, row) {
  const next = { ...breakdown };
  const amount = Number(row?.amount_tfc || 0);
  const type = String(row?.hold_type || '');
  if (type === 'simulator' || type === 'journey' || type === 'safety') {
    next[type] = Math.round((Number(next[type] || 0) + amount) * 100) / 100;
  }
  next.total = Math.round((Number(next.simulator) + Number(next.journey) + Number(next.safety)) * 100) / 100;
  return next;
}

export function holdBreakdownFromRows(rows, journeyId = null) {
  let breakdown = emptyHoldBreakdown();
  for (const row of rows ?? []) {
    if (journeyId && String(row.journey_id) !== String(journeyId)) continue;
    breakdown = addHoldRow(breakdown, row);
  }
  return breakdown;
}

export function holdBreakdownLabel(breakdown) {
  const b = breakdown || emptyHoldBreakdown();
  return `${b.simulator} simulator / ${b.journey} journey / ${b.safety} safety`;
}
