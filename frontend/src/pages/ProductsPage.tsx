import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Line, LineChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, Layers, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { ProductThumb } from '../components/produce';
import { api, ApiError, qs } from '../api/client';
import type { Category, Page, Product } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Confirm, Empty, ErrorState, Field, Modal, PageHeader, Pager, Skeleton, date, dateTime, errorText, money, num, pct, useLoad } from '../components/ui';
import { BoycottDetails, BoycottLegend, ExpiryBadge, PricingRestricted, ProductName } from '../components/badges';
import { ChartBox, useChartTheme } from '../components/charts';
import { useCategories } from './useCategories';
import { getCurrency } from '../i18n';
import type { Batch } from './ExpirationPage';

export function catName(c: { name: string; nameAz: string } | undefined, az: boolean) {
  return c ? (az ? c.nameAz : c.name) : '';
}

/** Quick switch: all products, only normal (green) or only boycott (red) products. */
export function BoycottTabs({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  const tabs: { v: string; label: string; cls: string }[] = [
    { v: '', label: t('boycott.tabAll'), cls: 'border-slate-300 text-slate-800 dark:border-navy-700 dark:text-slate-100' },
    { v: 'NOT_BOYCOTT', label: t('boycott.tabNormal'), cls: 'border-green-400 text-green-700 dark:border-green-700 dark:text-green-400' },
    { v: 'BOYCOTT', label: t('boycott.tabBoycott'), cls: 'border-red-400 text-red-600 dark:border-red-700 dark:text-red-400' },
    { v: 'UNDER_REVIEW', label: t('boycott.legendReview'), cls: 'border-orange-300 text-orange-600 dark:border-orange-700 dark:text-orange-400' },
  ];
  return (
    <div className="flex flex-wrap gap-2" role="tablist">
      {tabs.map(x => (
        <button key={x.v} role="tab" aria-selected={value === x.v} onClick={() => onChange(x.v)}
          className={`rounded-full border px-4 py-1.5 text-sm font-semibold transition ${x.cls} ${value === x.v ? 'bg-slate-100 ring-2 ring-offset-1 ring-slate-300 dark:bg-navy-800 dark:ring-navy-600 dark:ring-offset-navy-950' : 'bg-white dark:bg-navy-900'}`}>
          {x.label}
        </button>
      ))}
    </div>
  );
}

export function ProductFilters({ q, setQ, cat, setCat, exp, setExp, boycott, setBoycott, sort, setSort, cats }: {
  q: string; setQ: (v: string) => void; cat: string; setCat: (v: string) => void; exp: string; setExp: (v: string) => void;
  boycott: string; setBoycott: (v: string) => void; sort: string; setSort: (v: string) => void; cats: Category[];
}) {
  const { t, i18n } = useTranslation();
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
      <div className="relative lg:col-span-2">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input className="input pl-9" placeholder={t('common.search')} value={q} onChange={e => setQ(e.target.value)} aria-label={t('common.search')} />
      </div>
      <select className="input" value={cat} onChange={e => setCat(e.target.value)} aria-label={t('product.category')}>
        <option value="">{t('product.category')}: {t('common.all')}</option>
        {cats.map(c => <option key={c.id} value={c.id}>{catName(c, i18n.language === 'az')}</option>)}
      </select>
      <select className="input" value={exp} onChange={e => setExp(e.target.value)} aria-label={t('product.expirationDate')}>
        <option value="">{t('product.expirationDate')}: {t('common.all')}</option>
        {['SAFE', 'EXPIRING_SOON', 'CRITICAL', 'EXPIRED', 'NO_EXPIRY'].map(s => <option key={s} value={s}>{t(`expiry.${s}`)}</option>)}
      </select>
      <div className="flex gap-2">
        <select className="input" value={boycott} onChange={e => setBoycott(e.target.value)} aria-label={t('boycott.title')}>
          <option value="">{t('boycott.title')}: {t('common.all')}</option>
          <option value="NOT_BOYCOTT">{t('boycott.tabNormal')}</option>
          <option value="BOYCOTT">{t('boycott.tabBoycott')}</option>
          {['CLEAR', 'FLAGGED', 'UNDER_REVIEW', 'RESTRICTED'].map(s => <option key={s} value={s}>{t(`boycott.status.${s}`)}</option>)}
        </select>
        <select className="input" value={sort} onChange={e => setSort(e.target.value)} aria-label={t('product.sortBy')}>
          <option value="name">{t('product.sortName')}</option>
          <option value="expirationDate">{t('product.sortExpiry')}</option>
          <option value="currentPrice">{t('product.sortPrice')}</option>
          <option value="inventory.quantity">{t('product.sortStock')}</option>
        </select>
      </div>
    </div>
  );
}

