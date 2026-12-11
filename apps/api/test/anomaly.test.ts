import { describe, expect, it } from 'vitest';
import { scoreRemoval, type AnomalyInput } from '../src/inventory/anomaly';

const base: AnomalyInput = {
  quantity: 2, batchQuantity: 100, unitCost: 100, daysLeft: 20, reasonCode: 'damaged', note: null,
  branchHistory: [1, 2, 2, 3, 1, 2, 4, 2, 1, 3, 2, 2], userAvg: 2, peerAvg: 2, recentSameVariant: 0, hour: 14,
  settings: { holdScore: 50, hardPct: 50, hardValue: 50000 },
};

describe('suspicious removal scoring', () => {
  it('lets a small, explained, ordinary removal through', () => {
    const r = scoreRemoval(base);
    expect(r.hold).toBe(false);
    expect(r.score).toBeLessThan(50);
  });

  it('holds a removal of more than half the batch by hard rule', () => {
    const r = scoreRemoval({ ...base, quantity: 60 });
    expect(r.hold).toBe(true);
    expect(r.hardRule).toBeTruthy();
  });

  it('holds a removal above the value limit by hard rule', () => {
    const r = scoreRemoval({ ...base, quantity: 10, unitCost: 6000 });
    expect(r.hold).toBe(true);
  });

  it('scores higher for odd hours, no reason and repeated removals', () => {
    const odd = scoreRemoval({ ...base, quantity: 20, hour: 3, reasonCode: null, recentSameVariant: 4, userAvg: 15 });
    expect(odd.score).toBeGreaterThan(scoreRemoval({ ...base, quantity: 20 }).score);
    expect(odd.hold).toBe(true);
  });

  it('explains every factor with points not above its maximum', () => {
    for (const f of scoreRemoval({ ...base, quantity: 40, hour: 2 }).factors) {
      expect(f.points).toBeLessThanOrEqual(f.max);
      expect(f.detail.length).toBeGreaterThan(0);
    }
  });
});
