import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { FileUp, PackagePlus, ScanLine } from 'lucide-react';
import { api, qs } from '../api/client';
import type { Page, Product } from '../api/types';
import { ProductName } from '../components/badges';
import { Alert, Field, Section, errorText, money } from '../components/ui';
import { catName } from './ProductsPage';
import { useCategories } from './useCategories';

type Mode = 'scan' | 'file';
type Kind = 'products' | 'sales' | 'context';
interface Issue { field: string; code: string }
interface Row { row: number; valid: boolean; action: string; data: Record<string, unknown>; errors: Issue[]; warnings: Issue[]; boycott: { status?: string } }
interface Result { fileName: string; validStructure: boolean; missingColumns: string[]; unknownColumns: string[]; totalRows: number; validRows: number; errorRows: number; created: number; updated: number; committed: boolean; rows: Row[] }

const ENDPOINT: Record<Kind, string> = { products: '/api/import/products', sales: '/api/import/sales', context: '/api/import/context' };

/** "Anbara əlavə et": receive goods by barcode (USB scanners type like a keyboard) or upload Excel / CSV / SQL. */
export default function AddStockPage() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>('scan');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">{t('stock.title')}</h1>
          <p className="muted text-sm">{t('stock.subtitle')}</p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-300 p-1 dark:border-navy-700" role="tablist">
          <button role="tab" aria-selected={mode === 'scan'} className={mode === 'scan' ? 'btn-primary' : 'btn-ghost'} onClick={() => setMode('scan')}><ScanLine className="h-4 w-4" /> {t('stock.tabScan')}</button>
          <button role="tab" aria-selected={mode === 'file'} className={mode === 'file' ? 'btn-primary' : 'btn-ghost'} onClick={() => setMode('file')}><FileUp className="h-4 w-4" /> {t('stock.tabFile')}</button>
        </div>
      </div>
      {mode === 'scan' ? <ScanReceive /> : <FileUpload />}
    </div>
  );
}

