/**
 * Color themes. The first one is the Market AI brand theme (navy + green, from the logo); the next two are the light "cream" designs from the user's dashboard mockups
 * (dark sidebar, warm light content, gold accent); the other ten are the dark glass themes from
 * docs/design/theme-mockups.png. Slugs match the database (users.theme, migration 0013).
 *
 * Every theme becomes a set of CSS variables on <html>; globals.css only uses these variables,
 * so a new theme needs no CSS.
 */
export interface Theme {
  slug: string;
  name: string;
  az: string;
  mode: 'light' | 'dark';
  /** sidebar gradient */
  sb1: string;
  sb2: string;
  /** page background */
  bg1: string;
  bg2: string;
  /** brand color: dark KPI cards, hero banner, main chart line */
  primary: string;
  /** gold / highlight color */
  gold: string;
  /** chart palette (donut, second series) */
  chart: [string, string, string, string];
}

export const THEMES: Theme[] = [
  {
    slug: 'navy-gold',
    name: 'Market AI',
    az: 'Market AI: tünd göy və yaşıl',
    mode: 'light',
    sb1: '#0b1f3a',
    sb2: '#071529',
    bg1: '#f3f7f5',
    bg2: '#e4eee9',
    primary: '#0b1f3a',
    gold: '#22c55e',
    chart: ['#0b1f3a', '#22c55e', '#2f6db3', '#8a94a3'],
  },
  {
    slug: 'forest-cream',
    name: 'Forest Cream',
    az: 'Yaşıl və krem',
    mode: 'light',
    sb1: '#2b4a35',
    sb2: '#1b3324',
    bg1: '#f5f1e7',
    bg2: '#ebe4d4',
    primary: '#25452f',
    gold: '#d6b98c',
    chart: ['#25452f', '#8fa58c', '#c9d3c1', '#5f7a63'],
  },
  {
    slug: 'teal-cream',
    name: 'Teal Cream',
    az: 'Firuzəyi və krem',
    mode: 'light',
    sb1: '#11555b',
    sb2: '#0a3a40',
    bg1: '#f8efe2',
    bg2: '#f0e2cf',
    primary: '#0f5c63',
    gold: '#dfae74',
    chart: ['#0f5c63', '#e2c193', '#5ea3a3', '#2f7f86'],
  },
  {
    slug: 'navy-teal',
    name: 'Navy Teal',
    az: 'Premium və modern',
    mode: 'dark',
    sb1: '#041321',
    sb2: '#06182a',
    bg1: '#06182a',
    bg2: '#0c2a40',
    primary: '#14b8a6',
    gold: '#5eead4',
    chart: ['#14b8a6', '#5eead4', '#94a3b8', '#fbbf24'],
  },
  {
    slug: 'forest-green',
    name: 'Forest Green',
    az: 'Təbii və balanslı',
    mode: 'dark',
    sb1: '#03100b',
    sb2: '#051510',
    bg1: '#051510',
    bg2: '#0b2a1a',
    primary: '#22c55e',
    gold: '#86efac',
    chart: ['#22c55e', '#86efac', '#94a3b8', '#fbbf24'],
  },
  {
    slug: 'slate-blue',
    name: 'Slate Blue',
    az: 'Peşəkar və sakit',
    mode: 'dark',
    sb1: '#080c25',
    sb2: '#0b1030',
    bg1: '#0b1030',
    bg2: '#161d4a',
    primary: '#6366f1',
    gold: '#a5b4fc',
    chart: ['#6366f1', '#a5b4fc', '#94a3b8', '#fbbf24'],
  },
  {
    slug: 'graphite-sage',
    name: 'Graphite Sage',
    az: 'Minimal və zərif',
    mode: 'dark',
    sb1: '#0f1112',
    sb2: '#141718',
    bg1: '#141718',
    bg2: '#22282a',
    primary: '#8fa89a',
    gold: '#c9d6cd',
    chart: ['#8fa89a', '#c9d6cd', '#94a3b8', '#fbbf24'],
  },
  {
    slug: 'plum-lavender',
    name: 'Plum Lavender',
    az: 'Zərif və fərqli',
    mode: 'dark',
    sb1: '#10081e',
    sb2: '#170c2a',
    bg1: '#170c2a',
    bg2: '#2a1745',
    primary: '#a855f7',
    gold: '#d8b4fe',
    chart: ['#a855f7', '#d8b4fe', '#94a3b8', '#fbbf24'],
  },
  {
    slug: 'midnight-cyan',
    name: 'Midnight Cyan',
    az: 'Texnoloji və premium',
    mode: 'dark',
    sb1: '#020b14',
    sb2: '#03101c',
    bg1: '#03101c',
    bg2: '#082440',
    primary: '#0ea5e9',
    gold: '#7dd3fc',
    chart: ['#0ea5e9', '#7dd3fc', '#94a3b8', '#fbbf24'],
  },
  {
    slug: 'olive-sand',
    name: 'Olive Sand',
    az: 'İsti və sakit',
    mode: 'dark',
    sb1: '#100e07',
    sb2: '#17140a',
    bg1: '#17140a',
    bg2: '#2a2412',
    primary: '#c9a646',
    gold: '#ead38f',
    chart: ['#c9a646', '#ead38f', '#94a3b8', '#60a5fa'],
  },
  {
    slug: 'burgundy-rose',
    name: 'Burgundy Rose',
    az: 'Ciddi və elegant',
    mode: 'dark',
    sb1: '#14050c',
    sb2: '#1c0811',
    bg1: '#1c0811',
    bg2: '#331022',
    primary: '#f43f75',
    gold: '#fda4bf',
    chart: ['#f43f75', '#fda4bf', '#94a3b8', '#fbbf24'],
  },
  {
    slug: 'petrol-mint',
    name: 'Petrol Mint',
    az: 'Təravətli və müasir',
    mode: 'dark',
    sb1: '#031415',
    sb2: '#041c1e',
    bg1: '#041c1e',
    bg2: '#0a3133',
    primary: '#2dd4bf',
    gold: '#a7f3e4',
    chart: ['#2dd4bf', '#a7f3e4', '#94a3b8', '#fbbf24'],
  },
  {
    slug: 'charcoal-cobalt',
    name: 'Charcoal Cobalt',
    az: 'Güclü və korporativ',
    mode: 'dark',
    sb1: '#07090d',
    sb2: '#0b0f15',
    bg1: '#0b0f15',
    bg2: '#141c28',
    primary: '#2563eb',
    gold: '#60a5fa',
    chart: ['#2563eb', '#60a5fa', '#94a3b8', '#fbbf24'],
  },
];

