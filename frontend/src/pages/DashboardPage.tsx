import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlarmClock, ArrowRight, Boxes, CircleDollarSign, FolderTree, PackageX, ShieldBan, ShoppingBasket, Tags } from 'lucide-react';
import { api } from '../api/client';
import type { BoycottStatus } from '../api/types';
import { ChartBox, useChartTheme } from '../components/charts';
import { GroceryHero, ProductThumb } from '../components/produce';
import { Empty, ErrorState, Skeleton, StatCard, Tabs, date, money, num, pct, useLoad } from '../components/ui';
import { ProductName } from '../components/badges';
import { locale } from '../i18n';

interface Group { id: number; name: string; nameAz: string; pct: number; nearestExpiration?: string; decidedAt?: string; products: number; originalValue: number; discountedValue: number }
interface Expiring { id: number; name: string; imageUrl?: string; category: string; categoryAz: string; boycottStatus: BoycottStatus; expirationDate: string; daysLeft: number; stock: number; discountPct: number; currentPrice: number; originalPrice: number }
export interface OverviewData {
  stats: { totalProducts: number; onSale: number; urgent: number; boycott: number; expired: number; categories: number; stockValue: number; retailValue: number; lowStock: number };
  activeDiscount: Group | null; discountGroups: Group[]; expiringSoon: Expiring[];
  dailySales: { date: string; revenue: number; units: number }[]; monthlySales: { month: string; revenue: number }[];
  categories: { name: string; nameAz: string; products: number }[]; salesSynthetic: boolean; hasSales: boolean;
}