export function useProductList(pageSize = 25, init: { q?: string; cat?: string } = {}) {
  const [q, setQ] = useState(init.q ?? '');
  const [cat, setCat] = useState(init.cat ?? '');
  const [stock, setStock] = useState('');
  const [discount, setDiscount] = useState('');
  const [exp, setExp] = useState('');
  const [boycott, setBoycott] = useState('');
  const [sort, setSort] = useState('name');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Page<Product> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const { preferences } = useAuth();
  // Settings -> "show boycott products" off: hide them unless a boycott filter is chosen explicitly
  const boycottParam = boycott || (preferences.showBoycott ? '' : 'NOT_BOYCOTT');
  const reload = useCallback(() => {
    api.get<Page<Product>>(`/api/products${qs({ q, categoryId: cat, expiration: exp, boycottStatus: boycottParam, stock, discount, sort, page, size: pageSize })}`)
      .then(d => { setData(d); setError(null); }).catch(setError);
  }, [q, cat, exp, boycottParam, stock, discount, sort, page, pageSize]);
  useEffect(() => {
    const id = window.setTimeout(reload, 250);
    return () => window.clearTimeout(id);
  }, [reload]);
  useEffect(() => setPage(0), [q, cat, exp, boycott, stock, discount, sort]);
  const filters = { q, categoryId: cat, expiration: exp, boycottStatus: boycottParam, stock, discount };
  return { q, setQ, cat, setCat, exp, setExp, boycott, setBoycott, stock, setStock, discount, setDiscount, sort, setSort, page, setPage, data, error, reload, filters };
}

