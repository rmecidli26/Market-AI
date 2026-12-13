/**
 * Mamdani fuzzy inference: trapezoid membership functions, min for AND, max to aggregate,
 * centroid defuzzification on a 0..1 output universe. Pure and deterministic.
 */
export type Shape = [number, number, number, number]; // trapezoid a <= b <= c <= d (triangle: b === c)

export interface FuzzyConfig {
  version: string;
  inputs: {
    urgency: Record<'critical' | 'high' | 'medium' | 'low' | 'very_low', Shape>; // days to expiry
    pressure: Record<'very_low' | 'low' | 'medium' | 'high' | 'very_high', Shape>; // stock / forecast before expiry
    velocity: Record<'very_slow' | 'slow' | 'normal' | 'fast' | 'very_fast', Shape>; // 7d / 90d median
    demand: Record<'very_low' | 'low' | 'medium' | 'high', Shape>; // branch forecast / category median
    margin: Record<'thin' | 'moderate' | 'wide', Shape>; // (price - cost) / price
    /** 0..1 holiday closeness (see holidays.ts). Optional so that configs saved before it existed still load. */
    holiday?: Record<'none' | 'near' | 'on', Shape>;
  };
  output: Record<'none' | 'small' | 'moderate' | 'strong' | 'maximum', Shape>;
  rules: Rule[];
  /** Discount % window per intensity: intensity 0 → min, 1 → max. */
  discountRange: [number, number];
}

export interface Rule {
  id: string;
  if: Partial<Record<keyof FuzzyConfig['inputs'], string[]>>; // each input: any of these categories (OR), inputs combined with AND
  then: keyof FuzzyConfig['output'];
  weight?: number;
  note?: string;
}

const INF = 1e9;

export const DEFAULT_CONFIG: FuzzyConfig = {
  version: 'default-1',
  inputs: {
    urgency: { critical: [-INF, -INF, 1, 2], high: [1, 3, 3, 5], medium: [4, 7, 7, 10], low: [8, 14, 14, 21], very_low: [18, 30, INF, INF] },
    pressure: { very_low: [-INF, -INF, 0.3, 0.6], low: [0.4, 0.7, 0.7, 1.0], medium: [0.8, 1.0, 1.0, 1.3], high: [1.1, 1.6, 1.6, 2.2], very_high: [1.8, 2.5, INF, INF] },
    velocity: { very_slow: [-INF, -INF, 0.3, 0.45], slow: [0.3, 0.6, 0.6, 1.0], normal: [0.6, 1.0, 1.0, 1.5], fast: [1.0, 1.5, 1.5, 2.2], very_fast: [1.5, 2.2, INF, INF] },
    demand: { very_low: [-INF, -INF, 0.3, 0.6], low: [0.4, 0.7, 0.7, 1.0], medium: [0.8, 1.0, 1.0, 1.3], high: [1.1, 1.4, INF, INF] },
    margin: { thin: [-INF, -INF, 0.08, 0.15], moderate: [0.1, 0.2, 0.2, 0.35], wide: [0.25, 0.4, INF, INF] },
    holiday: { none: [-INF, -INF, 0.05, 0.25], near: [0.1, 0.4, 0.6, 0.85], on: [0.7, 0.9, INF, INF] },
  },
  output: { none: [0, 0, 0, 0.15], small: [0.05, 0.2, 0.2, 0.35], moderate: [0.3, 0.45, 0.45, 0.6], strong: [0.55, 0.7, 0.7, 0.85], maximum: [0.8, 1, 1, 1] },
  discountRange: [5, 50],
  rules: [
    { id: 'R1', if: { urgency: ['high'], pressure: ['high', 'very_high'], velocity: ['very_slow', 'slow'] }, then: 'strong', note: 'High urgency, high stock pressure, slow sales' },
    { id: 'R2', if: { urgency: ['critical'], pressure: ['high', 'very_high'] }, then: 'maximum', note: 'Critical urgency with high stock pressure' },
    { id: 'R3', if: { urgency: ['high'], pressure: ['very_low', 'low'], velocity: ['fast', 'very_fast'] }, then: 'small', note: 'High urgency but sales are fast and stock is low: monitor' },
    { id: 'R4', if: { urgency: ['medium'], demand: ['high'], pressure: ['very_low', 'low'] }, then: 'none', note: 'Demand covers the stock: avoid unnecessary discount' },
    { id: 'R5', if: { urgency: ['low', 'very_low'], pressure: ['very_low', 'low', 'medium'] }, then: 'none', note: 'Expiry is far away and the stock will sell in time' },
    { id: 'R6', if: { urgency: ['medium'], pressure: ['very_high'], velocity: ['very_slow', 'slow'] }, then: 'moderate', note: 'Medium urgency, very high pressure, slow sales: discount and consider transfer' },
    { id: 'R7', if: { margin: ['thin'], pressure: ['medium'] }, then: 'small', note: 'Thin margin: keep the discount small' },
    { id: 'R8', if: { urgency: ['critical'], pressure: ['medium'] }, then: 'strong', note: 'Critical urgency, stock about equal to demand' },
    { id: 'R9', if: { urgency: ['critical'], pressure: ['very_low', 'low'] }, then: 'small', note: 'Critical urgency but stock will likely sell' },
    { id: 'R10', if: { urgency: ['high'], pressure: ['medium'] }, then: 'moderate', note: 'High urgency, stock about equal to demand' },
    { id: 'R11', if: { urgency: ['medium'], pressure: ['high'] }, then: 'small', note: 'Medium urgency, high pressure' },
    // Early offers: about a month before expiry, a batch that is clearly too big for its sales gets a gentle discount.
    { id: 'R13', if: { urgency: ['low', 'very_low'], pressure: ['high', 'very_high'], velocity: ['very_slow', 'slow'] }, then: 'small', note: 'Expiry is within a month, stock is far above forecast sales: early offer' },
    { id: 'R14', if: { urgency: ['low'], pressure: ['very_high'], velocity: ['very_slow'] }, then: 'moderate', note: 'Under three weeks left, stock far above forecast sales and sales are very slow' },
    // Holidays: shelves are busy, shoppers compare prices. A shop manager puts near-expiry stock on offer then.
    { id: 'H1', if: { holiday: ['near', 'on'], urgency: ['low', 'very_low'], pressure: ['medium', 'high', 'very_high'] }, then: 'small', note: 'Holiday shopping: a visible offer on stock that is a month from expiry clears it with the rush' },
    { id: 'H2', if: { holiday: ['near', 'on'], urgency: ['medium'], pressure: ['medium', 'high', 'very_high'] }, then: 'moderate', note: 'Holiday shopping and under two weeks left: offer a real discount while the shop is busy' },
    { id: 'H3', if: { holiday: ['near', 'on'], urgency: ['critical', 'high'], pressure: ['medium', 'high', 'very_high'] }, then: 'strong', note: 'Holiday and very little time left: sell it now, before the holiday is over' },
    { id: 'H4', if: { holiday: ['near', 'on'], pressure: ['very_low', 'low'], velocity: ['fast', 'very_fast'] }, then: 'none', note: 'Holiday demand already sells this product: no discount needed' },
    { id: 'R12', if: { urgency: ['medium', 'high'], pressure: ['very_low', 'low'], velocity: ['normal', 'fast', 'very_fast'] }, then: 'none', note: 'Stock is selling on time' },
  ],
};

