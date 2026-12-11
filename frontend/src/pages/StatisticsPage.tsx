import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart,
  Tooltip, XAxis, YAxis, ZAxis,
} from 'recharts';
import { Download, FileSpreadsheet, FilterX, X } from 'lucide-react';
import { api, qs } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { ChartBox, useChartTheme } from '../components/charts';
import { Alert, Spinner, errorText, money, num } from '../components/ui';

/* Fact row (arrays keep the payload small): see backend app/stats.py COLUMNS */
type Row = [string, number, string, string, number, number, number, number, number, number, number, number, number | null, number | null, number | null];
const C = { date: 0, product: 1, cat: 2, boycott: 3, units: 4, rev: 5, cost: 6, profit: 7, profitNd: 8, disc: 9, discAmt: 10, dow: 11, temp: 12, rain: 13, cust: 14 } as const;
interface Facts {
  from: string; to: string; rows: Row[]; products: { id: number; name: string; category: string; boycott: string }[];
  categories: { name: string; nameAz: string }[]; waste: { date: string; productId: number; category: string; units: number; cost: number }[];
  hourly: { hour: number; weekend: boolean; customers: number }[]; synthetic: boolean; note: string;
}
type Gran = 'day' | 'week' | 'month';
interface Filters { period?: string; category?: string; product?: number; discounted?: boolean; dow?: number }
type Dim = keyof Filters;

const isoWeekStart = (d: string) => { const x = new Date(`${d}T00:00:00`); const w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); return x.toISOString().slice(0, 10); };
const bucket = (d: string, g: Gran) => (g === 'day' ? d : g === 'week' ? isoWeekStart(d) : d.slice(0, 7));
const sum = (rows: Row[], i: number) => rows.reduce((a, r) => a + (Number(r[i]) || 0), 0);

