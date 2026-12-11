import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ChevronRight, FolderPlus, ImagePlus, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { ProductThumb } from '../components/produce';
import { Alert, Confirm, Empty, ErrorState, Field, Modal, PageHeader, Skeleton, errorText, money, num, useLoad } from '../components/ui';

export interface Cat {
  id: number; name: string; nameAz: string; parentId?: number | null; description?: string; descriptionAz?: string; imageUrl?: string;
  perishable: boolean; defaultElasticity: number; sortOrder: number; productCount: number; totalProductCount: number; childCount: number;
  stockValue: number; discountGroupId?: number | null; updatedAt?: string;
}

export default function CategoriesPage() {
  const { t, i18n } = useTranslation();
  const az = i18n.language === 'az';
  const { can } = useAuth();
  const canEdit = can('categories.write');
  const { data, error, loading, reload } = useLoad(() => api.get<Cat[]>('/api/categories'), []);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Cat | 'new' | { parentId: number } | null>(null);
  const [del, setDel] = useState<Cat | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const name = (c: Cat) => (az ? c.nameAz : c.name);

  const tree = useMemo(() => {
    const all = data ?? [];
    const match = (c: Cat) => !q || `${c.name} ${c.nameAz}`.toLowerCase().includes(q.toLowerCase());
    return all.filter(c => !c.parentId).map(p => ({ parent: p, children: all.filter(c => c.parentId === p.id) }))
      .filter(n => match(n.parent) || n.children.some(match));
  }, [data, q]);

  const remove = async () => {
    if (!del) return;
    setBusy(true);
    try { await api.del(`/api/categories/${del.id}`); setMsg({ kind: 'success', text: t('fm.cat.deleted') }); setDel(null); void reload(); }
    catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); setDel(null); }
    finally { setBusy(false); }
  };
  const upload = async (c: Cat, f: File) => {
    try { await api.upload(`/api/categories/${c.id}/image`, f); void reload(); } catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); }
  };

  const row = (c: Cat, child: boolean) => (
    <div key={c.id} className={`flex flex-wrap items-center gap-4 px-5 py-3.5 ${child ? 'bg-cream/40 pl-12 dark:bg-forest-900/30' : ''}`}>
      {child && <ChevronRight className="-ml-6 h-4 w-4 muted" />}
      <ProductThumb src={c.imageUrl} category={c.name} size={child ? 36 : 48} alt={name(c)} />
      <div className="min-w-[180px] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold">{name(c)}</span>
          {c.perishable && <span className="badge bg-leaf/15 text-leaf dark:text-matcha">{t('fm.cat.perishable')}</span>}
          {c.discountGroupId && <Link to="/discounts" className="badge bg-matcha/30 text-forest hover:bg-matcha/50 dark:text-cream">{t('fm.cat.hasGroup')}</Link>}
        </div>
        <div className="line-clamp-1 text-xs muted">{(az ? c.descriptionAz : c.description) || (az ? c.name : c.nameAz)}</div>
      </div>
      <div className="text-right text-sm"><div className="font-bold">{num(child ? c.productCount : c.totalProductCount)}</div><div className="text-[11px] muted">{t('fm.cat.products')}</div></div>
      <div className="hidden w-28 text-right text-sm sm:block"><div className="font-bold">{money(c.stockValue)}</div><div className="text-[11px] muted">{t('fm.kpi.stockValue')}</div></div>
      <div className="flex gap-1">
        <Link to={`/products?categoryId=${c.id}`} className="btn-ghost px-2.5 py-1.5 text-xs">{t('fm.cat.viewProducts')}</Link>
        {canEdit && <>
          {!child && <button className="btn-ghost p-2" title={t('fm.cat.addSub')} aria-label={t('fm.cat.addSub')} onClick={() => setEditing({ parentId: c.id })}><FolderPlus className="h-4 w-4" /></button>}
          <label className="btn-ghost cursor-pointer p-2" title={t('fm.cat.image')} aria-label={t('fm.cat.image')}>
            <ImagePlus className="h-4 w-4" /><input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void upload(c, f); e.target.value = ''; }} />
          </label>
          <button className="btn-ghost p-2" aria-label={t('common.edit')} onClick={() => setEditing(c)}><Pencil className="h-4 w-4" /></button>
          <button className="btn-ghost p-2 text-red-600" aria-label={t('common.delete')} onClick={() => setDel(c)}><Trash2 className="h-4 w-4" /></button>
        </>}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader title={t('nav.categories')} subtitle={t('fm.cat.subtitle')} crumbs={[{ label: 'Market AI', to: '/' }, { label: t('nav.categories') }]}
        actions={canEdit && <button className="btn-primary" onClick={() => setEditing('new')}><Plus className="h-4 w-4" />{t('fm.cat.new')}</button>} />
      {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 muted" />
        <input className="input pl-9" placeholder={t('common.search')} value={q} onChange={e => setQ(e.target.value)} aria-label={t('common.search')} />
      </div>
      {error ? <ErrorState error={error} onRetry={reload} /> : (
        <div className="card divide-y divide-sand/60 overflow-hidden p-0 dark:divide-forest-700">
          {loading && !data ? <div className="p-5"><Skeleton rows={6} /></div> : tree.length === 0 ? <Empty>{t('fm.cat.empty')}</Empty>
            : tree.map(n => <div key={n.parent.id}>{row(n.parent, false)}{n.children.map(c => row(c, true))}</div>)}
        </div>
      )}
      {editing && <CategoryForm cat={typeof editing === 'object' && 'id' in editing ? editing : null}
        parentId={typeof editing === 'object' && 'parentId' in editing && !('id' in editing) ? editing.parentId : undefined}
        parents={(data ?? []).filter(c => !c.parentId)} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); setMsg({ kind: 'success', text: t('common.saved') }); void reload(); }} />}
      <Confirm open={!!del} title={t('fm.cat.deleteTitle')} busy={busy} onCancel={() => setDel(null)} onConfirm={remove}
        message={del && (del.totalProductCount > 0 || del.childCount > 0 ? <Alert kind="warning">{t('fm.cat.deleteBlocked', { n: del.totalProductCount, c: del.childCount })}</Alert> : t('fm.cat.deleteText', { name: name(del) }))} />
    </div>
  );
}

