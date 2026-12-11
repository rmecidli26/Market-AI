import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlarmClock, CalendarDays, CalendarX2, Clock3, PackageX, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { BoycottStatus } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { ProductName } from '../components/badges';
import { ChartBox, STATUS, useChartTheme } from '../components/charts';
import { Alert, Confirm, Empty, ErrorState, PageHeader, Section, Skeleton, StatCard, Tabs, date, dateTime, errorText, money, num, useLoad } from '../components/ui';

interface Overview {
  buckets: { expired: number; d1: number; d3: number; d7: number; d30: number; expiredValue: number; riskValue: number };
  byCategory: { name: string; nameAz: string; expired: number; d7: number; d30: number }[];
  history: { createdAt: string; status: string; note?: string; productId: number; productName: string }[];
}
export interface Batch {
  id: number; productId: number; batchCode?: string; quantityInitial: number; quantityRemaining: number; expirationDate?: string; purchaseDate?: string;
  unitCost?: number; supplierId?: number; reference?: string; status: 'SELLABLE' | 'EXPIRED' | 'EMPTY'; productName: string; barcode?: string;
  boycottStatus: BoycottStatus; currentPrice: number; originalPrice: number; imageUrl?: string; categoryName: string; categoryNameAz: string; daysLeft?: number | null;
}