/** Power BI style: every chart filters every other chart. Click a bar / point to filter, click again to clear. */
export default function StatisticsPage() {
  const { t, i18n } = useTranslation();
  const ct = useChartTheme();
  const { preferences } = useAuth();
  const [months, setMonths] = useState(12);
  const [gran, setGran] = useState<Gran>('month');
  const [data, setData] = useState<Facts | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [f, setF] = useState<Filters>({});
  const az = i18n.language === 'az';

  useEffect(() => {
    setData(null);
    const to = new Date();
    const from = new Date(to); from.setMonth(from.getMonth() - months); from.setDate(from.getDate() + 1);
    api.get<Facts>(`/api/stats/facts${qs({ from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) })}`).then(setData).catch(setError);
  }, [months]);

  const base: Row[] = useMemo(() => (data?.rows ?? []).filter(r => preferences.showBoycott || (r[C.boycott] !== 'RESTRICTED' && r[C.boycott] !== 'FLAGGED')), [data, preferences.showBoycott]);
  const pass = (r: Row, skip?: Dim) =>
    (skip === 'period' || !f.period || bucket(r[C.date], gran) === f.period) &&
    (skip === 'category' || !f.category || r[C.cat] === f.category) &&
    (skip === 'product' || !f.product || r[C.product] === f.product) &&
    (skip === 'discounted' || f.discounted === undefined || (r[C.disc] > 0) === f.discounted) &&
    (skip === 'dow' || !f.dow || r[C.dow] === f.dow);
  const rowsFor = (skip?: Dim) => base.filter(r => pass(r, skip));
  const all = rowsFor();
  const toggle = <K extends Dim>(k: K, v: Filters[K]) => setF(p => ({ ...p, [k]: p[k] === v ? undefined : v }));
  const catLabel = (n: string) => (az ? data?.categories.find(c => c.name === n)?.nameAz ?? n : n);
  const prodName = (id: number) => data?.products.find(p => p.id === id)?.name ?? String(id);
  const dowNames = az ? ['B.e', 'Ç.a', 'Ç', 'C.a', 'C', 'Ş', 'B'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  // ---- aggregates (each chart ignores its own filter so the selection stays visible, Power BI style)
  const trend = (() => {
    const m = new Map<string, { k: string; revenue: number; profit: number; profitNd: number; units: number }>();
    rowsFor('period').forEach(r => {
      const k = bucket(r[C.date], gran);
      const a = m.get(k) ?? { k, revenue: 0, profit: 0, profitNd: 0, units: 0 };
      a.revenue += r[C.rev]; a.profit += r[C.profit]; a.profitNd += r[C.profitNd]; a.units += r[C.units];
      m.set(k, a);
    });
    return [...m.values()].sort((a, b) => a.k.localeCompare(b.k)).map(x => ({ ...x, revenue: +x.revenue.toFixed(2), profit: +x.profit.toFixed(2), profitNd: +x.profitNd.toFixed(2) }));
      })();
  const byCat = (() => group(rowsFor('category'), r => r[C.cat]).map(([k, rs]) => ({ k, label: catLabel(k), revenue: +sum(rs, C.rev).toFixed(2), profit: +sum(rs, C.profit).toFixed(2) })).sort((a, b) => b.revenue - a.revenue))();
  const byDisc = (() => [true, false].map(d => { const rs = rowsFor('discounted').filter(r => (r[C.disc] > 0) === d); return { k: d, label: d ? t('stats.withDiscount') : t('stats.fullPrice'), revenue: +sum(rs, C.rev).toFixed(2), profit: +sum(rs, C.profit).toFixed(2), units: sum(rs, C.units) }; }))();
  const byDow = (() => [1, 2, 3, 4, 5, 6, 7].map(d => { const rs = rowsFor('dow').filter(r => r[C.dow] === d); return { k: d, label: dowNames[d - 1], units: sum(rs, C.units), revenue: +sum(rs, C.rev).toFixed(2) }; }))();
  const top = (() => group(rowsFor('product'), r => r[C.product]).map(([k, rs]) => ({ k: Number(k), label: prodName(Number(k)), profit: +sum(rs, C.profit).toFixed(2), boycott: rs[0][C.boycott] })).sort((a, b) => b.profit - a.profit).slice(0, 10))();
  const weather = (() => group(all, r => r[C.date]).map(([d, rs]) => ({ date: d, temp: rs[0][C.temp], revenue: +sum(rs, C.rev).toFixed(2), customers: rs[0][C.cust] })).filter(x => x.temp !== null))();
  const hourly = useMemo(() => {
    const m = new Map<number, { hour: number; weekday: number; weekend: number }>();
    (data?.hourly ?? []).forEach(h => { const a = m.get(h.hour) ?? { hour: h.hour, weekday: 0, weekend: 0 }; a[h.weekend ? 'weekend' : 'weekday'] += h.customers; m.set(h.hour, a); });
    return [...m.values()].sort((a, b) => a.hour - b.hour);
  }, [data]);

  const k = { revenue: sum(all, C.rev), profit: sum(all, C.profit), profitNd: sum(all, C.profitNd), units: sum(all, C.units), discount: sum(all, C.discAmt) };
  const waste = (data?.waste ?? []).filter(w => (!f.category || w.category === f.category) && (!f.product || w.productId === f.product) && (!f.period || bucket(w.date, gran) === f.period)).reduce((a, w) => a + w.cost, 0);
  const effect = k.profit - k.profitNd;
  const sel = (on: boolean) => (on ? 1 : 0.35);
  const anyF = Object.values(f).some(v => v !== undefined);
  const exp = (format: 'xlsx' | 'csv') => api.download(`/api/stats/export${qs({ format, lang: i18n.language })}`, `market-ai-statistics.${format}`).catch(e => setError(e));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">{t('stats.title')}</h1>
          <p className="muted text-sm">{t('stats.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => exp('xlsx')}><FileSpreadsheet className="h-4 w-4" /> Excel</button>
          <button className="btn-secondary" onClick={() => exp('csv')}><Download className="h-4 w-4" /> CSV</button>
          <button className="btn-secondary" onClick={() => api.download('/api/stats/powerbi', 'market-ai.pbids').catch(setError)}><Download className="h-4 w-4" /> Power BI</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Seg value={gran} onChange={setGran} items={[['day', t('stats.daily')], ['week', t('stats.weekly')], ['month', t('stats.monthly')]]} />
        <select className="input w-auto" value={months} onChange={e => { setMonths(Number(e.target.value)); setF({}); }} aria-label={t('wh.period')}>
          {[1, 3, 6, 12, 24].map(m => <option key={m} value={m}>{t('stats.lastMonths', { n: m })}</option>)}
        </select>
        {anyF && (
          <div className="flex flex-wrap items-center gap-2">
            {f.period && <Chip onClear={() => setF({ ...f, period: undefined })}>{f.period}</Chip>}
            {f.category && <Chip onClear={() => setF({ ...f, category: undefined })}>{catLabel(f.category)}</Chip>}
            {f.product && <Chip onClear={() => setF({ ...f, product: undefined })}>{prodName(f.product)}</Chip>}
            {f.discounted !== undefined && <Chip onClear={() => setF({ ...f, discounted: undefined })}>{f.discounted ? t('stats.withDiscount') : t('stats.fullPrice')}</Chip>}
            {f.dow && <Chip onClear={() => setF({ ...f, dow: undefined })}>{dowNames[f.dow - 1]}</Chip>}
            <button className="btn-ghost text-xs" onClick={() => setF({})}><FilterX className="h-4 w-4" /> {t('stats.clear')}</button>
          </div>
        )}
        <span className="ml-auto text-xs muted">{t('stats.clickHint')}</span>
      </div>

      {error ? <Alert>{errorText(t, error)}</Alert> : null}
      {data?.synthetic && <Alert kind="warning">{t('stats.synthetic')}</Alert>}
      {!data ? <Spinner /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <Kpi label={t('stats.revenue')} value={money(k.revenue)} />
            <Kpi label={t('stats.profit')} value={money(k.profit)} tone={k.profit >= 0 ? 'good' : 'bad'} />
            <Kpi label={t('stats.profitNd')} value={money(k.profitNd)} hint={t('stats.estimate')} />
            <Kpi label={t('stats.effect')} value={`${effect >= 0 ? '+' : ''}${money(effect)}`} tone={effect >= 0 ? 'good' : 'bad'} hint={effect >= 0 ? t('stats.effectGood') : t('stats.effectBad')} />
            <Kpi label={t('stats.discountGiven')} value={money(k.discount)} />
            <Kpi label={t('stats.waste')} value={money(waste)} tone="bad" />
          </div>

          <Panel title={t('stats.trendTitle')} wide>
            <ChartBox height={300}>
              <ResponsiveContainer>
                <ComposedChart data={trend} onClick={(s: { activeLabel?: string } | null) => s?.activeLabel && toggle('period', s.activeLabel)}>
                  <CartesianGrid stroke={ct.grid} vertical={false} />
                  <XAxis dataKey="k" tick={ct.tick} minTickGap={16} />
                  <YAxis tick={ct.tick} width={60} />
                  <Tooltip {...ct.tooltip} formatter={(v: number) => money(v)} />
                  <Legend />
                  <Bar dataKey="revenue" name={t('stats.revenue')} fill={ct.series[0]} radius={[4, 4, 0, 0]}>
                    {trend.map(x => <Cell key={x.k} fillOpacity={!f.period || f.period === x.k ? 0.35 : 0.12} />)}
                  </Bar>
                  <Line dataKey="profit" name={t('stats.profit')} stroke={ct.series[2]} strokeWidth={2} dot={false} />
                  <Line dataKey="profitNd" name={t('stats.profitNd')} stroke={ct.series[1]} strokeWidth={2} strokeDasharray="5 4" dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </ChartBox>
          </Panel>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title={t('stats.byCategory')}>
              <ChartBox height={Math.max(220, byCat.length * 30)}>
                <ResponsiveContainer>
                  <BarChart data={byCat} layout="vertical" margin={{ left: 10 }}>
                    <CartesianGrid stroke={ct.grid} horizontal={false} />
                    <XAxis type="number" tick={ct.tick} />
                    <YAxis type="category" dataKey="label" tick={ct.tick} width={110} />
                    <Tooltip {...ct.tooltip} formatter={(v: number) => money(v)} />
                    <Legend />
                    <Bar dataKey="revenue" name={t('stats.revenue')} fill={ct.series[0]} radius={[0, 4, 4, 0]} onClick={(d: { k: string }) => toggle('category', d.k)} cursor="pointer">
                      {byCat.map(x => <Cell key={x.k} fillOpacity={sel(!f.category || f.category === x.k)} />)}
                    </Bar>
                    <Bar dataKey="profit" name={t('stats.profit')} fill={ct.series[2]} radius={[0, 4, 4, 0]} onClick={(d: { k: string }) => toggle('category', d.k)} cursor="pointer">
                      {byCat.map(x => <Cell key={x.k} fillOpacity={sel(!f.category || f.category === x.k)} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </ChartBox>
            </Panel>

            <Panel title={t('stats.discountVsFull')}>
              <ChartBox height={260}>
                <ResponsiveContainer>
                  <BarChart data={byDisc}>
                    <CartesianGrid stroke={ct.grid} vertical={false} />
                    <XAxis dataKey="label" tick={ct.tick} />
                    <YAxis tick={ct.tick} width={60} />
                    <Tooltip {...ct.tooltip} formatter={(v: number) => money(v)} />
                    <Legend />
                    <Bar dataKey="revenue" name={t('stats.revenue')} fill={ct.series[0]} radius={[4, 4, 0, 0]} onClick={(d: { k: boolean }) => toggle('discounted', d.k)} cursor="pointer">
                      {byDisc.map(x => <Cell key={String(x.k)} fillOpacity={sel(f.discounted === undefined || f.discounted === x.k)} />)}
                    </Bar>
                    <Bar dataKey="profit" name={t('stats.profit')} fill={ct.series[2]} radius={[4, 4, 0, 0]} onClick={(d: { k: boolean }) => toggle('discounted', d.k)} cursor="pointer">
                      {byDisc.map(x => <Cell key={String(x.k)} fillOpacity={sel(f.discounted === undefined || f.discounted === x.k)} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </ChartBox>
              <p className="mt-2 text-xs muted">{t('stats.discountNote')}</p>
            </Panel>

            <Panel title={t('stats.byWeekday')}>
              <ChartBox height={240}>
                <ResponsiveContainer>
                  <BarChart data={byDow}>
                    <CartesianGrid stroke={ct.grid} vertical={false} />
                    <XAxis dataKey="label" tick={ct.tick} />
                    <YAxis tick={ct.tick} width={50} />
                    <Tooltip {...ct.tooltip} />
                    <Bar dataKey="units" name={t('stats.units')} radius={[4, 4, 0, 0]} onClick={(d: { k: number }) => toggle('dow', d.k)} cursor="pointer">
                      {byDow.map(x => <Cell key={x.k} fill={x.k >= 6 ? ct.series[1] : ct.series[0]} fillOpacity={sel(!f.dow || f.dow === x.k)} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </ChartBox>
              <p className="mt-2 text-xs muted">{t('stats.weekendNote')}</p>
            </Panel>

            <Panel title={t('stats.topProducts')}>
              <ChartBox height={300}>
                <ResponsiveContainer>
                  <BarChart data={top} layout="vertical" margin={{ left: 10 }}>
                    <CartesianGrid stroke={ct.grid} horizontal={false} />
                    <XAxis type="number" tick={ct.tick} />
                    <YAxis type="category" dataKey="label" tick={ct.tick} width={150} />
                    <Tooltip {...ct.tooltip} formatter={(v: number) => money(v)} />
                    <Bar dataKey="profit" name={t('stats.profit')} radius={[0, 4, 4, 0]} onClick={(d: { k: number }) => toggle('product', d.k)} cursor="pointer">
                      {top.map(x => <Cell key={x.k} fill={x.boycott === 'RESTRICTED' || x.boycott === 'FLAGGED' ? '#dc2626' : '#16a34a'} fillOpacity={sel(!f.product || f.product === x.k)} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </ChartBox>
              <p className="mt-2 text-xs muted">{t('stats.topNote')}</p>
            </Panel>

            <Panel title={t('stats.weather')}>
              {weather.length === 0 ? <p className="muted text-sm">{t('stats.noWeather')}</p> : (
                <ChartBox height={260}>
                  <ResponsiveContainer>
                    <ScatterChart>
                      <CartesianGrid stroke={ct.grid} />
                      <XAxis type="number" dataKey="temp" name="°C" unit="°C" tick={ct.tick} />
                      <YAxis type="number" dataKey="revenue" name={t('stats.revenue')} tick={ct.tick} width={60} />
                      <ZAxis range={[24, 24]} />
                      <Tooltip {...ct.tooltip} cursor={{ strokeDasharray: '3 3' }} />
                      <Scatter data={weather} fill={ct.series[0]} fillOpacity={0.55} />
                    </ScatterChart>
                  </ResponsiveContainer>
                </ChartBox>
              )}
            </Panel>

            <Panel title={t('stats.hourly')}>
              {hourly.length === 0 ? <p className="muted text-sm">{t('stats.noHourly')}</p> : (
                <ChartBox height={260}>
                  <ResponsiveContainer>
                    <LineChart data={hourly}>
                      <CartesianGrid stroke={ct.grid} vertical={false} />
                      <XAxis dataKey="hour" tick={ct.tick} tickFormatter={(h: number) => `${h}:00`} />
                      <YAxis tick={ct.tick} width={55} />
                      <Tooltip {...ct.tooltip} labelFormatter={(h: number) => `${h}:00`} />
                      <Legend />
                      <Line dataKey="weekday" name={t('stats.weekdays')} stroke={ct.series[0]} strokeWidth={2} dot={false} />
                      <Line dataKey="weekend" name={t('stats.weekends')} stroke={ct.series[1]} strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </ChartBox>
              )}
            </Panel>
          </div>
          <p className="text-xs muted">{t('stats.footer', { units: num(k.units) })}</p>
          <details className="card p-4 text-sm"><summary className="cursor-pointer font-semibold">{t('stats.powerbiHow')}</summary><ol className="mt-2 list-decimal space-y-1 pl-5">{(t('stats.powerbiSteps', { returnObjects: true }) as string[]).map((s, i) => <li key={i}>{s}</li>)}</ol></details>
        </>
      )}
    </div>
  );
}

function group<T>(rows: T[], key: (r: T) => string | number): [string, T[]][] {
  const m = new Map<string, T[]>();
  rows.forEach(r => { const k = String(key(r)); const a = m.get(k); if (a) a.push(r); else m.set(k, [r]); });
  return [...m.entries()];
}

function Seg<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <div className="inline-flex rounded-lg border border-slate-300 p-1 dark:border-navy-700" role="tablist">
      {items.map(([v, l]) => <button key={v} role="tab" aria-selected={value === v} className={value === v ? 'btn-primary px-3 py-1' : 'btn-ghost px-3 py-1'} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

function Chip({ children, onClear }: { children: ReactNode; onClear: () => void }) {
  return <span className="inline-flex items-center gap-1 rounded-full bg-navy-100 px-3 py-1 text-xs font-semibold text-navy-800 dark:bg-navy-800 dark:text-navy-100">{children}<button onClick={onClear} aria-label="x"><X className="h-3 w-3" /></button></span>;
}

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="card p-4">
      <div className="text-xs muted">{label}</div>
      <div className={`mt-1 text-xl font-bold ${tone === 'good' ? 'text-green-700 dark:text-green-400' : tone === 'bad' ? 'text-red-600 dark:text-red-400' : ''}`}>{value}</div>
      {hint && <div className="text-[11px] muted">{hint}</div>}
    </div>
  );
}

function Panel({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return <section className={`card p-4 ${wide ? '' : ''}`}><h2 className="mb-3 text-sm font-semibold">{title}</h2>{children}</section>;
}
