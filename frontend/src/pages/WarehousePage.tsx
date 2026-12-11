import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { PackagePlus, Search } from 'lucide-react';
import { api, qs } from '../api/client';
import type { BoycottStatus, ExpirationStatus } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { BoycottLegend, ExpiryBadge, ProductName } from '../components/badges';
import { Alert, Empty, Spinner, date, errorText, money, num } from '../components/ui';

interface Item {
  id: number; code: string; barcode?: string; name: string; brand?: string; category: string; categoryAz: string;
  boycottStatus: BoycottStatus; stock: number; reorderLevel?: number; lowStock: boolean; costPrice: number; currentPrice: number;
  stockValue: number; expirationDate?: string; expirationStatus: ExpirationStatus; unitsSold: number; revenue: number;
  lastSold?: string; received: number; lastReceived?: string; sold: boolean; synthetic: boolean;
}
interface Overview { from: string; to: string; counts: { all: number; sold: number; unsold: number }; items: Item[] }
type Filter = 'all' | 'sold' | 'unsold';

/** Every product in the warehouse - uploaded or earlier - with its codes; one click splits sold / unsold. */
export default function WarehousePage() {
  const { t, i18n } = useTranslation();
  const { preferences } = useAuth();
  const [filter, setFilter] = useState<Filter>('all');
  const [days, setDays] = useState(30);
  const [q, setQ] = useState('');
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    const to = new Date();
    const from = new Date(Date.now() - (days - 1) * 864e5);
    const id = window.setTimeout(() => {
      api.get<Overview>(`/api/warehouse${qs({ filter, from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), q, showBoycott: preferences.showBoycott })}`)
        .then(d => { setData(d); setError(null); }).catch(setError);
    }, 200);
    return () => window.clearTimeout(id);
  }, [filter, days, q, preferences.showBoycott]);

  const az = i18n.language === 'az';
  const totals = data?.items.reduce((a, i) => ({ stock: a.stock + i.stock, value: a.value + i.stockValue, sold: a.sold + Number(i.unitsSold) }), { stock: 0, value: 0, sold: 0 });
  const tabs: { k: Filter; label: string; cls: string }[] = [
    { k: 'all', label: t('wh.all'), cls: '' },
    { k: 'sold', label: t('wh.sold'), cls: 'text-green-700 dark:text-green-400' },
    { k: 'unsold', label: t('wh.unsold'), cls: 'text-orange-700 dark:text-orange-400' },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">{t('wh.title')}</h1>
          <p className="muted text-sm">{t('wh.subtitle')}</p>
        </div>
        <Link to="/warehouse/add" className="btn-primary"><PackagePlus className="h-4 w-4" /> {t('nav.addStock')}</Link>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap gap-2" role="tablist">
          {tabs.map(x => (
            <button key={x.k} role="tab" aria-selected={filter === x.k} onClick={() => setFilter(x.k)}
              className={`rounded-full border px-4 py-2 text-sm font-semibold ${filter === x.k ? 'border-navy-800 bg-navy-800 text-white dark:border-navy-400 dark:bg-navy-500' : `border-slate-300 bg-white dark:border-navy-700 dark:bg-navy-900 ${x.cls}`}`}>
              {x.label} <span className="ml-1 opacity-70">{data ? data.counts[x.k] : '…'}</span>
            </button>
          ))}
        </div>
        <select className="input w-auto" value={days} onChange={e => setDays(Number(e.target.value))} aria-label={t('wh.period')}>
          {[7, 30, 90, 365].map(d => <option key={d} value={d}>{t('wh.lastDays', { n: d })}</option>)}
        </select>
        <div className="relative ml-auto w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input className="input pl-9" placeholder={t('wh.search')} value={q} onChange={e => setQ(e.target.value)} />
        </div>
      </div>
      <BoycottLegend />

      {error ? <Alert>{errorText(t, error)}</Alert> : null}
      {totals && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="card p-4"><div className="text-xs muted">{t('wh.unitsInStock')}</div><div className="text-2xl font-bold">{num(totals.stock)}</div></div>
          <div className="card p-4"><div className="text-xs muted">{t('wh.stockValue')}</div><div className="text-2xl font-bold">{money(totals.value)}</div></div>
          <div className="card p-4"><div className="text-xs muted">{t('wh.unitsSold', { n: days })}</div><div className="text-2xl font-bold">{num(totals.sold)}</div></div>
        </div>
      )}

      <div className="card overflow-x-auto">
        {!data ? <Spinner /> : data.items.length === 0 ? <Empty /> : (
          <table className="table">
            <thead><tr>
              <th>{t('wh.code')}</th><th>{t('product.name')}</th><th>{t('product.category')}</th><th className="text-right">{t('product.stock')}</th>
              <th className="text-right">{t('wh.soldCol')}</th><th className="text-right">{t('wh.revenue')}</th><th>{t('wh.lastSold')}</th>
              <th>{t('product.expirationDate')}</th><th>{t('wh.state')}</th>
            </tr></thead>
            <tbody>{data.items.map(i => (
              <tr key={i.id}>
                <td className="whitespace-nowrap font-mono text-xs"><div>{i.code}</div><div className="muted">{i.barcode ?? '—'}</div></td>
                <td><ProductName name={i.name} status={i.boycottStatus} /><div className="text-xs muted">{i.brand ?? ''}</div></td>
                <td className="text-sm">{az ? i.categoryAz : i.category}</td>
                <td className={`text-right font-semibold ${i.lowStock ? 'text-orange-600' : ''}`}>{num(i.stock)}</td>
                <td className="text-right">{num(Number(i.unitsSold))}</td>
                <td className="text-right">{money(Number(i.revenue))}</td>
                <td className="text-sm">{date(i.lastSold)}</td>
                <td><ExpiryBadge status={i.expirationStatus} /></td>
                <td>{i.sold
                  ? <span className="badge bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300">{t('wh.badgeSold')}</span>
                  : <span className="badge bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300">{t('wh.badgeUnsold')}</span>}
                  {i.lowStock && <span className="badge ml-1 bg-slate-100 text-slate-700 dark:bg-navy-800 dark:text-slate-300">{t('wh.reorder')}</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {data?.items.some(i => i.synthetic) && <p className="text-xs muted">{t('wh.syntheticNote')}</p>}
    </div>
  );
}