export function membership(x: number, [a, b, c, d]: Shape): number {
  if (x < a || x > d) return 0;
  if (x >= b && x <= c) return 1;
  if (x < b) return b === a ? 1 : (x - a) / (b - a);
  return d === c ? 1 : (d - x) / (d - c);
}

export interface FuzzyInputs {
  urgency: number;
  pressure: number;
  velocity: number;
  demand: number;
  margin: number;
  /** 0 when no holiday is close */
  holiday?: number;
}

export interface FuzzyResult {
  intensity: number;
  memberships: Record<string, Record<string, number>>;
  fired: { id: string; strength: number; then: string; note?: string }[];
}

/** Adds the holiday input and its rules to a config saved before they existed, so old configs keep working. */
export function withHoliday(cfg: FuzzyConfig): FuzzyConfig {
  if (cfg.inputs.holiday) return cfg;
  const have = new Set(cfg.rules.map((r) => r.id));
  return {
    ...cfg,
    inputs: { ...cfg.inputs, holiday: DEFAULT_CONFIG.inputs.holiday },
    rules: [...cfg.rules, ...DEFAULT_CONFIG.rules.filter((r) => r.id.startsWith('H') && !have.has(r.id))],
  };
}

export function fuzzify(cfgIn: FuzzyConfig, x: FuzzyInputs): Record<string, Record<string, number>> {
  const cfg = withHoliday(cfgIn);
  const out: Record<string, Record<string, number>> = {};
  for (const [input, sets] of Object.entries(cfg.inputs)) {
    out[input] = {};
    for (const [name, shape] of Object.entries(sets)) out[input][name] = round(membership(Number((x as any)[input] ?? 0), shape as Shape));
  }
  return out;
}

export function infer(cfgIn: FuzzyConfig, x: FuzzyInputs): FuzzyResult {
  const cfg = withHoliday(cfgIn);
  const m = fuzzify(cfg, x);
  const fired: FuzzyResult['fired'] = [];
  const outStrength: Record<string, number> = {};
  for (const rule of cfg.rules) {
    let strength = 1;
    for (const [input, cats] of Object.entries(rule.if)) {
      const s = Math.max(0, ...(cats as string[]).map((cat) => m[input]?.[cat] ?? 0));
      strength = Math.min(strength, s);
    }
    strength *= rule.weight ?? 1;
    if (strength > 0) {
      fired.push({ id: rule.id, strength: round(strength), then: rule.then, note: rule.note });
      outStrength[rule.then] = Math.max(outStrength[rule.then] ?? 0, strength);
    }
  }
  let num = 0;
  let den = 0;
  for (let i = 0; i <= 100; i++) {
    const y = i / 100;
    let mu = 0;
    for (const [set, s] of Object.entries(outStrength)) mu = Math.max(mu, Math.min(s, membership(y, cfg.output[set as keyof FuzzyConfig['output']])));
    num += y * mu;
    den += mu;
  }
  return { intensity: den === 0 ? 0 : round(num / den), memberships: m, fired: fired.sort((a, b) => b.strength - a.strength) };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
