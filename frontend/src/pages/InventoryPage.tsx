import { useEffect, useState, type FormEvent } from 'react';
import { getCurrency } from '../i18n';
import type { Batch } from './ExpirationPage';
import { ProductThumb } from '../components/produce';
import { useTranslation } from 'react-i18next';
import { PackagePlus, ClipboardEdit, Trash } from 'lucide-react';
import { api } from '../api/client';
import type { Page, Product } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Empty, ErrorState, Field, Modal, PageHeader, Pager, Section, Skeleton, Spinner, Tabs, date, dateTime, errorText, money, num, useLoad } from '../components/ui';
import { ExpiryBadge, ProductName } from '../components/badges';
import { ProductFilters, useProductList } from './ProductsPage';
import { useCategories } from './useCategories';

interface Tx { id: number; productId: number; type: string; quantityChange: number; quantityBefore: number; quantityAfter: number; reference?: string; note?: string; createdAt: string }

function StockView() {
  const { t } = useTranslation();
    const cats = useCategories();
  const list = useProductList(20);
  const [action, setAction] = useState<{ kind: 'receive' | 'adjust'; product: Product } | null>(null);
  const [tx, setTx] = useState<Page<Tx> | null>(null);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const { can } = useAuth();
  const canEdit = can('inventory.write');
  const names = new Map((list.data?.content ?? []).map(p => [p.id, p]));

  const loadTx = () => api.get<Page<Tx>>('/api/inventory/transactions?size=25').then(setTx).catch(() => {});
  useEffect(() => { loadTx(); }, []);
  const done = (text: string) => { setMsg({ kind: 'success', text }); setAction(null); list.reload(); loadTx(); };

  const writeOff = async (p: Product) => {
    if (!window.confirm(t('inventory.writeOffConfirm'))) return;
    try {
      await api.post(`/api/inventory/${p.id}/write-off-expired`);
      done(t('common.saved'));
    } catch (e) {
      setMsg({ kind: 'error', text: errorText(t, e) });
    }
  };

  return (
    <div className="space-y-4">
      {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <ProductFilters {...list} cats={cats} />
      <div className="card overflow-x-auto">
        {!list.data ? <Spinner /> : list.data.content.length === 0 ? <Empty /> : (
          <table className="table">
            <thead><tr><th>{t('product.name')}</th><th>{t('product.stock')}</th><th>{t('product.reorderLevel')}</th><th>{t('product.expirationDate')}</th><th className="text-right">{t('common.actions')}</th></tr></thead>
            <tbody>
              {list.data.content.map(p => (
                <tr key={p.id}>
                  <td><ProductName name={p.name} status={p.boycott.status} /></td>
                  <td className={p.lowStock ? 'font-semibold text-orange-700 dark:text-orange-300' : ''}>
                    {num(p.stock)} {p.lowStock && <span className="badge ml-1 bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300">{t('product.lowStock')}</span>}
                  </td>
                  <td>{num(p.reorderLevel)}</td>
                  <td><span className="mr-2">{date(p.expirationDate)}</span><ExpiryBadge status={p.expirationStatus} days={p.daysToExpiry} /></td>
                  <td className="whitespace-nowrap text-right">
                    {canEdit && <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setAction({ kind: 'receive', product: p })}><PackagePlus className="h-4 w-4" /> {t('inventory.receive')}</button>}
                    {canEdit && <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setAction({ kind: 'adjust', product: p })}><ClipboardEdit className="h-4 w-4" /> {t('inventory.adjust')}</button>}
                    {p.expirationStatus === 'EXPIRED' && p.stock > 0 && (
                      <button className="btn-ghost px-2 py-1 text-xs text-red-600" onClick={() => writeOff(p)}><Trash className="h-4 w-4" /> {t('inventory.writeOff')}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {list.data && <Pager page={list.page} totalPages={list.data.totalPages} onChange={list.setPage} />}

      <Section title={t('inventory.transactions')}>
        {!tx ? <Spinner /> : tx.content.length === 0 ? <Empty /> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>{t('common.date')}</th><th>{t('sales.product')}</th><th>{t('inventory.type')}</th><th>{t('inventory.change')}</th><th>{t('inventory.before')}</th><th>{t('inventory.after')}</th><th>{t('common.note')}</th></tr></thead>
            <tbody>{tx.content.map(x => (
              <tr key={x.id}>
                <td className="text-xs muted">{dateTime(x.createdAt)}</td>
                <td>{names.get(x.productId) ? <ProductName name={names.get(x.productId)!.name} status={names.get(x.productId)!.boycott.status} showLabel={false} /> : `#${x.productId}`}</td>
                <td>{t(`inventory.types.${x.type}`)}</td>
                <td className={x.quantityChange < 0 ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-400'}>{x.quantityChange > 0 ? '+' : ''}{x.quantityChange}</td>
                <td>{x.quantityBefore}</td><td>{x.quantityAfter}</td><td className="text-xs muted">{x.reference ?? x.note ?? ''}</td>
              </tr>))}
            </tbody></table></div>
        )}
      </Section>
      {action && <StockModal {...action} onClose={() => setAction(null)} onDone={() => done(t('common.saved'))} />}
    </div>
  );
}

function StockModal({ kind, product, onClose, onDone }: { kind: 'receive' | 'adjust'; product: Product; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [qty, setQty] = useState(kind === 'adjust' ? String(product.stock) : '');
  const [cost, setCost] = useState(String(product.costPrice));
  const [ref, setRef] = useState('');
  const [exp, setExp] = useState('');
  const [batch, setBatch] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (kind === 'receive') await api.post(`/api/inventory/${product.id}/incoming`, { quantity: Number(qty), unitCost: Number(cost), reference: ref || null, expirationDate: exp || null, batchCode: batch || null });
      else await api.post(`/api/inventory/${product.id}/adjust`, { newQuantity: Number(qty), note: ref || null });
      onDone();
    } catch (ex) {
      setErr(errorText(t, ex));
    }
  };
  return (
    <Modal open title={`${kind === 'receive' ? t('inventory.receive') : t('inventory.adjust')}: ${product.name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label={kind === 'receive' ? t('inventory.quantity') : t('inventory.newQuantity')}>
          <input className="input" type="number" min={kind === 'receive' ? 1 : 0} step={1} required value={qty} onChange={e => setQty(e.target.value)} />
        </Field>
        {kind === 'receive' && <>
          <Field label={t('fm.inv.batchCode')} hint={t('fm.inv.batchCodeHint')}><input className="input" maxLength={60} value={batch} onChange={e => setBatch(e.target.value)} /></Field>
          <Field label={`${t('inventory.unitCost')} (${getCurrency()})`}><input className="input" type="number" min="0" step="0.01" value={cost} onChange={e => setCost(e.target.value)} /></Field>
          <Field label={t('inventory.newExpiry')} hint={t('common.optional')}><input className="input" type="date" value={exp} onChange={e => setExp(e.target.value)} /></Field>
        </>}
        <Field label={kind === 'receive' ? t('inventory.reference') : t('common.note')}><input className="input" value={ref} onChange={e => setRef(e.target.value)} /></Field>
        {err && <Alert>{err}</Alert>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button><button className="btn-primary">{t('common.save')}</button></div>
      </form>
    </Modal>
  );
}

export default function InventoryPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'stock' | 'batches'>('stock');
  return (
    <div className="space-y-5">
      <PageHeader title={t('nav.inventory')} subtitle={t('fm.inv.subtitle')} crumbs={[{ label: 'Market AI', to: '/' }, { label: t('nav.inventory') }]} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'stock', label: t('fm.inv.tabStock') }, { id: 'batches', label: t('fm.inv.tabBatches') }]} />
      {tab === 'stock' ? <StockView /> : <BatchesView />}
    </div>
  );
}

/** Every open batch: quantity, expiry, purchase date, supplier reference. Expiry can be corrected per batch. */
function BatchesView() {
  const { t, i18n } = useTranslation();
  const az = i18n.language === 'az';
  const { can } = useAuth();
  const [status, setStatus] = useState<'OPEN' | 'SELLABLE' | 'EXPIRED'>('OPEN');
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useLoad(() => api.get<Batch[]>(`/api/inventory/batches?status=${status}`), [status]);
  const [edit, setEdit] = useState<Batch | null>(null);
  const rows = (data ?? []).filter(b => !q || `${b.productName} ${b.barcode ?? ''} ${b.batchCode ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Section title={t('fm.inv.tabBatches')} actions={<>
      <input className="input w-56" placeholder={t('common.search')} value={q} onChange={e => setQ(e.target.value)} aria-label={t('common.search')} />
      <select className="input w-44" value={status} onChange={e => setStatus(e.target.value as typeof status)} aria-label={t('common.status')}>
        <option value="OPEN">{t('fm.inv.open')}</option><option value="SELLABLE">{t('fm.inv.sellable')}</option><option value="EXPIRED">{t('fm.exp.expired')}</option>
      </select>
    </>}>
      <p className="mb-3 text-xs muted">{t('fm.inv.batchRule')}</p>
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Skeleton /> : rows.length === 0 ? <Empty /> : (
        <div className="max-h-[620px] overflow-auto">
          <table className="table">
            <thead><tr><th>{t('product.name')}</th><th>{t('fm.inv.batch')}</th><th>{t('fm.inv.qty')}</th><th>{t('product.expirationDate')}</th><th>{t('fm.inv.purchaseDate')}</th><th>{t('inventory.unitCost')}</th><th>{t('inventory.reference')}</th><th /></tr></thead>
            <tbody>{rows.map(b => (
              <tr key={b.id}>
                <td><div className="flex items-center gap-2.5"><ProductThumb src={b.imageUrl} category={b.categoryName} size={34} /><div><ProductName name={b.productName} status={b.boycottStatus} showLabel={false} /><div className="text-xs muted">{az ? b.categoryNameAz : b.categoryName}</div></div></div></td>
                <td className="font-mono text-xs">{b.batchCode ?? `#${b.id}`}</td>
                <td>{num(b.quantityRemaining)} <span className="text-xs muted">/ {num(b.quantityInitial)}</span></td>
                <td>{date(b.expirationDate)} {b.status === 'EXPIRED' && <span className="badge ml-1 bg-red-600 text-white">{t('fm.exp.expiredBadge')}</span>}</td>
                <td>{date(b.purchaseDate)}</td>
                <td>{money(b.unitCost)}</td>
                <td className="text-xs muted">{b.reference ?? ''}</td>
                <td>{can('inventory.write') && <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setEdit(b)}>{t('fm.inv.editExpiry')}</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {edit && <BatchModal batch={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </Section>
  );
}

function BatchModal({ batch, onClose, onSaved }: { batch: Batch; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [exp, setExp] = useState(batch.expirationDate ?? '');
  const [ref, setRef] = useState(batch.reference ?? '');
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try { await api.put(`/api/inventory/batches/${batch.id}`, { expirationDate: exp || null, reference: ref || null }); onSaved(); } catch (ex) { setErr(errorText(t, ex)); }
  };
  return (
    <Modal open title={`${t('fm.inv.editExpiry')}: ${batch.productName}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t('product.expirationDate')} hint={t('fm.inv.editExpiryHint')}><input className="input" type="date" value={exp} onChange={e => setExp(e.target.value)} /></Field>
        <Field label={t('inventory.reference')}><input className="input" maxLength={100} value={ref} onChange={e => setRef(e.target.value)} /></Field>
        {err && <Alert>{err}</Alert>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button><button className="btn-primary">{t('common.save')}</button></div>
      </form>
    </Modal>
  );
}
