/** Chooses the price with the highest expected profit for one batch. Money in qapik. */
export interface PriceCandidate {
  discountPct: number;
  price: number;
  expectedUnits: number;
  expectedUnsold: number;
  revenue: number;
  profit: number;
  wasteLoss: number;
}

export function evaluatePrices(o: {
  price: number;
  cost: number;
  stock: number;
  demandUnits: number;
  elasticity: number;
  salvage?: number;
  minPct: number;
  maxPct: number;
  step?: number;
}): { baseline: PriceCandidate; candidates: PriceCandidate[]; best: PriceCandidate } {
  const salvage = o.salvage ?? 0;
  const step = o.step ?? 5;
  const evalAt = (pct: number): PriceCandidate => {
    const price = Math.max(0, Math.round((o.price * (1 - pct / 100)) / 5) * 5);
    const demand = o.demandUnits * Math.pow(Math.max(0.01, price / o.price), o.elasticity);
    const sold = Math.min(o.stock, demand);
    const unsold = o.stock - sold;
    return {
      discountPct: pct,
      price,
      expectedUnits: Math.round(sold * 10) / 10,
      expectedUnsold: Math.round(unsold * 10) / 10,
      revenue: Math.round(sold * price),
      profit: Math.round(sold * (price - o.cost) - unsold * (o.cost - salvage)),
      wasteLoss: Math.round(unsold * (o.cost - salvage)),
    };
  };
  const baseline = evalAt(0);
  const candidates: PriceCandidate[] = [];
  for (let pct = Math.max(step, Math.ceil(o.minPct / step) * step); pct <= o.maxPct; pct += step) candidates.push(evalAt(pct));
  const best = [baseline, ...candidates].reduce((a, b) => (b.profit > a.profit ? b : a));
  return { baseline, candidates, best };
}
