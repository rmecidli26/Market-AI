/** Demand forecast from daily sales: weighted recent level × day-of-week factors, with an interval. */
export interface DailySale {
  day: string; // YYYY-MM-DD
  quantity: number;
  unitPrice: number;
}

export interface Forecast {
  perDay: number;
  unitsBeforeExpiry: number;
  low: number;
  high: number;
  historyDays: number;
  weekdayFactors: number[];
  velocityRatio: number; // 7-day average / 90-day median
  method: string;
}

export function forecast(sales: DailySale[], todayIso: string, daysAhead: number, lookback = 90): Forecast {
  const today = Date.parse(todayIso);
  const series: number[] = [];
  const byDay = new Map<string, number>();
  for (const s of sales) byDay.set(s.day, (byDay.get(s.day) ?? 0) + s.quantity);
  const firstDay = sales.length ? Math.min(...sales.map((s) => Date.parse(s.day))) : today;
  const span = Math.min(lookback, Math.max(0, Math.round((today - firstDay) / 86_400_000)));
  const weekdaySums = Array(7).fill(0);
  const weekdayCounts = Array(7).fill(0);
  for (let i = span; i >= 1; i--) {
    const d = new Date(today - i * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    const q = byDay.get(key) ?? 0;
    series.push(q);
    weekdaySums[d.getUTCDay()] += q;
    weekdayCounts[d.getUTCDay()] += 1;
  }
  if (series.length === 0) {
    return { perDay: 0, unitsBeforeExpiry: 0, low: 0, high: 0, historyDays: 0, weekdayFactors: Array(7).fill(1), velocityRatio: 1, method: 'no history' };
  }
  // Exponentially weighted level, half-life 14 days.
  let wsum = 0;
  let level = 0;
  series.forEach((q, idx) => {
    const age = series.length - 1 - idx;
    const w = Math.pow(0.5, age / 14);
    level += w * q;
    wsum += w;
  });
  level /= wsum;
  const overall = series.reduce((a, b) => a + b, 0) / series.length;
  const factors = weekdaySums.map((s, i) => (weekdayCounts[i] >= 2 && overall > 0 ? s / weekdayCounts[i] / overall : 1));
  let units = 0;
  for (let k = 0; k < daysAhead; k++) units += level * factors[new Date(today + k * 86_400_000).getUTCDay()];
  const mean = overall;
  const sd = Math.sqrt(series.reduce((a, q) => a + (q - mean) ** 2, 0) / Math.max(1, series.length - 1));
  const spread = 1.28 * sd * Math.sqrt(Math.max(1, daysAhead));
  const last7 = series.slice(-7);
  const avg7 = last7.reduce((a, b) => a + b, 0) / last7.length;
  const sorted = [...series].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] || overall || 1;
  return {
    perDay: r2(level),
    unitsBeforeExpiry: r2(units),
    low: r2(Math.max(0, units - spread)),
    high: r2(units + spread),
    historyDays: series.length,
    weekdayFactors: factors.map(r2),
    velocityRatio: r2(median > 0 ? avg7 / median : avg7 > 0 ? 2 : 1),
    method: series.length >= 56 ? 'weighted level × weekday factors' : 'weighted level (short history)',
  };
}

/** Price elasticity from days with different prices (log-log slope). Null when prices never varied enough. */
export function estimateElasticity(sales: DailySale[]): number | null {
  const pts = sales.filter((s) => s.quantity > 0 && s.unitPrice > 0).map((s) => [Math.log(s.unitPrice), Math.log(s.quantity)]);
  const prices = new Set(sales.map((s) => s.unitPrice));
  if (pts.length < 14 || prices.size < 2) return null;
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const sxx = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
  if (sxx < 1e-6) return null;
  const slope = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / sxx;
  return Math.max(-6, Math.min(-0.3, r2(slope)));
}

const r2 = (n: number) => Math.round(n * 100) / 100;