export default function ExpirationPage() {
  const { t, i18n } = useTranslation();
  const az = i18n.language === 'az';
  const ct = useChartTheme();
  const { can } = useAuth();
  const [view, setView] = useState<'1' | '3' | '7' | '30' | 'expired'>('7');
  const ov = useLoad(() => api.get<Overview>('/api/expiration'), []);
  const batches = useLoad(() => api.get<Batch[]>(view === 'expired' ? '/api/inventory/batches?status=EXPIRED' : `/api/inventory/batches?status=SELLABLE&days=${view}`), [view]);
  const [writeOff, setWriteOff] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const doWriteOff = async () => {
    try {
      const r = await api.post<{ products: number; units: number }>('/api/expiration/write-off');
      setMsg({ kind: 'success', text: t('fm.exp.writtenOff', { n: r.units ?? 0 }) });
      void ov.reload(); void batches.reload();
    } catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); }
    setWriteOff(false);
  };
  const b = ov.data?.buckets;

  return (
    <div className="space-y-5">
      <PageHeader title={t('nav.expiration')} subtitle={t('fm.exp.subtitle')} crumbs={[{ label: 'Market AI', to: '/' }, { label: t('nav.expiration') }]}
        actions={can('inventory.write') && b && b.expired > 0 && <button className="btn-danger" onClick={() => setWriteOff(true)}><Trash2 className="h-4 w-4" />{t('fm.exp.writeOff')}</button>} />
      {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <Alert kind="info">{t('fm.exp.rule')}</Alert>
      {ov.error ? <ErrorState error={ov.error} onRetry={ov.reload} /> : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {!b ? Array.from({ length: 6 }).map((_, i) => <div key={i} className="card h-[92px] skeleton" />) : <>
            <StatCard label={t('fm.exp.expired')} value={num(b.expired)} tone="red" icon={<PackageX className="h-5 w-5" />} onClick={() => setView('expired')} />
            <StatCard label={t('fm.exp.d1')} value={num(b.d1)} tone="red" icon={<AlarmClock className="h-5 w-5" />} onClick={() => setView('1')} />
            <StatCard label={t('fm.exp.d3')} value={num(b.d3)} tone="orange" icon={<Clock3 className="h-5 w-5" />} onClick={() => setView('3')} />
            <StatCard label={t('fm.exp.d7')} value={num(b.d7)} tone="orange" icon={<CalendarDays className="h-5 w-5" />} onClick={() => setView('7')} />
            <StatCard label={t('fm.exp.d30')} value={num(b.d30)} icon={<CalendarDays className="h-5 w-5" />} onClick={() => setView('30')} />
            <StatCard label={t('fm.exp.expiredValue')} value={money(b.expiredValue)} tone="red" icon={<CalendarX2 className="h-5 w-5" />} hint={t('fm.exp.riskValue', { v: money(b.riskValue) })} />
          </>}
        </div>
      )}
      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <Section title={t('fm.exp.batches')} actions={<Tabs value={view} onChange={setView} items={[
          { id: '1', label: t('fm.exp.tab1') }, { id: '3', label: t('fm.exp.tab3') }, { id: '7', label: t('fm.exp.tab7') }, { id: '30', label: t('fm.exp.tab30') }, { id: 'expired', label: t('fm.exp.expired') },
        ]} />}>
          {batches.error ? <ErrorState error={batches.error} onRetry={batches.reload} /> : batches.loading && !batches.data ? <Skeleton /> : !batches.data?.length ? <Empty>{t('fm.exp.none')}</Empty> : (
            <div className="max-h-[520px] overflow-auto">
              <table className="table">
                <thead><tr><th>{t('product.name')}</th><th>{t('fm.inv.batch')}</th><th>{t('fm.inv.qty')}</th><th>{t('product.expirationDate')}</th><th>{t('common.status')}</th><th>{t('fm.disc.price')}</th></tr></thead>
                <tbody>{batches.data.map(x => {
                  const d = x.daysLeft ?? null;
                  const boy = x.boycottStatus === 'RESTRICTED' || x.boycottStatus === 'FLAGGED';
                  return (
                    <tr key={x.id}>
                      <td><Link to={`/products?q=${encodeURIComponent(x.barcode || x.productName)}`}><ProductName name={x.productName} status={x.boycottStatus} showLabel={false} /></Link><div className="text-xs muted">{az ? x.categoryNameAz : x.categoryName}</div></td>
                      <td className="font-mono text-xs">{x.batchCode ?? `#${x.id}`}</td>
                      <td>{num(x.quantityRemaining)}</td>
                      <td>{date(x.expirationDate)}</td>
                      <td>{x.status === 'EXPIRED'
                        ? <span className="badge bg-red-600 text-white">{t('fm.exp.expiredBadge')}</span>
                        : <span className={`badge ${d !== null && d <= 1 ? 'bg-red-100 text-red-700' : d !== null && d <= 3 ? 'bg-orange-100 text-orange-800' : 'bg-yellow-100 text-yellow-800'}`}>{d === 0 ? t('fm.today') : t('fm.daysLeft', { count: d ?? 0 })}</span>}</td>
                      <td>{x.status === 'EXPIRED' ? <span className="text-xs font-semibold text-red-600">{t('fm.exp.notForSale')}</span> : boy ? <span className="text-xs font-semibold text-red-600">{t('fm.noDiscountBoycott')} · {money(x.originalPrice)}</span> : x.currentPrice < x.originalPrice ? <span className="font-bold text-leaf dark:text-matcha">{money(x.currentPrice)}</span> : money(x.currentPrice)}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          )}
        </Section>
        <div className="space-y-5">
          <Section title={t('fm.exp.byCategory')}>
            {!ov.data ? <Skeleton /> : ov.data.byCategory.length === 0 ? <Empty /> : (
              <>
                <ChartBox height={Math.max(180, ov.data.byCategory.length * 34)}>
                  <ResponsiveContainer>
                    <BarChart data={ov.data.byCategory.map(c => ({ name: az ? c.nameAz : c.name, expired: c.expired, d7: c.d7 }))} layout="vertical" margin={{ left: 8, right: 12 }}>
                      <CartesianGrid stroke={ct.grid} horizontal={false} />
                      <XAxis type="number" tick={ct.tick} allowDecimals={false} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="name" tick={ct.tick} width={100} axisLine={false} tickLine={false} />
                      <Tooltip {...ct.tooltip} cursor={{ fill: ct.brandSoft }} />
                      <Bar dataKey="expired" name={t('fm.exp.expired')} stackId="a" fill={STATUS.critical} barSize={14} />
                      <Bar dataKey="d7" name={t('fm.exp.d7')} stackId="a" fill={STATUS.serious} radius={[0, 4, 4, 0]} barSize={14} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartBox>
                <div className="mt-2 flex gap-4 text-xs font-semibold"><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: STATUS.critical }} />{t('fm.exp.expired')}</span><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: STATUS.serious }} />{t('fm.exp.d7')}</span></div>
              </>
            )}
          </Section>
          <Section title={t('fm.exp.history')}>
            {!ov.data ? <Skeleton /> : ov.data.history.length === 0 ? <Empty /> : (
              <ul className="max-h-72 space-y-2 overflow-auto text-sm">
                {ov.data.history.map((h, i) => <li key={i} className="flex justify-between gap-2"><span><b>{h.productName}</b> · <span className="text-red-600">{t(`fm.exp.status.${h.status}`, { defaultValue: h.status })}</span></span><span className="whitespace-nowrap text-xs muted">{dateTime(h.createdAt)}</span></li>)}
              </ul>
            )}
          </Section>
        </div>
      </div>
      <Confirm open={writeOff} title={t('fm.exp.writeOff')} message={t('fm.exp.writeOffText', { n: b?.expired ?? 0 })} onCancel={() => setWriteOff(false)} onConfirm={doWriteOff} />
    </div>
  );
}
