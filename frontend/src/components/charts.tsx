import type { ReactNode } from 'react';
import { useTheme } from '../theme/ThemeContext';

/** Validated categorical palette (fixed order, never cycled) — light / dark steps. */
const SERIES_LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const SERIES_DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
/** Status colours are reserved for state (always shown with a text label). */
export const STATUS = { good: '#16a34a', warning: '#f59e0b', serious: '#ea580c', critical: '#dc2626', neutral: '#94a3b8' };

export function useChartTheme() {
  const { theme } = useTheme();
  const dark = theme === 'dark';
  return {
    series: dark ? SERIES_DARK : SERIES_LIGHT,
    /** Market AI single-series colour: Green on light, Matcha on dark (one series needs no categorical hue). */
    brand: dark ? '#A3B18A' : '#588157',
    brandSoft: dark ? 'rgba(163,177,138,.18)' : 'rgba(88,129,87,.14)',
    grid: dark ? '#344E41' : '#E6E3DA',
    axis: dark ? '#b9c0ae' : '#5f6f63',
    surface: dark ? '#263A30' : '#ffffff',
    tooltip: {
      contentStyle: {
        background: dark ? '#1D2B23' : '#ffffff', border: `1px solid ${dark ? '#3A5A40' : '#DAD7CD'}`,
        borderRadius: 12, fontSize: 12, color: dark ? '#F4F1EA' : '#1D2B23', boxShadow: '0 8px 24px -12px rgba(52,78,65,.35)',
      },
      labelStyle: { color: dark ? '#F4F1EA' : '#1D2B23', fontWeight: 700 },
      itemStyle: { color: dark ? '#F4F1EA' : '#1D2B23' },
    },
    tick: { fill: dark ? '#b9c0ae' : '#5f6f63', fontSize: 11 },
  };
}

export function ChartBox({ height = 260, children }: { height?: number; children: ReactNode }) {
  return <div style={{ width: '100%', height }}>{children}</div>;
}
