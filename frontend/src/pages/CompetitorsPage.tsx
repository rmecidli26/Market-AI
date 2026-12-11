import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { RefreshCw, Trash2 } from 'lucide-react';
import { api, qs } from '../api/client';
import type { Page } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Empty, Pager, Section, Spinner, dateTime, errorText, money, num } from '../components/ui';

interface Price { id: number; retailerName: string; productName: string; brand?: string; productId?: number; price: number; currency: string; packageSize?: number; unit?: string; unitPrice?: number; sourceType: string; sourceRef: string; lastCheckedAt: string; freshness: 'FRESH' | 'STALE' | 'EXPIRED'; synthetic: boolean }

export default function CompetitorsPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Page<Price> | null>(null);
  const [providers, setProviders] = useState<{ id: string; configured: boolean }[]>([]);
  const [msg, setMsg] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const load = () => api.get<Page<Price>>(`/api/competitors/prices${qs({ page, size: 50 })}`).then(setData).catch(e => setMsg({ kind: 'error', text: errorText(t, e) }));
  useEffect(() => { load(); }, [page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.get<typeof providers>('/api/competitors/providers').then(setProviders).catch(() => {}); }, []);
  const sync = async () => {
    try {
      const r = await api.post<{ saved: number; message: string }>('/api/competitors/sync');
      setMsg({ kind: 'info', text: r.message === 'OK' ? `${r.saved}` : t('comp.manualHelp') });
      load();
    } catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); }
  };
  const fresh = { FRESH: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300', STALE: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300', EXPIRED: 'bg-slate-200 text-slate-600 dark:bg-navy-800 dark:text-slate-400' };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title">{t('comp.title')}</h1>
        <div className="flex gap-2">
          <Link className="btn-secondary" to="/import-export">{t('io.importCompetitors')}</Link>
          <button className="btn-secondary" onClick={sync}><RefreshCw className="h-4 w-4" /> {t('comp.sync')}</button>
        </div>
      </div>
      <Alert kind="info">{t('comp.manualHelp')}</Alert>
      {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <Section title={t('comp.providers')}>
        <ul className="text-sm">{providers.map(p => <li key={p.id}>{p.id}: {p.configured ? '✓' : t('boycott.notConfigured')}</li>)}</ul>
      </Section>
      <div className="card overflow-x-auto">
        {!data ? <Spinner /> : data.content.length === 0 ? <Empty>{t('comp.none')}</Empty> : (
          <table className="table">
            <thead><tr><th>{t('comp.retailer')}</th><th>{t('product.name')}</th><th>{t('comp.price')}</th><th>{t('comp.unitPrice')}</th><th>{t('comp.matched')}</th><th>{t('comp.checked')}</th><th>{t('comp.freshness')}</th><th>{t('comp.sourceType')}</th>{can('products.write') && <th />}</tr></thead>
            <tbody>{data.content.map(c => (
              <tr key={c.id}>
                <td>{c.retailerName}</td>
                <td>{c.productName}<div className="text-xs muted">{c.brand} {c.packageSize ? `· ${num(c.packageSize, 3)} ${c.unit ?? ''}` : ''}</div></td>
                <td>{c.currency === 'AZN' ? money(c.price) : `${num(c.price, 2)} ${c.currency}`}</td>
                <td>{c.unitPrice ? money(c.unitPrice) : '—'}</td>
                <td className="text-xs">{c.productId ? `#${c.productId}` : <span className="muted">{t('comp.unmatched')}</span>}</td>
                <td className="text-xs muted">{dateTime(c.lastCheckedAt)}</td>
                <td><span className={`badge ${fresh[c.freshness]}`}>{t(`comp.${c.freshness}`)}</span></td>
                <td className="text-xs">{c.sourceRef.startsWith('http') ? <a className="underline" href={c.sourceRef} target="_blank" rel="noopener noreferrer">{c.sourceType}</a> : `${c.sourceType}: ${c.sourceRef}`}</td>
                {can('products.write') && <td><button className="btn-ghost p-1.5 text-red-600" aria-label={t('common.delete')} onClick={() => api.del(`/api/competitors/prices/${c.id}`).then(load)}><Trash2 className="h-4 w-4" /></button></td>}
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {data && <Pager page={page} totalPages={data.totalPages} onChange={setPage} />}
    </div>
  );
}
