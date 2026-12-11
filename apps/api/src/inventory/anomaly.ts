/** Inputs gathered for one stock decrease. Kept pure so the scoring is unit-tested without a database. */
export interface AnomalyInput {
  quantity: number;
  batchQuantity: number;
  unitCost: number; // qapik
  daysLeft: number;
  reasonCode: string | null;
  note: string | null;
  /** Past removals of this category in this branch (last 90 days), quantities. */
  branchHistory: number[];
  /** Average removal size by this user and by peers with the same role in the branch (last 90 days). */
  userAvg: number | null;
  peerAvg: number | null;
  /** Removals of the same variant in the same branch in the last 24 hours. */
  recentSameVariant: number;
  /** Local hour in Asia/Baku. */
  hour: number;
  settings: { holdScore: number; hardPct: number; hardValue: number };
}

export interface AnomalyFactor {
  key: string;
  points: number;
  max: number;
  detail: string;
}

export interface AnomalyResult {
  score: number;
  hold: boolean;
  hardRule: string | null;
  factors: AnomalyFactor[];
}

function percentile(values: number[], p: number): number {
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1));
  return s[idx];
}

export function scoreRemoval(i: AnomalyInput): AnomalyResult {
  const factors: AnomalyFactor[] = [];
  const share = i.batchQuantity > 0 ? i.quantity / i.batchQuantity : 1;
  factors.push({ key: 'share', max: 30, points: Math.round(30 * Math.min(1, share / 0.6)), detail: `${Math.round(share * 100)}% of the batch (${i.quantity} of ${i.batchQuantity})` });

  if (i.branchHistory.length >= 5) {
    const p95 = percentile(i.branchHistory, 0.95);
    const pts = i.quantity > p95 ? 20 : Math.round(10 * Math.min(1, i.quantity / Math.max(1, p95)));
    factors.push({ key: 'branch_history', max: 20, points: pts, detail: `95th percentile of past removals here: ${p95}` });
  } else {
    factors.push({ key: 'branch_history', max: 20, points: 10, detail: 'Little removal history in this branch: neutral weight, fixed limits apply' });
  }

  if (i.userAvg !== null && i.peerAvg !== null && i.peerAvg > 0) {
    const ratio = i.userAvg / i.peerAvg;
    factors.push({ key: 'employee_pattern', max: 15, points: ratio >= 3 ? 15 : Math.round(15 * Math.max(0, (ratio - 1) / 2)), detail: `This account removes ${ratio.toFixed(1)}× its peers' average` });
  } else {
    factors.push({ key: 'employee_pattern', max: 15, points: 0, detail: 'No peer comparison available' });
  }

  factors.push({ key: 'frequency', max: 10, points: Math.min(10, i.recentSameVariant * 4), detail: `${i.recentSameVariant} removals of this product in this branch in 24 hours` });

  const offHours = i.hour < 8 || i.hour >= 22;
  factors.push({ key: 'time', max: 10, points: offHours ? 10 : 0, detail: offHours ? `Outside opening hours (${i.hour}:00)` : 'During opening hours' });

  const value = i.quantity * i.unitCost;
  factors.push({ key: 'value', max: 10, points: Math.round(10 * Math.min(1, value / i.settings.hardValue)), detail: `Value ${(value / 100).toFixed(2)} AZN` });

  let reasonPts = 0;
  let reasonDetail = 'Reason given';
  if (!i.reasonCode || (i.reasonCode === 'other' && !i.note?.trim())) {
    reasonPts = 5;
    reasonDetail = 'No specific reason';
  } else if (i.reasonCode === 'expired' && i.daysLeft > 2) {
    reasonPts = 5;
    reasonDetail = `Reason "expired" but ${i.daysLeft} days are left`;
  }
  factors.push({ key: 'reason', max: 5, points: reasonPts, detail: reasonDetail });

  const score = Math.min(100, factors.reduce((s, f) => s + f.points, 0));
  let hardRule: string | null = null;
  if (share * 100 > i.settings.hardPct) hardRule = `More than ${i.settings.hardPct}% of the batch`;
  else if (value > i.settings.hardValue) hardRule = `Value above ${(i.settings.hardValue / 100).toFixed(2)} AZN`;
  return { score, hold: score >= i.settings.holdScore || hardRule !== null, hardRule, factors };
}
