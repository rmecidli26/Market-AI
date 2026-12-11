import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Boxes, CalendarClock, Download, FileBarChart, FolderTree, History, Package, Receipt, ShieldBan, Tags, Upload } from 'lucide-react';
import { api, qs } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Alert, Empty, ErrorState, PageHeader, Section, Skeleton, date, dateTime, errorText, money, num, useLoad } from '../components/ui';
import type { Cat } from './CategoriesPage';

const KINDS = [
  { id: 'inventory', icon: Boxes }, { id: 'products', icon: Package }, { id: 'categories', icon: FolderTree },
  { id: 'expiration', icon: CalendarClock }, { id: 'discounts', icon: Tags }, { id: 'boycott', icon: ShieldBan },
  { id: 'imports', icon: Upload }, { id: 'stock_movements', icon: History }, { id: 'sales', icon: Receipt },
] as const;
type Kind = (typeof KINDS)[number]['id'];
interface Report { kind: string; from: string; to: string; summary: Record<string, number>; rows: Record<string, unknown>[]; columns: string[] }

const MONEY = /price|value|revenue|cost|profit|amount/;
const DATE = /(^|_)(date|created|expiration|day)$|_at$/;

export default function ReportsPage() {
  const { t, i18n } = useTranslation();
  const az = i18n.language === 'az';
  const { can } = useAuth();
  const [kind, setKind] = useState<Kind>('inventory');
  const [f, setF] = useState({ from: '', to: '', categoryId: '', boycott: '' });
  const cats = useLoad(() => api.get<Cat[]>('/api/categories'), []);
  const params = { from: f.from, to: f.to, categoryId: f.categoryId, boycott: f.boycott };
  const rep = useLoad(() => api.get<Report>(`/api/reports/${kind}${qs(params)}`), [kind, f.from, f.to, f.categoryId, f.boycott]);
  const [err, setErr] = useState<string | null>(null);
  const col = (c: string) => t(`fm.rep.cols.${c}`, { defaultValue: c.replace(/_/g, ' ') });
  const cell = (c: string, v: unknown) => {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v === 'boolean') return v ? t('common.yes') : t('common.no');
    if (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))) return MONEY.test(c) ? money(Number(v)) : num(Number(v), Number.isInteger(Number(v)) ? 0 : 1);
    if (typeof v === 'string' && DATE.test(c)) return v.length > 10 ? dateTime(v) : date(v);
    return String(v);
  };
  const exportXlsx = () => api.download(`/api/reports/${kind}/export${qs({ ...params, lang: az ? 'az' : 'en' })}`, `market-ai-${kind}.xlsx`).catch(e => setErr(errorText(t, e)));
  const boycottCol = (row: Record<string, unknown>) => row.boycott_status === 'RESTRICTED' || row.boycott_status === 'FLAGGED';

  return (
    <div className="space-y-5">
      <PageHeader title={t('nav.reports')} subtitle={t('fm.rep.subtitle')} crumbs={[{ label: 'Market AI', to: '/' }, { label: t('nav.reports') }]}
        actions={can('export.data') && <button className="btn-primary" onClick={exportXlsx}><Download className="h-4 w-4" />{t('fm.rep.export')}</button>} />
      {err && <Alert onClose={() => setErr(null)}>{err}</Alert>}
      <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
        <nav className="card h-max space-y-1 p-2" aria-label={t('nav.reports')}>
          {KINDS.map(k => {
            const Icon = k.icon;
            return <button key={k.id} onClick={() => setKind(k.id)} className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${kind === k.id ? 'bg-forest text-cream' : 'hover:bg-cream dark:hover:bg-forest-700'}`}><Icon className="h-4 w-4" />{t(`fm.rep.kinds.${k.id}`)}</button>;
          })}
        </nav>
        <div className="space-y-5">
          <div className="card grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
            <label><span className="label">{t('fm.rep.from')}</span><input className="input" type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></label>
            <label><span className="label">{t('fm.rep.to')}</span><input className="input" type="date" value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></label>
            <label><span className="label">{t('product.category')}</span>
              <select className="input" value={f.categoryId} onChange={e => setF({ ...f, categoryId: e.target.value })}>
                <option value="">{t('common.all')}</option>
                {(cats.data ?? []).map(c => <option key={c.id} value={c.id}>{c.parentId ? '— ' : ''}{az ? c.nameAz : c.name}</option>)}
              </select>
            </label>
            <label><span className="label">{t('boycott.title')}</span>
              <select className="input" value={f.boycott} onChange={e => setF({ ...f, boycott: e.target.value })}>
                <option value="">{t('common.all')}</option><option value="NOT_BOYCOTT">{t('boycott.tabNormal')}</option><option value="BOYCOTT">{t('boycott.tabBoycott')}</option>
              </select>
            </label>
          </div>
          {rep.error ? <ErrorState error={rep.error} onRetry={rep.reload} /> : rep.loading && !rep.data ? <Skeleton rows={8} /> : rep.data && <>
            {Object.keys(rep.data.summary ?? {}).length > 0 && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {Object.entries(rep.data.summary).map(([k, v]) => (
                  <div key={k} className="card p-4"><div className="kpi-value">{MONEY.test(k.replace(/([A-Z])/g, '_$1').toLowerCase()) ? money(Number(v)) : num(Number(v), Number.isInteger(Number(v)) ? 0 : 1)}</div><div className="mt-1 text-xs font-semibold muted">{t(`fm.rep.sum.${k}`, { defaultValue: k })}</div></div>
                ))}
              </div>
            )}
            <Section title={<span className="flex items-center gap-2"><FileBarChart className="h-4 w-4" />{t(`fm.rep.kinds.${kind}`)} <span className="text-xs font-medium muted">{date(rep.data.from)} – {date(rep.data.to)} · {t('fm.rep.rows', { n: rep.data.rows.length })}</span></span>}>
              {rep.data.rows.length === 0 ? <Empty /> : (
                <div className="max-h-[600px] overflow-auto">
                  <table className="table text-sm">
                    <thead className="sticky top-0"><tr>{rep.data.columns.map(c => <th key={c}>{col(c)}</th>)}</tr></thead>
                    <tbody>{rep.data.rows.map((r, i) => (
                      <tr key={i}>{rep.data!.columns.map(c => <td key={c} className={c === 'name' && 'boycott_status' in r ? (boycottCol(r) ? 'font-semibold text-red-600' : 'font-semibold text-green-700 dark:text-green-400') : ''}>{cell(c, r[c])}</td>)}</tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </Section>
          </>}
        </div>
      </div>
    </div>
  );
}