export default function ProductsPage() {
  const { t, i18n } = useTranslation();
  const { can } = useAuth();
  const [params] = useSearchParams();
  const cats = useCategories();
  const list = useProductList(25, { q: params.get('q') ?? '', cat: params.get('categoryId') ?? '' });
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [detail, setDetail] = useState<Product | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulk, setBulk] = useState(false);
  const [del, setDel] = useState<Product | 'bulk' | null>(null);
  const canEdit = can('products.write');
  const canDelete = can('products.delete');
  const az = i18n.language === 'az';
  useEffect(() => { const q = params.get('q'); if (q !== null) list.setQ(q); const c = params.get('categoryId'); if (c !== null) list.setCat(c); }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const pageIds = list.data?.content.map(p => p.id) ?? [];
  const allOnPage = pageIds.length > 0 && pageIds.every(id => selected.has(id));
  const toggle = (id: number) => setSelected(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const togglePage = () => setSelected(s => { const n = new Set(s); pageIds.forEach(id => (allOnPage ? n.delete(id) : n.add(id))); return n; });
  const selectAllFiltered = async () => {
    try { const ids = await api.get<number[]>(`/api/products/ids${qs(list.filters)}`); setSelected(new Set(ids)); } catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); }
  };
  const exportFiltered = (format: 'xlsx' | 'csv') => api.download(`/api/products/export${qs({ ...list.filters, format, lang: az ? 'az' : 'en' })}`, `market-ai-products.${format}`).catch(e => setMsg({ kind: 'error', text: errorText(t, e) }));

  const remove = async () => {
    try {
      if (del === 'bulk') { await api.post('/api/products/bulk-delete', { ids: [...selected] }); setSelected(new Set()); }
      else if (del) await api.del(`/api/products/${del.id}`);
      setMsg({ kind: 'success', text: t('product.deleted') });
      list.reload();
    } catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); }
    setDel(null);
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.products')} subtitle={list.data ? t('fm.prod.count', { n: list.data.totalElements }) : undefined} crumbs={[{ label: 'Market AI', to: '/' }, { label: t('nav.products') }]}
        actions={<>
          {can('export.data') && <><button className="btn-secondary" onClick={() => exportFiltered('xlsx')}><Download className="h-4 w-4" />Excel</button><button className="btn-secondary" onClick={() => exportFiltered('csv')}><Download className="h-4 w-4" />CSV</button></>}
          {canEdit && <button className="btn-primary" onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> {t('product.new')}</button>}
        </>} />
      {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <BoycottTabs value={list.boycott} onChange={list.setBoycott} />
      <ProductFilters {...list} cats={cats} />
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={list.stock} onChange={e => list.setStock(e.target.value)} aria-label={t('product.stock')}>
          <option value="">{t('product.stock')}: {t('common.all')}</option><option value="IN">{t('fm.prod.inStock')}</option><option value="LOW">{t('product.lowStock')}</option><option value="OUT">{t('fm.prod.outOfStock')}</option>
        </select>
        <select className="input w-auto" value={list.discount} onChange={e => list.setDiscount(e.target.value)} aria-label={t('fm.prod.discount')}>
          <option value="">{t('fm.prod.discount')}: {t('common.all')}</option><option value="ON">{t('fm.prod.onSale')}</option><option value="OFF">{t('fm.prod.fullPrice')}</option>
        </select>
        <div className="flex-1" />
        <BoycottLegend />
      </div>
      {selected.size > 0 && (
        <div className="card flex flex-wrap items-center gap-2 border-leaf/40 bg-leaf/5 px-4 py-2.5 animate-fade-up">
          <span className="text-sm font-bold">{t('fm.prod.selected', { n: selected.size })}</span>
          <button className="btn-ghost px-2 py-1 text-xs" onClick={selectAllFiltered}>{t('fm.prod.selectAllFiltered', { n: list.data?.totalElements ?? 0 })}</button>
          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setSelected(new Set())}>{t('fm.prod.clearSelection')}</button>
          <div className="flex-1" />
          {canEdit && <button className="btn-secondary" onClick={() => setBulk(true)}><Layers className="h-4 w-4" />{t('fm.prod.bulkUpdate')}</button>}
          {canDelete && <button className="btn-danger" onClick={() => setDel('bulk')}><Trash2 className="h-4 w-4" />{t('fm.prod.bulkDelete')}</button>}
        </div>
      )}
      {list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : null}
      <div className="card overflow-x-auto p-0">
        {!list.data ? <div className="p-5"><Skeleton rows={8} /></div> : list.data.content.length === 0 ? <Empty>{t('fm.prod.empty')}</Empty> : (
          <table className="table">
            <thead><tr>
              <th className="w-10"><input type="checkbox" className="h-4 w-4 accent-leaf" checked={allOnPage} onChange={togglePage} aria-label={t('fm.prod.selectPage')} /></th>
              <th>{t('product.name')}</th><th>{t('product.category')}</th><th>{t('product.stock')}</th>
              <th>{t('product.costPrice')}</th><th>{t('product.originalPrice')}</th><th>{t('fm.prod.discountedPrice')}</th><th>{t('product.expirationDate')}</th><th className="text-right">{t('common.actions')}</th>
            </tr></thead>
            <tbody>
              {list.data.content.map(p => {
                const boy = p.boycott.status === 'RESTRICTED' || p.boycott.status === 'FLAGGED';
                return (
                  <tr key={p.id} className={selected.has(p.id) ? 'bg-matcha/10' : ''}>
                    <td><input type="checkbox" className="h-4 w-4 accent-leaf" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={p.name} /></td>
                    <td className="cursor-pointer" onClick={() => setDetail(p)}>
                      <div className="flex items-center gap-3">
                        <ProductThumb src={p.imageUrl} category={p.categoryName} size={40} alt={p.name} />
                        <div>
                          <ProductName name={p.name} status={p.boycott.status} />
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {p.pricingRestricted && <PricingRestricted reason={p.pricingBlockReason} />}
                            <span className="text-xs muted">MAI-{String(p.id).padStart(5, '0')}{p.barcode ? ` · ${p.barcode}` : ''}{p.brand ? ` · ${p.brand}` : ''}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="text-sm">{az ? p.categoryNameAz : p.categoryName}</td>
                    <td className={p.lowStock ? 'font-semibold text-orange-700 dark:text-orange-300' : ''}>{num(p.stock)}{p.stock === 0 && <span className="badge ml-1 bg-red-100 text-red-700">{t('fm.prod.outOfStock')}</span>}</td>
                    <td>{money(p.costPrice)}</td>
                    <td>{money(p.originalPrice)}</td>
                    <td>{boy ? <span className="text-xs font-semibold text-red-600">{t('fm.noDiscountBoycott')}</span> : p.discountPct > 0 ? <span className="font-bold text-leaf dark:text-matcha">{money(p.currentPrice)} <span className="text-xs">−{pct(p.discountPct)}</span></span> : <span className="muted">—</span>}</td>
                    <td><div className="flex flex-col gap-0.5"><span>{date(p.expirationDate)}</span><ExpiryBadge status={p.expirationStatus} days={p.daysToExpiry} /></div></td>
                    <td className="whitespace-nowrap text-right">
                      {canEdit && <button className="btn-ghost p-1.5" onClick={() => setEditing(p)} aria-label={t('common.edit')}><Pencil className="h-4 w-4" /></button>}
                      {canDelete && <button className="btn-ghost p-1.5 text-red-600" onClick={() => setDel(p)} aria-label={t('common.delete')}><Trash2 className="h-4 w-4" /></button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {list.data && <Pager page={list.page} totalPages={list.data.totalPages} onChange={list.setPage} />}
      {editing && <ProductForm product={editing === 'new' ? null : editing} cats={cats} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      {detail && <ProductDetail product={detail} onClose={() => setDetail(null)} onChanged={list.reload} />}
      {bulk && <BulkModal ids={[...selected]} cats={cats} onClose={() => setBulk(false)} onDone={n => { setBulk(false); setMsg({ kind: 'success', text: t('fm.prod.bulkDone', { n }) }); list.reload(); }} />}
      <Confirm open={!!del} title={t('common.delete')} onCancel={() => setDel(null)} onConfirm={remove}
        message={del === 'bulk' ? t('fm.prod.bulkDeleteText', { n: selected.size }) : del ? t('fm.prod.deleteText', { name: del.name }) : ''} />
    </div>
  );
}

function BulkModal({ ids, cats, onClose, onDone }: { ids: number[]; cats: Category[]; onClose: () => void; onDone: (n: number) => void }) {
  const { t, i18n } = useTranslation();
  const groups = useLoad(() => api.get<{ groups: { id: number; name: string; nameAz: string }[] }>('/api/discounts'), []);
  const [f, setF] = useState({ categoryId: '', reorderLevel: '', discountGroupId: '', active: '' });
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const changes: Record<string, unknown> = {};
    if (f.categoryId) changes.categoryId = Number(f.categoryId);
    if (f.reorderLevel !== '') changes.reorderLevel = Number(f.reorderLevel);
    if (f.discountGroupId) changes.discountGroupId = f.discountGroupId === 'none' ? null : Number(f.discountGroupId);
    if (f.active) changes.active = f.active === 'true';
    if (!Object.keys(changes).length) { setErr(t('fm.prod.bulkNothing')); return; }
    try { const r = await api.post<{ updated: number }>('/api/products/bulk', { ids, changes }); onDone(r.updated ?? ids.length); } catch (ex) { setErr(errorText(t, ex)); }
  };
  return (
    <Modal open title={t('fm.prod.bulkTitle', { n: ids.length })} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label={t('product.category')}><select className="input" value={f.categoryId} onChange={e => setF({ ...f, categoryId: e.target.value })}><option value="">{t('fm.prod.noChange')}</option>{cats.map(c => <option key={c.id} value={c.id}>{catName(c, i18n.language === 'az')}</option>)}</select></Field>
        <Field label={t('product.reorderLevel')}><input className="input" type="number" min={0} placeholder={t('fm.prod.noChange')} value={f.reorderLevel} onChange={e => setF({ ...f, reorderLevel: e.target.value })} /></Field>
        <Field label={t('fm.disc.group')} hint={t('fm.prod.groupHint')}><select className="input" value={f.discountGroupId} onChange={e => setF({ ...f, discountGroupId: e.target.value })}><option value="">{t('fm.prod.noChange')}</option><option value="none">{t('fm.prod.groupByCategory')}</option>{(groups.data?.groups ?? []).map(g => <option key={g.id} value={g.id}>{i18n.language === 'az' ? g.nameAz : g.name}</option>)}</select></Field>
        <Field label={t('common.status')}><select className="input" value={f.active} onChange={e => setF({ ...f, active: e.target.value })}><option value="">{t('fm.prod.noChange')}</option><option value="true">{t('fm.prod.active')}</option><option value="false">{t('fm.prod.inactive')}</option></select></Field>
        <p className="text-xs muted sm:col-span-2">{t('fm.prod.bulkBoycottNote')}</p>
        {err && <div className="sm:col-span-2"><Alert>{err}</Alert></div>}
        <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button><button className="btn-primary">{t('fm.prod.apply')}</button></div>
      </form>
    </Modal>
  );
}

function ProductForm({ product, cats, onClose, onSaved }: { product: Product | null; cats: Category[]; onClose: () => void; onSaved: () => void }) {
  const { t, i18n } = useTranslation();
  const [f, setF] = useState({
    name: product?.name ?? '', brand: product?.brand ?? '', parentCompany: product?.parentCompany ?? '',
    categoryId: product?.categoryId ? String(product.categoryId) : '', supplierName: product?.supplierName ?? '',
    barcode: product?.barcode ?? '', description: product?.description ?? '', packageSize: product?.packageSize?.toString() ?? '',
    unit: product?.unit ?? 'PCS', costPrice: product?.costPrice?.toString() ?? '', originalPrice: product?.originalPrice?.toString() ?? '',
    currentPrice: product?.currentPrice?.toString() ?? '', minPrice: product?.minPrice?.toString() ?? '',
    expirationDate: product?.expirationDate ?? '', initialStock: '0', reorderLevel: product?.reorderLevel?.toString() ?? '10',
  });
  const [err, setErr] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const n = (v: string) => (v.trim() === '' ? null : Number(v));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const body = {
      name: f.name, brand: f.brand || null, parentCompany: f.parentCompany || null, categoryId: Number(f.categoryId),
      supplierName: f.supplierName || null, barcode: f.barcode || null, description: f.description || null,
      packageSize: n(f.packageSize), unit: f.unit, costPrice: n(f.costPrice), originalPrice: n(f.originalPrice),
      currentPrice: n(f.currentPrice), minPrice: n(f.minPrice), expirationDate: f.expirationDate || null,
      initialStock: product ? null : n(f.initialStock), reorderLevel: n(f.reorderLevel),
    };
    try {
      if (product) await api.put(`/api/products/${product.id}`, body);
      else await api.post('/api/products', body);
      onSaved();
    } catch (ex) {
      setErr(errorText(t, ex));
      setFields(ex instanceof ApiError && ex.fields ? ex.fields : {});
    }
  };
  return (
    <Modal open title={product ? t('product.edit') : t('product.new')} onClose={onClose} wide>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="sm:col-span-2"><Field label={t('product.name')} error={fields.name}><input className="input" required value={f.name} onChange={set('name')} /></Field></div>
        <Field label={t('product.category')} error={fields.categoryId}>
          <select className="input" required value={f.categoryId} onChange={set('categoryId')}>
            <option value="">{t('common.select')}</option>
            {cats.map(c => <option key={c.id} value={c.id}>{catName(c, i18n.language === 'az')}</option>)}
          </select>
        </Field>
        <Field label={t('product.brand')}><input className="input" value={f.brand} onChange={set('brand')} /></Field>
        <Field label={t('product.parentCompany')}><input className="input" value={f.parentCompany} onChange={set('parentCompany')} /></Field>
        <Field label={t('product.supplier')}><input className="input" value={f.supplierName} onChange={set('supplierName')} /></Field>
        <Field label={t('product.barcode')} error={fields.barcode}><input className="input" inputMode="numeric" pattern="[0-9]{6,14}" value={f.barcode} onChange={set('barcode')} /></Field>
        <Field label={t('product.packageSize')}><input className="input" type="number" step="0.001" min="0" value={f.packageSize} onChange={set('packageSize')} /></Field>
        <Field label={t('product.unit')}>
          <select className="input" value={f.unit} onChange={set('unit')}>{['PCS', 'KG', 'G', 'L', 'ML'].map(u => <option key={u}>{u}</option>)}</select>
        </Field>
        <Field label={`${t('product.costPrice')} (${getCurrency()})`} error={fields.costPrice}><input className="input" type="number" step="0.01" min="0" required value={f.costPrice} onChange={set('costPrice')} /></Field>
        <Field label={`${t('product.originalPrice')} (${getCurrency()})`} error={fields.originalPrice}><input className="input" type="number" step="0.01" min="0.01" required value={f.originalPrice} onChange={set('originalPrice')} /></Field>
        <Field label={`${t('product.currentPrice')} (${getCurrency()})`}><input className="input" type="number" step="0.01" min="0.01" value={f.currentPrice} onChange={set('currentPrice')} /></Field>
        <Field label={`${t('product.minPrice')} (${getCurrency()})`}><input className="input" type="number" step="0.01" min="0" value={f.minPrice} onChange={set('minPrice')} /></Field>
        <Field label={t('product.expirationDate')} error={fields.expirationDate}><input className="input" type="date" value={f.expirationDate} onChange={set('expirationDate')} /></Field>
        {!product && <Field label={t('product.initialStock')}><input className="input" type="number" min="0" step="1" value={f.initialStock} onChange={set('initialStock')} /></Field>}
        <Field label={t('product.reorderLevel')}><input className="input" type="number" min="0" step="1" value={f.reorderLevel} onChange={set('reorderLevel')} /></Field>
        <div className="sm:col-span-2 lg:col-span-3"><Field label={t('product.description')}><textarea className="input" rows={2} value={f.description} onChange={set('description')} /></Field></div>
        {err && <div className="sm:col-span-2 lg:col-span-3"><Alert>{err}</Alert></div>}
        <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-3">
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn-primary">{t('common.save')}</button>
        </div>
      </form>
    </Modal>
  );
}

interface Comparison { ourUnitPrice?: number; baseUnit?: string; lowestFreshUnitPrice?: number; differencePct?: number; verifiedPriceAvailable: boolean;
  competitors: { id: number; retailerName: string; price: number; currency: string; unitPrice?: number; lastCheckedAt: string; freshness: string; sourceRef: string }[] }

function ProductDetail({ product, onClose, onChanged }: { product: Product; onClose: () => void; onChanged: () => void }) {
  const { t, i18n } = useTranslation();
  const { can } = useAuth();
  const ct = useChartTheme();
  const [p, setP] = useState(product);
  const [history, setHistory] = useState<{ date: string; quantity: number; price: number }[]>([]);
  const [prices, setPrices] = useState<{ id: number; oldPrice: number; newPrice: number; discountPct: number; reason: string; changedAt: string }[]>([]);
  const [comp, setComp] = useState<Comparison | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const batches = useLoad(() => api.get<Batch[]>(`/api/inventory/batches?productId=${product.id}&status=OPEN`), [product.id]);
  const isMgr = can('catalog.read');

  useEffect(() => {
    api.get<typeof history>(`/api/sales/history/${product.id}?days=90`).then(setHistory).catch(() => {});
    api.get<typeof prices>(`/api/products/${product.id}/price-history`).then(setPrices).catch(() => {});
    if (isMgr) api.get<Comparison>(`/api/products/${product.id}/competitors`).then(setComp).catch(() => {});
  }, [product.id, isMgr]);

  const upload = async (file?: File) => {
    if (!file) return;
    try {
      setP(await api.upload<Product>(`/api/products/${p.id}/image`, file));
      onChanged();
    } catch (e) {
      setErr(errorText(t, e));
    }
  };

  return (
    <Modal open title={p.name} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="flex flex-wrap items-start gap-4">
          <ProductThumb src={p.imageUrl} category={p.categoryName} size={112} alt={p.name} />
          <div className="min-w-0 flex-1 space-y-1">
            <ProductName name={p.name} status={p.boycott.status} className="text-lg" />
            <div className="text-sm muted">{p.brand ?? '—'} · {i18n.language === 'az' ? p.categoryNameAz : p.categoryName} {p.barcode && `· ${p.barcode}`}</div>
            <div className="flex flex-wrap gap-2">
              <ExpiryBadge status={p.expirationStatus} days={p.daysToExpiry} />
              {p.pricingRestricted && <PricingRestricted reason={p.pricingBlockReason} />}
              {!p.availableForSale && <span className="badge bg-slate-200 text-slate-700 dark:bg-navy-800 dark:text-slate-300">{t('product.notForSale')}</span>}
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-1 pt-2 text-sm sm:grid-cols-4">
              <div><span className="muted">{t('product.stock')}:</span> {num(p.stock)}</div>
              <div><span className="muted">{t('product.costPrice')}:</span> {money(p.costPrice)}</div>
              <div><span className="muted">{t('product.originalPrice')}:</span> {money(p.originalPrice)}</div>
              <div><span className="muted">{t('product.currentPrice')}:</span> {money(p.currentPrice)}</div>
              <div><span className="muted">{t('product.expirationDate')}:</span> {date(p.expirationDate)}</div>
              <div><span className="muted">{t('product.supplier')}:</span> {p.supplierName ?? '—'}</div>
              <div><span className="muted">{t('product.createdAt')}:</span> {date(p.createdAt)}</div>
            </div>
            {can('products.write') && (
              <label className="btn-secondary mt-2 cursor-pointer">
                <Upload className="h-4 w-4" /> {t('product.uploadImage')}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => upload(e.target.files?.[0])} />
              </label>
            )}
          </div>
        </div>
        {err && <Alert>{err}</Alert>}
        <BoycottDetails info={p.boycott} />
        <div>
          <h3 className="mb-2 text-sm font-semibold">{t('fm.inv.tabBatches')}</h3>
          {!batches.data ? <Skeleton rows={2} /> : batches.data.length === 0 ? <Empty /> : (
            <table className="table text-sm"><thead><tr><th>{t('fm.inv.batch')}</th><th>{t('fm.inv.qty')}</th><th>{t('product.expirationDate')}</th><th>{t('fm.inv.purchaseDate')}</th></tr></thead>
              <tbody>{batches.data.map(b => <tr key={b.id}><td className="font-mono text-xs">{b.batchCode ?? `#${b.id}`}</td><td>{num(b.quantityRemaining)}</td><td>{date(b.expirationDate)} {b.status === 'EXPIRED' && <span className="badge ml-1 bg-red-600 text-white">{t('fm.exp.expiredBadge')}</span>}</td><td>{date(b.purchaseDate)}</td></tr>)}</tbody></table>
          )}
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">{t('product.salesHistory')}</h3>
          {history.length === 0 ? <Empty /> : (
            <ChartBox height={180}>
              <ResponsiveContainer>
                <LineChart data={history} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={ct.grid} vertical={false} />
                  <XAxis dataKey="date" tick={ct.tick} axisLine={false} tickLine={false} minTickGap={30} tickFormatter={v => date(String(v))} />
                  <YAxis tick={ct.tick} axisLine={false} tickLine={false} width={36} />
                  <Tooltip {...ct.tooltip} labelFormatter={v => date(String(v))} formatter={(v: unknown) => [num(Number(v)), t('dash.units')]} />
                  <Line type="monotone" dataKey="quantity" stroke={ct.brand} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </ChartBox>
          )}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-semibold">{t('product.priceHistory')}</h3>
            {prices.length === 0 ? <Empty /> : (
              <table className="table"><tbody>
                {prices.slice(0, 8).map(h => (
                  <tr key={h.id}><td className="text-xs muted">{dateTime(h.changedAt)}</td><td>{money(h.oldPrice)} → {money(h.newPrice)}</td><td className="text-xs">{h.reason}</td></tr>
                ))}
              </tbody></table>
            )}
          </div>
          {isMgr && (
            <div>
              <h3 className="mb-2 text-sm font-semibold">{t('product.competitors')}</h3>
              {!comp || !comp.verifiedPriceAvailable ? <Alert kind="info">{t('comp.none')}</Alert> : (
                <>
                  <div className="mb-2 text-sm">{t('comp.ourUnit')}: {money(comp.ourUnitPrice)} / {comp.baseUnit} · {t('comp.difference')}: {pct(comp.differencePct)}</div>
                  <table className="table"><tbody>
                    {comp.competitors.map(c => (
                      <tr key={c.id}><td>{c.retailerName}</td><td>{money(c.price)}</td><td className="text-xs">{t(`comp.${c.freshness}`)}</td>
                        <td className="text-xs"><a className="underline" href={c.sourceRef.startsWith('http') ? c.sourceRef : undefined} target="_blank" rel="noopener noreferrer">{t('common.source')}</a></td></tr>
                    ))}
                  </tbody></table>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