function ScanReceive() {
  const { t, i18n } = useTranslation();
  const cats = useCategories();
  const input = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [found, setFound] = useState<Product | null | undefined>(undefined);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [log, setLog] = useState<{ name: string; status?: string; qty: number; total: number }[]>([]);
  const in10 = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  const [rx, setRx] = useState({ quantity: '24', unitCost: '', expirationDate: in10, reference: '' });
  const [np, setNp] = useState({ name: '', brand: '', categoryId: '', costPrice: '', originalPrice: '', expirationDate: in10, unit: 'PCS' });
  const [check, setCheck] = useState<{ status: string; boycottBrand?: string } | null>(null);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (found !== null) return;
    const id = window.setTimeout(() => {
      if (!np.brand && !np.name) return setCheck(null);
      api.post<{ status: string; boycottBrand?: string }>('/api/boycott/check', { brand: np.brand, productName: np.name, barcode: code }).then(setCheck).catch(() => setCheck(null));
    }, 300);
    return () => window.clearTimeout(id);
  }, [np.brand, np.name, found, code]);

  const lookup = async (e?: FormEvent) => {
    e?.preventDefault();
    const c = code.trim();
    if (!c) return;
    setMsg(null);
    try {
      const page = await api.get<Page<Product>>(`/api/products${qs({ q: c, size: 5 })}`);
      const p = page.content.find(x => x.barcode === c) ?? null;
      setFound(p);
      if (p) setRx(r => ({ ...r, unitCost: String(p.costPrice) }));
    } catch (ex) { setMsg({ kind: 'error', text: errorText(t, ex) }); }
  };
  const reset = (text: string) => { setMsg({ kind: 'success', text }); setFound(undefined); setCode(''); input.current?.focus(); };

  const receive = async (e: FormEvent) => {
    e.preventDefault();
    if (!found) return;
    try {
      await api.post(`/api/inventory/${found.id}/incoming`, { quantity: Number(rx.quantity), unitCost: rx.unitCost ? Number(rx.unitCost) : undefined, expirationDate: rx.expirationDate || undefined, reference: rx.reference || undefined });
      const total = found.stock + Number(rx.quantity);
      setLog(l => [{ name: found.name, status: found.boycott.status, qty: Number(rx.quantity), total }, ...l].slice(0, 20));
      reset(t('stock.received', { name: found.name, qty: rx.quantity, total }));
    } catch (ex) { setMsg({ kind: 'error', text: errorText(t, ex) }); }
  };
  const create = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const p = await api.post<Product>('/api/products', {
        name: np.name, brand: np.brand || undefined, categoryId: Number(np.categoryId), barcode: code.trim() || undefined,
        costPrice: Number(np.costPrice), originalPrice: Number(np.originalPrice), expirationDate: np.expirationDate || undefined,
        unit: np.unit, initialStock: Number(rx.quantity),
      });
      setLog(l => [{ name: p.name, status: p.boycott.status, qty: Number(rx.quantity), total: p.stock }, ...l].slice(0, 20));
      setNp(n => ({ ...n, name: '', brand: '', costPrice: '', originalPrice: '' }));
      reset(t('stock.created', { name: p.name, qty: rx.quantity }));
    } catch (ex) { setMsg({ kind: 'error', text: errorText(t, ex) }); }
  };
  const tone = check?.status === 'RESTRICTED' || check?.status === 'FLAGGED' ? 'error' : check?.status === 'UNDER_REVIEW' ? 'warning' : 'success';

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Section title={t('stock.scanTitle')}>
        <form onSubmit={lookup} className="flex gap-2">
          <input ref={input} className="input text-lg tracking-wider" inputMode="numeric" placeholder={t('stock.scanPlaceholder')} value={code} onChange={e => { setCode(e.target.value); setFound(undefined); }} aria-label={t('product.barcode')} />
          <button className="btn-primary">{t('common.search')}</button>
        </form>
        <p className="mt-2 text-xs muted">{t('stock.scanHelp')}</p>
        {msg && <div className="mt-3"><Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert></div>}

        {found && (
          <form onSubmit={receive} className="mt-4 space-y-3 rounded-xl bg-slate-50 p-4 dark:bg-navy-950/60">
            <div className="text-xs muted">{t('stock.found', { stock: found.stock })}</div>
            <ProductName name={found.name} status={found.boycott.status} className="text-lg" />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('stock.qty')}><input className="input" type="number" min={1} required value={rx.quantity} onChange={e => setRx({ ...rx, quantity: e.target.value })} /></Field>
              <Field label={t('product.costPrice')}><input className="input" type="number" step="0.01" min={0} value={rx.unitCost} onChange={e => setRx({ ...rx, unitCost: e.target.value })} /></Field>
              <Field label={t('product.expirationDate')}><input className="input" type="date" value={rx.expirationDate} onChange={e => setRx({ ...rx, expirationDate: e.target.value })} /></Field>
              <Field label={t('stock.invoice')}><input className="input" value={rx.reference} onChange={e => setRx({ ...rx, reference: e.target.value })} placeholder="Q-1042" /></Field>
            </div>
            <button className="btn-primary"><PackagePlus className="h-4 w-4" /> {t('stock.addToWarehouse')}</button>
          </form>
        )}

        {found === null && (
          <form onSubmit={create} className="mt-4 space-y-3 rounded-xl bg-slate-50 p-4 dark:bg-navy-950/60">
            <div className="text-xs muted">{t('stock.notFound', { code })}</div>
            <div className="text-lg font-semibold">{t('stock.newProduct')}</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('product.name')}><input className="input" required value={np.name} onChange={e => setNp({ ...np, name: e.target.value })} /></Field>
              <Field label={t('product.brand')}><input className="input" value={np.brand} onChange={e => setNp({ ...np, brand: e.target.value })} /></Field>
              <Field label={t('product.category')}>
                <select className="input" required value={np.categoryId} onChange={e => setNp({ ...np, categoryId: e.target.value })}>
                  <option value="" />
                  {cats.map(c => <option key={c.id} value={c.id}>{catName(c, i18n.language === 'az')}</option>)}
                </select>
              </Field>
              <Field label={t('stock.qty')}><input className="input" type="number" min={1} required value={rx.quantity} onChange={e => setRx({ ...rx, quantity: e.target.value })} /></Field>
              <Field label={t('product.costPrice')}><input className="input" type="number" step="0.01" min={0.01} required value={np.costPrice} onChange={e => setNp({ ...np, costPrice: e.target.value })} /></Field>
              <Field label={t('product.originalPrice')}><input className="input" type="number" step="0.01" min={0.01} required value={np.originalPrice} onChange={e => setNp({ ...np, originalPrice: e.target.value })} /></Field>
              <Field label={t('product.expirationDate')}><input className="input" type="date" value={np.expirationDate} onChange={e => setNp({ ...np, expirationDate: e.target.value })} /></Field>
            </div>
            {check && <Alert kind={tone}>{t(`stock.check.${check.status}`, { brand: check.boycottBrand ?? '' })}</Alert>}
            <button className="btn-primary"><PackagePlus className="h-4 w-4" /> {t('stock.createAndAdd')}</button>
          </form>
        )}
      </Section>
      <Section title={t('stock.sessionLog')}>
        {log.length === 0 ? <p className="muted text-sm">{t('stock.nothingYet')}</p> : (
          <table className="table"><tbody>{log.map((l, i) => (
            <tr key={i}><td><ProductName name={l.name} status={l.status as never} /></td><td className="text-right font-semibold">+{l.qty}</td><td className="text-right muted">{l.total}</td></tr>
          ))}</tbody></table>
        )}
      </Section>
    </div>
  );
}

