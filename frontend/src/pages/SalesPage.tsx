import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import { api, qs } from '../api/client';
import type { BoycottStatus, Page, Product } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Empty, Pager, Section, Spinner, dateTime, errorText, money, num, pct } from '../components/ui';
import { ProductName } from '../components/badges';

interface SaleDto { id: number; saleNumber: string; soldAt: string; totalAmount: number; items: { productId: number; productName: string; boycottStatus: BoycottStatus; quantity: number; unitPrice: number; discountPct: number; lineTotal: number }[] }

function ProductPicker({ value, onChange }: { value: Product | null; onChange: (p: Product | null) => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState<Product[]>([]);
  useEffect(() => {
    if (!q || value) { setOpts([]); return; }
    const id = window.setTimeout(() => api.get<Page<Product>>(`/api/products${qs({ q, size: 8 })}`).then(r => setOpts(r.content)).catch(() => {}), 200);
    return () => window.clearTimeout(id);
  }, [q, value]);
  if (value) return (
    <div className="flex items-center justify-between rounded-lg border border-slate-300 px-3 py-2 dark:border-navy-700">
      <ProductName name={value.name} status={value.boycott.status} />
      <button type="button" className="text-xs underline" onClick={() => { onChange(null); setQ(''); }}>{t('common.edit')}</button>
    </div>
  );
  return (
    <div className="relative">
      <input className="input" placeholder={t('common.search')} value={q} onChange={e => setQ(e.target.value)} aria-label={t('sales.product')} />
      {opts.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg dark:border-navy-700 dark:bg-navy-900">
          {opts.map(p => (
            <li key={p.id}>
              <button type="button" disabled={!p.availableForSale} onClick={() => onChange(p)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50 dark:hover:bg-navy-800">
                <ProductName name={p.name} status={p.boycott.status} />
                <span className="muted">{money(p.currentPrice)} · {num(p.stock)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function SalesPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [lines, setLines] = useState<{ product: Product | null; qty: string }[]>([{ product: null, qty: '1' }]);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [sales, setSales] = useState<Page<SaleDto> | null>(null);
  const [page, setPage] = useState(0);
  const load = () => api.get<Page<SaleDto>>(`/api/sales${qs({ page, size: 15 })}`).then(setSales).catch(() => {});
  useEffect(() => { load(); }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = lines.reduce((s, l) => s + (l.product ? l.product.currentPrice * Number(l.qty || 0) : 0), 0);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const items = lines.filter(l => l.product && Number(l.qty) > 0).map(l => ({ productId: l.product!.id, quantity: Number(l.qty) }));
    if (!items.length) return;
    try {
      const s = await api.post<SaleDto>('/api/sales', { items });
      setMsg({ kind: 'success', text: `${t('sales.recorded')}: ${s.saleNumber} · ${money(s.totalAmount)}` });
      setLines([{ product: null, qty: '1' }]);
      load();
    } catch (ex) {
      setMsg({ kind: 'error', text: errorText(t, ex) });
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="page-title">{t('sales.title')}</h1>
      {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {can('sales.write') && (
        <Section title={t('sales.record')}>
          <form onSubmit={submit} className="space-y-3">
            {lines.map((l, i) => (
              <div key={i} className="grid items-center gap-2 sm:grid-cols-[1fr_120px_120px_40px]">
                <ProductPicker value={l.product} onChange={p => setLines(ls => ls.map((x, j) => (j === i ? { ...x, product: p } : x)))} />
                <input className="input" type="number" min={1} step={1} value={l.qty} aria-label={t('inventory.quantity')}
                  onChange={e => setLines(ls => ls.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
                <div className="text-right text-sm">{l.product ? money(l.product.currentPrice * Number(l.qty || 0)) : '—'}</div>
                <button type="button" className="btn-ghost p-1.5" aria-label={t('common.delete')} onClick={() => setLines(ls => ls.length > 1 ? ls.filter((_, j) => j !== i) : ls)}><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" className="btn-secondary" onClick={() => setLines(ls => [...ls, { product: null, qty: '1' }])}><Plus className="h-4 w-4" /> {t('sales.addLine')}</button>
              <div className="flex items-center gap-3"><span className="text-lg font-bold">{t('sales.total')}: {money(total)}</span><button className="btn-primary">{t('sales.record')}</button></div>
            </div>
            <p className="text-xs muted">{t('sales.onlySellable')}</p>
          </form>
        </Section>
      )}
      <Section title={t('sales.recent')}>
        {!sales ? <Spinner /> : sales.content.length === 0 ? <Empty /> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>{t('sales.saleNumber')}</th><th>{t('sales.soldAt')}</th><th>{t('sales.items')}</th><th className="text-right">{t('sales.total')}</th></tr></thead>
            <tbody>{sales.content.map(s => (
              <tr key={s.id}>
                <td className="font-mono text-xs">{s.saleNumber}</td><td className="text-xs muted">{dateTime(s.soldAt)}</td>
                <td className="text-sm"><div className="flex flex-wrap gap-x-3 gap-y-1">{s.items.map(i => (
                  <span key={i.productId}><ProductName name={i.productName} status={i.boycottStatus} showLabel={i.boycottStatus === 'RESTRICTED'} /> × {i.quantity}{i.discountPct > 0 ? ` (−${pct(i.discountPct)})` : ''}</span>
                ))}</div></td>
                <td className="text-right font-semibold">{money(s.totalAmount)}</td>
              </tr>))}
            </tbody></table></div>
        )}
        {sales && <Pager page={page} totalPages={sales.totalPages} onChange={setPage} />}
      </Section>
    </div>
  );
}
