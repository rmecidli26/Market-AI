import { describe, expect, it } from 'vitest';
import { estimateElasticity, forecast, type DailySale } from '../src/ai/forecast';
import { DEFAULT_CONFIG, infer, membership } from '../src/ai/fuzzy';
import { evaluatePrices } from '../src/ai/optimizer';
import { holidayOn } from '../src/ai/holidays';

const base = { urgency: 30, pressure: 1, velocity: 1, demand: 1, margin: 0.4 };

describe('fuzzy memberships', () => {
  it('is 1 on the plateau, 0 outside and linear on the slopes', () => {
    expect(membership(3, [1, 3, 3, 5])).toBe(1);
    expect(membership(2, [1, 3, 3, 5])).toBe(0.5);
    expect(membership(6, [1, 3, 3, 5])).toBe(0);
    expect(membership(-5, [-1e9, -1e9, 1, 2])).toBe(1);
  });
});

describe('Mamdani inference', () => {
  it('gives no discount when expiry is far away (R5)', () => {
    const r = infer(DEFAULT_CONFIG, base);
    expect(r.intensity).toBeLessThan(0.1);
    expect(r.fired[0]?.id).toBe('R5');
  });

  it('starts an early offer about a month before expiry when stock is far above sales (R13)', () => {
    const r = infer(DEFAULT_CONFIG, { ...base, urgency: 28, pressure: 2.5, velocity: 0.5 });
    expect(r.intensity).toBeGreaterThanOrEqual(0.1);
    expect(r.fired.map((f) => f.id)).toContain('R13');
  });

  it('keeps a month-out batch without an offer when the stock will sell in time', () => {
    const r = infer(DEFAULT_CONFIG, { ...base, urgency: 28, pressure: 0.9, velocity: 1 });
    expect(r.intensity).toBeLessThan(0.1);
  });

  it('gives a strong-to-maximum discount at critical urgency with high stock pressure (R2)', () => {
    const r = infer(DEFAULT_CONFIG, { ...base, urgency: 1, pressure: 3, velocity: 0.3 });
    expect(r.intensity).toBeGreaterThan(0.7);
    expect(r.fired.map((f) => f.id)).toContain('R2');
  });

  it('stays small when urgency is high but stock is low and selling fast (R3)', () => {
    const r = infer(DEFAULT_CONFIG, { ...base, urgency: 3, pressure: 0.5, velocity: 2.5 });
    expect(r.intensity).toBeLessThan(0.3);
  });

  it('is monotonic in stock pressure at fixed urgency', () => {
    const low = infer(DEFAULT_CONFIG, { ...base, urgency: 3, pressure: 0.8, velocity: 0.5 }).intensity;
    const high = infer(DEFAULT_CONFIG, { ...base, urgency: 3, pressure: 2.5, velocity: 0.5 }).intensity;
    expect(high).toBeGreaterThan(low);
  });
});

function series(days: number, perDay: (i: number) => number, price = 100): DailySale[] {
  const out: DailySale[] = [];
  for (let i = days; i >= 1; i--) out.push({ day: new Date(Date.parse('2026-12-09') - i * 86_400_000).toISOString().slice(0, 10), quantity: perDay(i), unitPrice: price });
  return out;
}

describe('forecast', () => {
  it('returns zero with an explicit method when there is no history', () => {
    const f = forecast([], '2026-12-09', 5);
    expect(f.unitsBeforeExpiry).toBe(0);
    expect(f.method).toBe('no history');
  });

  it('forecasts about level × days for flat demand, with an interval around it', () => {
    const f = forecast(series(60, () => 10), '2026-12-09', 5);
    expect(f.perDay).toBeCloseTo(10, 0);
    expect(f.unitsBeforeExpiry).toBeCloseTo(50, 0);
    expect(f.low).toBeLessThanOrEqual(f.unitsBeforeExpiry);
    expect(f.high).toBeGreaterThanOrEqual(f.unitsBeforeExpiry);
    expect(f.historyDays).toBe(60);
  });

  it('estimates a negative elasticity when lower prices sold more', () => {
    const s = series(60, (i) => (i % 10 < 3 ? 15 : 10)).map((x, idx) => ((60 - idx) % 10 < 3 ? { ...x, unitPrice: 80 } : x));
    const e = estimateElasticity(s);
    expect(e).not.toBeNull();
    expect(e!).toBeLessThan(0);
  });

  it('returns null elasticity when the price never changed', () => {
    expect(estimateElasticity(series(60, () => 10))).toBeNull();
  });
});

describe('price optimiser', () => {
  it('keeps the full price when demand already covers the stock', () => {
    const r = evaluatePrices({ price: 200, cost: 120, stock: 10, demandUnits: 30, elasticity: -2, minPct: 5, maxPct: 40 });
    expect(r.best.discountPct).toBe(0);
  });

  it('discounts when unsold stock would otherwise be wasted', () => {
    const r = evaluatePrices({ price: 200, cost: 120, stock: 100, demandUnits: 40, elasticity: -2.5, minPct: 5, maxPct: 40 });
    expect(r.best.discountPct).toBeGreaterThan(0);
    expect(r.best.profit).toBeGreaterThan(r.baseline.profit);
    expect(r.best.wasteLoss).toBeLessThan(r.baseline.wasteLoss);
  });

  it('never exceeds the maximum discount', () => {
    const r = evaluatePrices({ price: 200, cost: 10, stock: 1000, demandUnits: 1, elasticity: -4, minPct: 5, maxPct: 30 });
    expect(Math.max(...r.candidates.map((c) => c.discountPct))).toBeLessThanOrEqual(30);
  });
});

describe('holidays', () => {
  it('finds the holiday around a date and none in between', () => {
    expect(holidayOn('2026-12-28')).toMatchObject({ name: 'Yeni il', phase: 'before', daysTo: 1, score: 1 });
    expect(holidayOn('2026-12-31')).toMatchObject({ name: 'Yeni il', phase: 'during' });
    expect(holidayOn('2027-01-01')).toMatchObject({ name: 'Yeni il', phase: 'during' });
    expect(holidayOn('2026-10-10')).toBeNull();
  });

  it('a holiday makes a month-out, medium-pressure batch worth a small offer; without it there is none', () => {
    const plain = infer(DEFAULT_CONFIG, { ...base, urgency: 25, pressure: 1.2, velocity: 1 });
    const holiday = infer(DEFAULT_CONFIG, { ...base, urgency: 25, pressure: 1.2, velocity: 1, holiday: 1 });
    expect(plain.intensity).toBeLessThan(0.1);
    expect(holiday.intensity).toBeGreaterThan(plain.intensity);
    expect(holiday.fired.some((f) => f.id === 'H1')).toBe(true);
  });

  it('a holiday does not push a discount on a product that sells fast anyway (H4)', () => {
    const r = infer(DEFAULT_CONFIG, { ...base, urgency: 6, pressure: 0.5, velocity: 2, holiday: 1 });
    expect(r.fired.some((f) => f.id === 'H4')).toBe(true);
  });

  it('configs saved before the holiday input existed still work', () => {
    const { holiday: _h, ...inputs } = DEFAULT_CONFIG.inputs;
    const old = { ...DEFAULT_CONFIG, inputs, rules: DEFAULT_CONFIG.rules.filter((r) => !r.id.startsWith('H')) };
    const r = infer(old, { ...base, urgency: 25, pressure: 1.2, velocity: 1, holiday: 1 });
    expect(r.fired.some((f) => f.id === 'H1')).toBe(true);
  });
});
