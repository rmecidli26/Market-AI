import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api/client';
import { Alert, Section, Spinner, errorText, money, num } from '../components/ui';
import { ChartBox, STATUS, useChartTheme } from '../components/charts';
import { locale } from '../i18n';

interface Analytics {
  weeklySales: { period: string; revenue: number; units: number }[];
  monthlySales: { period: string; revenue: number; units: number }[];
  demandTrend: { period: string; category: string; units: number }[];
  revenueDiscount: { period: string; fullPriceRevenue: number; actualRevenue: number; discountedRevenue: number; discountedUnits: number }[];
  foodWaste: { period: string; wastedUnits: number; wastedValue: number; rescuedUnits: number }[];
}

export default function AnalyticsPage() {
  const { t } = useTranslation();
  const ct = useChartTheme();
  const [d, setD] = useState<Analytics | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.get<Analytics>('/api/dashboard/analytics?months=12').then(setD).catch(e => setErr(errorText(t, e))); }, [t]);

  const trend = useMemo(() => {
    if (!d) return { rows: [] as Record<string, number | string>[], cats: [] as string[] };
    // Top 5 categories by volume; the rest folds into "Other" (never more hues than the palette).
    const totals = new Map<string, number>();
    d.demandTrend.forEach(r => totals.set(r.category, (totals.get(r.category) ?? 0) + Number(r.units)));
    const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c]) => c);
    const by = new Map<string, Record<string, number | string>>();
    d.demandTrend.forEach(r => {
      const key = top.includes(r.category) ? r.category : 'Other';
      const row = by.get(r.period) ?? { period: r.period };
      row[key] = Number(row[key] ?? 0) + Number(r.units);
      by.set(r.period, row);
    });
    const cats = totals.size > 5 ? [...top, 'Other'] : top;
    return { rows: [...by.values()], cats };
  }, [d]);

  if (err) return <Alert>{err}</Alert>;
  if (!d) return <Spinner />;
  const month = (v: string) => new Date(`${v}T00:00:00`).toLocaleDateString(locale(), { month: 'short', year: '2-digit' });
  const day = (v: string) => new Date(`${v}T00:00:00`).toLocaleDateString(locale(), { day: '2-digit', month: 'short' });
  const axes = (fmt: (v: string) => string) => (<>
    <CartesianGrid stroke={ct.grid} vertical={false} />
    <XAxis dataKey="period" tickFormatter={fmt} tick={ct.tick} axisLine={false} tickLine={false} minTickGap={16} />
    <YAxis tick={ct.tick} axisLine={false} tickLine={false} width={60} />
  </>);
  const legend = <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" />;

  return (
    <div className="space-y-5">
      <h1 className="page-title">{t('analytics.title')}</h1>
      <div className="grid gap-5 xl:grid-cols-2">
        <Section title={t('analytics.weekly')}>
          <ChartBox><ResponsiveContainer><BarChart data={d.weeklySales} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            {axes(day)}
            <Tooltip {...ct.tooltip} labelFormatter={v => day(String(v))} formatter={(v: unknown) => [money(Number(v)), t('dash.revenue')]} />
            <Bar dataKey="revenue" fill={ct.series[0]} radius={[4, 4, 0, 0]} barSize={16} />
          </BarChart></ResponsiveContainer></ChartBox>
        </Section>
        <Section title={t('analytics.monthly')}>
          <ChartBox><ResponsiveContainer><BarChart data={d.monthlySales} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            {axes(month)}
            <Tooltip {...ct.tooltip} labelFormatter={v => month(String(v))} formatter={(v: unknown) => [money(Number(v)), t('dash.revenue')]} />
            <Bar dataKey="revenue" fill={ct.series[0]} radius={[4, 4, 0, 0]} barSize={22} />
          </BarChart></ResponsiveContainer></ChartBox>
        </Section>
      </div>
      <Section title={t('analytics.demandTrend')}>
        <ChartBox height={300}><ResponsiveContainer><LineChart data={trend.rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          {axes(day)}
          <Tooltip {...ct.tooltip} labelFormatter={v => day(String(v))} formatter={(v: unknown, n) => [num(Number(v)), n]} />
          {legend}
          {trend.cats.map((c, i) => <Line key={c} type="monotone" dataKey={c} stroke={ct.series[i]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />)}
        </LineChart></ResponsiveContainer></ChartBox>
      </Section>
      <div className="grid gap-5 xl:grid-cols-2">
        <Section title={t('analytics.revenueDiscount')}>
          <ChartBox height={280}><ResponsiveContainer><BarChart data={d.revenueDiscount} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
            {axes(month)}
            <Tooltip {...ct.tooltip} labelFormatter={v => month(String(v))} formatter={(v: unknown, n) => [money(Number(v)), n]} />
            {legend}
            <Bar dataKey="fullPriceRevenue" name={t('analytics.fullPrice')} fill={ct.series[0]} radius={[4, 4, 0, 0]} barSize={12} />
            <Bar dataKey="actualRevenue" name={t('analytics.actual')} fill={ct.series[1]} radius={[4, 4, 0, 0]} barSize={12} />
          </BarChart></ResponsiveContainer></ChartBox>
        </Section>
        <Section title={t('analytics.foodWaste')}>
          <ChartBox height={280}><ResponsiveContainer><BarChart data={d.foodWaste} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
            {axes(month)}
            <Tooltip {...ct.tooltip} labelFormatter={v => month(String(v))} formatter={(v: unknown, n) => [num(Number(v)), n]} />
            {legend}
            <Bar dataKey="rescuedUnits" name={t('analytics.rescued')} fill={STATUS.good} radius={[4, 4, 0, 0]} barSize={12} />
            <Bar dataKey="wastedUnits" name={t('analytics.wasted')} fill={STATUS.critical} radius={[4, 4, 0, 0]} barSize={12} />
          </BarChart></ResponsiveContainer></ChartBox>
        </Section>
      </div>
    </div>
  );
}