export default function DashboardPage() {
  const { t, i18n } = useTranslation();
  const az = i18n.language === 'az';
  const nav = useNavigate();
  const ct = useChartTheme();
  const [range, setRange] = useState<'daily' | 'monthly'>('daily');
  const { data, error, loading, reload } = useLoad(() => api.get<OverviewData>('/api/dashboard/overview'), []);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const s = data?.stats;
  const ad = data?.activeDiscount;
  const sales = range === 'daily'
    ? (data?.dailySales ?? []).map(d => ({ label: new Date(`${d.date}T00:00:00`).toLocaleDateString(locale(), { day: '2-digit', month: 'short' }), revenue: d.revenue }))
    : (data?.monthlySales ?? []).map(d => ({ label: new Date(`${d.month}-01T00:00:00`).toLocaleDateString(locale(), { month: 'short', year: '2-digit' }), revenue: d.revenue }));

  return (
    <div className="space-y-5">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-[1.75rem] border border-sand/70 bg-gradient-to-br from-white via-cream to-sand/60 p-6 shadow-soft dark:border-forest-700 dark:from-forest-800 dark:via-forest-800 dark:to-forest-700 sm:p-8">
        <div className="grid items-center gap-6 lg:grid-cols-[1.1fr_1fr]">
          <div className="relative z-10 animate-fade-up">
            <span className="chip"><span className="h-1.5 w-1.5 rounded-full bg-leaf" />{t('fm.hero.badge')}</span>
            <h1 className="mt-4 font-display text-4xl font-extrabold leading-[1.05] tracking-tight text-forest dark:text-cream sm:text-5xl">
              {t('fm.hero.title1')}<br /><span className="text-leaf dark:text-matcha">{t('fm.hero.title2')}</span>
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed muted">{t('fm.hero.text')}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link to="/products" className="btn-primary">{t('fm.hero.ctaProducts')} <ArrowRight className="h-4 w-4" /></Link>
              <Link to="/discounts" className="btn-secondary">{t('fm.hero.ctaDiscounts')}</Link>
            </div>
          </div>
          <GroceryHero className="mx-auto w-full max-w-md drop-shadow-sm" />
        </div>
      </section>

      {/* KPIs - every number comes from the database */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        {loading && !s ? Array.from({ length: 7 }).map((_, i) => <div key={i} className="card h-[92px] skeleton" />) : s && <>
          <StatCard label={t('fm.kpi.total')} value={num(s.totalProducts)} icon={<ShoppingBasket className="h-5 w-5" />} onClick={() => nav('/products')} />
          <StatCard label={t('fm.kpi.onSale')} value={num(s.onSale)} icon={<Tags className="h-5 w-5" />} tone="green" onClick={() => nav('/discounts')} />
          <StatCard label={t('fm.kpi.urgent')} value={num(s.urgent)} icon={<AlarmClock className="h-5 w-5" />} tone="orange" hint={t('fm.kpi.urgentHint')} onClick={() => nav('/expiration')} />
          <StatCard label={t('fm.kpi.boycott')} value={num(s.boycott)} icon={<ShieldBan className="h-5 w-5" />} tone="red" onClick={() => nav('/boycott')} />
          <StatCard label={t('fm.kpi.expired')} value={num(s.expired)} icon={<PackageX className="h-5 w-5" />} tone="red" onClick={() => nav('/expiration')} />
          <StatCard label={t('fm.kpi.categories')} value={num(s.categories)} icon={<FolderTree className="h-5 w-5" />} onClick={() => nav('/categories')} />
          <StatCard label={t('fm.kpi.stockValue')} value={money(s.stockValue)} icon={<CircleDollarSign className="h-5 w-5" />} tone="green" hint={t('fm.kpi.stockValueHint')} onClick={() => nav('/inventory')} />
        </>}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_1.6fr]">
        {/* Active discount */}
        <section className="relative overflow-hidden rounded-2xl bg-forest p-6 text-cream shadow-lift">
          <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-matcha/20" aria-hidden />
          <div className="relative">
            <div className="text-xs font-bold uppercase tracking-wider text-matcha">{t('fm.activeDiscount')}</div>
            {!data ? <div className="mt-4 h-24 rounded-xl bg-white/10" /> : !ad ? (
              <div className="mt-4">
                <div className="font-display text-2xl font-extrabold">{t('fm.noActiveDiscount')}</div>
                <p className="mt-2 text-sm text-cream/70">{t('fm.noActiveDiscountText')}</p>
              </div>
            ) : (
              <>
                <div className="mt-3 flex items-end gap-3">
                  <div className="font-display text-6xl font-extrabold leading-none">{pct(ad.pct)}</div>
                  <div className="pb-1 text-sm text-cream/80">{t('fm.off')}</div>
                </div>
                <div className="mt-3 text-lg font-bold">{az ? ad.nameAz : ad.name}</div>
                <div className="mt-1 text-sm text-cream/70">{t('fm.groupLine', { n: ad.products, date: date(ad.nearestExpiration) })}</div>
                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-xl bg-white/10 p-3"><div className="text-[11px] text-cream/60">{t('fm.originalValue')}</div><div className="font-bold line-through decoration-cream/50">{money(ad.originalValue)}</div></div>
                  <div className="rounded-xl bg-matcha/25 p-3"><div className="text-[11px] text-cream/70">{t('fm.discountedValue')}</div><div className="font-bold">{money(ad.discountedValue)}</div></div>
                </div>
              </>
            )}
            {data && data.discountGroups.filter(g => g.pct > 0).length > 1 && (
              <div className="mt-4 space-y-1.5">
                {data.discountGroups.filter(g => g.pct > 0 && g.id !== ad?.id).slice(0, 3).map(g => (
                  <div key={g.id} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-1.5 text-sm"><span>{az ? g.nameAz : g.name}</span><span className="font-bold text-matcha">−{pct(g.pct)}</span></div>
                ))}
              </div>
            )}
            <Link to="/discounts" className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-matcha hover:text-cream">{t('fm.howDecided')} <ArrowRight className="h-4 w-4" /></Link>
          </div>
        </section>

        {/* Expiring soon */}
        <section className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="section-title">{t('fm.expiringSoon')}</h2>
            <Link to="/expiration" className="text-sm font-semibold text-leaf hover:underline">{t('fm.viewAll')}</Link>
          </div>
          {!data ? <Skeleton rows={3} /> : data.expiringSoon.length === 0 ? <Empty>{t('fm.nothingExpiring')}</Empty> : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.expiringSoon.slice(0, 6).map(p => {
                const boy = p.boycottStatus === 'RESTRICTED' || p.boycottStatus === 'FLAGGED';
                const tone = p.daysLeft <= 1 ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' : p.daysLeft <= 3 ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300' : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-200';
                return (
                  <div key={`${p.id}-${p.expirationDate}`} className="card-flat flex gap-3 p-3">
                    <ProductThumb src={p.imageUrl} category={p.category} size={52} alt={p.name} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm" title={p.name}><ProductName name={p.name} status={p.boycottStatus} showLabel={false} /></div>
                      <div className="truncate text-xs muted">{az ? p.categoryAz : p.category} · {t('fm.units', { n: num(p.stock) })}</div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className={`badge ${tone}`}>{p.daysLeft === 0 ? t('fm.today') : t('fm.daysLeft', { count: p.daysLeft })}</span>
                        {boy ? <span className="badge bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">{t('fm.noDiscountBoycott')}</span>
                          : p.discountPct > 0 ? <span className="badge bg-leaf/15 text-leaf dark:text-matcha">−{pct(p.discountPct)} · {money(p.currentPrice)}</span> : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <section className="card p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="section-title">{t('fm.salesTitle')}</h2>
              {data?.salesSynthetic && <div className="mt-0.5 text-xs font-semibold text-orange-700 dark:text-orange-300">{t('fm.syntheticSales')}</div>}
            </div>
            <Tabs value={range} onChange={setRange} items={[{ id: 'daily', label: t('fm.daily') }, { id: 'monthly', label: t('fm.monthly') }]} />
          </div>
          {!data ? <Skeleton rows={5} /> : !data.hasSales && range === 'daily' ? <Empty>{t('fm.noSales')}</Empty> : sales.length === 0 ? <Empty>{t('fm.noSales')}</Empty> : (
            <ChartBox height={280}>
              <ResponsiveContainer>
                <AreaChart data={sales} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs><linearGradient id="fmRev" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={ct.brand} stopOpacity={0.28} /><stop offset="1" stopColor={ct.brand} stopOpacity={0} /></linearGradient></defs>
                  <CartesianGrid stroke={ct.grid} vertical={false} />
                  <XAxis dataKey="label" tick={ct.tick} tickLine={false} axisLine={false} minTickGap={16} />
                  <YAxis tick={ct.tick} tickLine={false} axisLine={false} width={56} tickFormatter={v => num(v)} />
                  <Tooltip {...ct.tooltip} formatter={(v: number) => [money(v), t('fm.revenue')]} />
                  <Area type="monotone" dataKey="revenue" stroke={ct.brand} strokeWidth={2} fill="url(#fmRev)" activeDot={{ r: 5, strokeWidth: 2, stroke: ct.surface }} />
                </AreaChart>
              </ResponsiveContainer>
            </ChartBox>
          )}
        </section>
        <section className="card p-5">
          <h2 className="section-title mb-3">{t('fm.productsByCategory')}</h2>
          {!data ? <Skeleton rows={5} /> : data.categories.length === 0 ? <Empty /> : (
            <ChartBox height={Math.max(200, data.categories.slice(0, 8).length * 34)}>
              <ResponsiveContainer>
                <BarChart data={data.categories.slice(0, 8).map(c => ({ name: az ? c.nameAz : c.name, products: c.products }))} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid stroke={ct.grid} horizontal={false} />
                  <XAxis type="number" tick={ct.tick} tickLine={false} axisLine={false} allowDecimals={false} />
                  <YAxis type="category" dataKey="name" tick={ct.tick} tickLine={false} axisLine={false} width={110} />
                  <Tooltip {...ct.tooltip} cursor={{ fill: ct.brandSoft }} formatter={(v: number) => [num(v), t('fm.kpi.total')]} />
                  <Bar dataKey="products" fill={ct.brand} radius={[0, 4, 4, 0]} barSize={16} />
                </BarChart>
              </ResponsiveContainer>
            </ChartBox>
          )}
          {s && s.lowStock > 0 && (
            <Link to="/inventory" className="mt-3 flex items-center gap-2 rounded-xl bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-800 dark:bg-orange-950/40 dark:text-orange-200"><Boxes className="h-4 w-4" />{t('fm.lowStockLine', { n: s.lowStock })}</Link>
          )}
        </section>
      </div>
    </div>
  );
}