export const DEFAULT_THEME = 'navy-gold';
export type ThemeSlug = string;

export const findTheme = (slug: string | null | undefined): Theme =>
  THEMES.find((x) => x.slug === slug) ?? THEMES[0]!;

function hexToHsl(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 50];
  const n = parseInt(m[1]!, 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, s * 100, l * 100];
}

/** The color of `hex` turned around the color wheel, so chart series of one theme stay related but clearly apart. */
function turn(hex: string, dh: number, dl = 0): string {
  const [h, s, l] = hexToHsl(hex);
  return `hsl(${Math.round((h + dh + 360) % 360)} ${Math.round(Math.min(90, Math.max(35, s)))}% ${Math.round(Math.min(72, Math.max(38, l + dl)))}%)`;
}

/** All CSS variables of a theme. */
export function themeVars(slug: string): Record<string, string> {
  const t = findTheme(slug);
  const light = t.mode === 'light';
  const common = {
    '--sb1': t.sb1,
    '--sb2': t.sb2,
    '--bg1': t.bg1,
    '--bg2': t.bg2,
    '--primary': t.primary,
    '--gold': t.gold,
    // Light themes keep their hand-picked palette. Dark themes get series colors that are turned around the
    // color wheel from the theme color (before, the second line was only a paler tint of the first one).
    '--c1': t.chart[0],
    '--c2': light ? t.chart[1] : turn(t.chart[0], 150),
    '--c3': light ? t.chart[2] : turn(t.chart[0], 60, 4),
    '--c4': light ? t.chart[3] : turn(t.chart[0], 230, 2),
    // kept for older class names
    '--accent': t.primary,
    '--accent2': light ? `color-mix(in srgb, ${t.gold} 55%, #4a3210)` : t.gold,
  };
  if (light) {
    return {
      ...common,
      '--text': '#1b2433',
      '--muted': '#5d6675',
      '--faint': '#8b919b',
      '--surface': 'rgba(255, 252, 247, 0.92)',
      '--surface2': 'color-mix(in srgb, ' + t.bg2 + ' 55%, #fff)',
      '--line': 'rgba(60, 45, 25, 0.10)',
      '--line2': 'rgba(60, 45, 25, 0.18)',
      '--input': '#fffdf9',
      '--kpi-dark': `linear-gradient(135deg, ${t.primary}, color-mix(in srgb, ${t.primary} 75%, #000))`,
      '--kpi-light': `linear-gradient(135deg, #fffaf2, color-mix(in srgb, ${t.gold} 28%, #fff7ec))`,
      '--on-primary': '#ffffff',
      '--gold-soft': `color-mix(in srgb, ${t.gold} 28%, #fff8ee)`,
      '--gold-ink': `color-mix(in srgb, ${t.gold} 45%, #3b2a12)`,
      '--shadow': '0 8px 24px rgba(70, 50, 20, 0.08)',
      '--grid': 'rgba(60, 45, 25, 0.08)',
      '--scheme': 'light',
    };
  }
  return {
    ...common,
    '--text': '#e8eef5',
    '--muted': '#a1afc0',
    '--faint': '#6f7d90',
    '--surface': 'rgba(255, 255, 255, 0.05)',
    '--surface2': 'rgba(255, 255, 255, 0.08)',
    '--line': 'rgba(255, 255, 255, 0.09)',
    '--line2': 'rgba(255, 255, 255, 0.16)',
    '--input': 'rgba(0, 0, 0, 0.25)',
    '--kpi-dark': `linear-gradient(135deg, color-mix(in srgb, ${t.primary} 55%, ${t.bg2}), color-mix(in srgb, ${t.primary} 22%, ${t.bg1}))`,
    '--kpi-light': 'rgba(255, 255, 255, 0.06)',
    '--on-primary': '#ffffff',
    '--gold-soft': `color-mix(in srgb, ${t.primary} 22%, transparent)`,
    '--gold-ink': t.gold,
    '--shadow': '0 10px 30px rgba(0, 0, 0, 0.35)',
    '--grid': 'rgba(255, 255, 255, 0.07)',
    '--scheme': 'dark',
  };
}

export function applyTheme(slug: string): void {
  if (typeof document === 'undefined') return;
  const t = findTheme(slug);
  const root = document.documentElement;
  root.dataset.theme = t.slug;
  root.dataset.mode = t.mode;
  root.style.colorScheme = t.mode;
  const vars = themeVars(t.slug);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  try {
    localStorage.setItem('ma-theme', t.slug);
    localStorage.setItem('ma-theme-vars', JSON.stringify({ mode: t.mode, vars }));
  } catch {
    /* private mode */
  }
}