function FileUpload() {
  const { t } = useTranslation();
  const [kind, setKind] = useState<Kind>('products');
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const run = async (commit: boolean) => {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const r = await api.upload<Result>(`${ENDPOINT[kind]}?commit=${commit}`, file);
      setRes(r);
      if (commit) setMsg({ kind: 'success', text: t('stock.fileDone', { n: r.created + r.updated }) });
    } catch (ex) { setMsg({ kind: 'error', text: errorText(t, ex) }); } finally { setBusy(false); }
  };
  const tmpl = (format: 'xlsx' | 'csv') => api.download(`/api/import/templates/${kind === 'products' ? 'products' : kind}${qs({ format })}`, `market-ai-${kind}.${format}`);
  const name = (r: Row) => String(r.data.name ?? r.data.product_name ?? r.data.barcode ?? r.data.date ?? '');
  return (
    <Section title={t('stock.fileTitle')}>
      <div className="grid gap-3 md:grid-cols-3">
        {(['products', 'sales', 'context'] as Kind[]).map(k => (
          <button key={k} onClick={() => { setKind(k); setRes(null); }} className={`rounded-xl border p-4 text-left transition ${kind === k ? 'border-navy-600 bg-navy-50 dark:bg-navy-800/50' : 'border-slate-200 hover:border-navy-300 dark:border-navy-800'}`}>
            <div className="font-semibold">{t(`stock.kind.${k}`)}</div>
            <div className="mt-1 text-xs muted">{t(`stock.kindHelp.${k}`)}</div>
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input type="file" accept=".xlsx,.csv,.sql,.txt" onChange={e => { setFile(e.target.files?.[0] ?? null); setRes(null); }} className="input max-w-sm" aria-label={t('stock.chooseFile')} />
        <button className="btn-secondary" disabled={!file || busy} onClick={() => run(false)}>{t('stock.preview')}</button>
        <button className="btn-primary" disabled={!res || !res.validStructure || res.validRows === 0 || busy || res.committed} onClick={() => run(true)}>{t('stock.commit', { n: res?.validRows ?? 0 })}</button>
        <span className="ml-auto flex gap-2 text-xs">
          {kind === 'products' && <button className="btn-ghost" onClick={() => tmpl('xlsx')}>{t('stock.templateXlsx')}</button>}
          <button className="btn-ghost" onClick={() => tmpl('csv')}>{t('stock.templateCsv')}</button>
        </span>
      </div>
      <p className="mt-2 text-xs muted">{t('stock.formats')}</p>
      {msg && <div className="mt-3"><Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert></div>}
      {res && !res.validStructure && <div className="mt-3"><Alert>{t('stock.missingColumns', { cols: res.missingColumns.join(', ') })}</Alert></div>}
      {res && res.validStructure && (
        <div className="mt-4 overflow-x-auto">
          <div className="mb-2 text-sm"><b>{res.totalRows}</b> {t('stock.rows')} · <span className="text-green-700 dark:text-green-400">{res.validRows} {t('stock.valid')}</span> · <span className="text-red-600">{res.errorRows} {t('stock.invalid')}</span></div>
          <table className="table">
            <thead><tr><th>#</th><th>{t('product.name')}</th><th>{t('stock.action')}</th><th>{t('stock.qty')}</th><th>{t('stock.problems')}</th></tr></thead>
            <tbody>{res.rows.slice(0, 300).map(r => (
              <tr key={r.row} className={r.valid ? '' : 'bg-red-50/60 dark:bg-red-950/20'}>
                <td className="muted">{r.row}</td>
                <td>{kind === 'products' ? <ProductName name={name(r)} status={(r.boycott.status ?? 'CLEAR') as never} /> : name(r)}</td>
                <td className="text-xs">{t(`stock.actions.${r.action}`, { defaultValue: r.action })}</td>
                <td>{String(r.data.quantity ?? r.data.customers ?? '')}{r.data.unit_price ? ` × ${money(Number(r.data.unit_price))}` : ''}</td>
                <td className="text-xs text-red-700 dark:text-red-400">{[...r.errors, ...r.warnings].map(i => `${i.field}: ${t(`importCodes.${i.code}`, { defaultValue: i.code })}`).join('; ')}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