function CategoryForm({ cat, parentId, parents, onClose, onSaved }: { cat: Cat | null; parentId?: number; parents: Cat[]; onClose: () => void; onSaved: () => void }) {
  const { t, i18n } = useTranslation();
  const [f, setF] = useState({
    name: cat?.name ?? '', nameAz: cat?.nameAz ?? '', description: cat?.description ?? '', descriptionAz: cat?.descriptionAz ?? '',
    parentId: String(cat?.parentId ?? parentId ?? ''), perishable: cat?.perishable ?? false, sortOrder: String(cat?.sortOrder ?? 0),
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const body = { ...f, parentId: f.parentId ? Number(f.parentId) : null, sortOrder: Number(f.sortOrder) || 0, defaultElasticity: cat?.defaultElasticity ?? null };
    try { cat ? await api.put(`/api/categories/${cat.id}`, body) : await api.post('/api/categories', body); onSaved(); }
    catch (ex) { setErr(errorText(t, ex)); } finally { setBusy(false); }
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open title={cat ? t('fm.cat.edit') : t('fm.cat.new')} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label={`${t('fm.cat.name')} (AZ)`}><input className="input" required maxLength={100} value={f.nameAz} onChange={set('nameAz')} /></Field>
        <Field label={`${t('fm.cat.name')} (EN)`}><input className="input" required maxLength={100} value={f.name} onChange={set('name')} /></Field>
        <Field label={`${t('fm.cat.description')} (AZ)`}><textarea className="input min-h-[72px]" value={f.descriptionAz} onChange={set('descriptionAz')} /></Field>
        <Field label={`${t('fm.cat.description')} (EN)`}><textarea className="input min-h-[72px]" value={f.description} onChange={set('description')} /></Field>
        <Field label={t('fm.cat.parent')} hint={t('fm.cat.parentHint')}>
          <select className="input" value={f.parentId} onChange={set('parentId')}>
            <option value="">{t('fm.cat.topLevel')}</option>
            {parents.filter(p => p.id !== cat?.id).map(p => <option key={p.id} value={p.id}>{i18n.language === 'az' ? p.nameAz : p.name}</option>)}
          </select>
        </Field>
        <Field label={t('fm.cat.sortOrder')}><input className="input" type="number" value={f.sortOrder} onChange={set('sortOrder')} /></Field>
        <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-2">
          <input type="checkbox" className="h-4 w-4 accent-leaf" checked={f.perishable} onChange={e => setF({ ...f, perishable: e.target.checked })} />{t('fm.cat.perishableLabel')}
        </label>
        {err && <div className="sm:col-span-2"><Alert>{err}</Alert></div>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn-primary" disabled={busy}>{t('common.save')}</button>
        </div>
      </form>
    </Modal>
  );
}
