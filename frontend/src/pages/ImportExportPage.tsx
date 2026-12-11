import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Database, Download, FileCheck2, FileCode2, FileSpreadsheet, FileUp, History, ShieldCheck } from 'lucide-react';
import { api } from '../api/client';
import type { BoycottStatus } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { ProductName } from '../components/badges';
import { Alert, Confirm, Empty, ErrorState, FileDrop, PageHeader, Section, Skeleton, Spinner, Tabs, dateTime, errorText, num, useLoad } from '../components/ui';

interface Issue { field: string; code: string; value?: string }
interface Row { row: number; valid: boolean; action?: string; data: Record<string, unknown>; errors: Issue[]; warnings?: Issue[]; boycott?: { status?: BoycottStatus; reason?: string } }
interface Result { fileName: string; validStructure: boolean; missingColumns: string[]; unknownColumns?: string[]; totalRows: number; validRows: number; errorRows: number; created: number; updated: number; committed: boolean; rows: Row[] }
interface Headers { headers: string[]; sample: unknown[][]; rows: number; suggested: Record<string, string | null>; fields: { key: string; required: boolean }[] }
interface CatResult { fileName: string; totalRows: number; created: number; updated: number; wouldCreate: number; wouldUpdate: number; errors: { row: number; code: string; message?: string }[]; committed: boolean }
interface FullResult { fileName: string; tables: Record<string, number>; committed: boolean; errors: unknown[]; existingProducts: number }
interface Job { id: number; fileName: string; importType: string; totalRows: number; importedRows: number; errorRows: number; createdAt: string }
interface Exp { id: number; exportType: string; format: string; rowCount: number; createdAt: string; userName?: string }

type TabId = 'excel' | 'sql' | 'other' | 'export' | 'history';

export default function ImportExportPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [tab, setTab] = useState<TabId>(can('import.data') ? 'excel' : 'export');
  const items: { id: TabId; label: string }[] = [
    ...(can('import.data') ? [{ id: 'excel' as const, label: t('fm.io.tabExcel') }, { id: 'sql' as const, label: t('fm.io.tabSql') }, { id: 'other' as const, label: t('fm.io.tabOther') }] : []),
    { id: 'export', label: t('fm.io.tabExport') },
    { id: 'history', label: t('fm.io.tabHistory') },
  ];
  return (
    <div className="space-y-5">
      <PageHeader title={t('nav.importExport')} subtitle={t('fm.io.subtitle')} crumbs={[{ label: 'Market AI', to: '/' }, { label: t('nav.importExport') }]} />
      <Tabs value={tab} onChange={setTab} items={items} />
      {tab === 'excel' && <ExcelImport />}
      {tab === 'sql' && <SqlCenter />}
      {tab === 'other' && <OtherImports />}
      {tab === 'export' && <ExportCenter />}
      {tab === 'history' && <HistoryView />}
    </div>
  );
}

function issueText(t: (k: string, o?: Record<string, unknown>) => string, i: Issue) {
  return `${i.field}: ${t(`importCodes.${i.code}`, { defaultValue: i.code })}`;
}

function ResultTable({ result }: { result: Result }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      {!result.validStructure && <Alert>{t('io.missingColumns')}: {result.missingColumns.join(', ')}</Alert>}
      {result.validStructure && (
        <Alert kind={result.committed ? 'success' : result.errorRows ? 'warning' : 'info'}>
          {t('io.summary', { total: result.totalRows, valid: result.validRows, errors: result.errorRows })}
          {result.committed && <> — {t('io.done', { created: result.created, updated: result.updated })}</>}
        </Alert>
      )}
      {!!result.unknownColumns?.length && <div className="text-xs muted">{t('fm.io.ignoredColumns')}: {result.unknownColumns.join(', ')}</div>}
      {result.rows.length > 0 && (
        <div className="max-h-[440px] overflow-auto rounded-xl border border-sand dark:border-forest-700">
          <table className="table text-xs">
            <thead className="sticky top-0"><tr><th>{t('io.row')}</th><th>{t('product.name')}</th><th>{t('io.action')}</th><th>{t('io.errors')}</th><th>{t('io.warnings')}</th></tr></thead>
            <tbody>{result.rows.map(r => (
              <tr key={r.row} className={r.valid ? '' : 'bg-red-50/70 dark:bg-red-950/30'}>
                <td>{r.row}</td>
                <td><ProductName name={String(r.data.name ?? r.data.product_name ?? '—')} status={r.boycott?.status} />{r.boycott?.reason && <div className="text-[11px] muted">{r.boycott.reason}</div>}</td>
                <td>{r.action ? t(`io.${r.action}`, { defaultValue: r.action }) : ''}</td>
                <td className="text-red-700 dark:text-red-400">{r.errors.map(i => issueText(t, i)).join('; ')}</td>
                <td className="text-orange-700 dark:text-orange-300">{(r.warnings ?? []).filter(w => w.code !== 'MISSING_OPTIONAL').map(i => issueText(t, i)).join('; ')}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Excel / CSV product import: drag & drop -> column mapping -> validation preview -> import. */
function ExcelImport() {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [heads, setHeads] = useState<Headers | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (f: File) => {
    setFile(f); setResult(null); setErr(null); setHeads(null); setBusy(true);
    try {
      const h = await api.upload<Headers>('/api/import/headers', f);
      setHeads(h);
      setMapping(Object.fromEntries(h.headers.map(x => [x, h.suggested[x] ?? ''])));
    } catch (e) { setErr(errorText(t, e)); } finally { setBusy(false); }
  };
  const run = async (commit: boolean) => {
    if (!file) return;
    setBusy(true); setErr(null);
    const m = Object.fromEntries(Object.entries(mapping).filter(([, v]) => v));
    try { setResult(await api.upload<Result>(`/api/import/products/mapped?commit=${commit}`, file, { mapping: JSON.stringify(m) })); }
    catch (e) { setErr(errorText(t, e)); } finally { setBusy(false); }
  };
  const used = new Set(Object.values(mapping).filter(Boolean));
  const missingRequired = heads?.fields.filter(f => f.required && !used.has(f.key)).map(f => f.key) ?? [];
  const dupTargets = Object.values(mapping).filter(Boolean).filter((v, i, a) => a.indexOf(v) !== i);

  return (
    <div className="space-y-5">
      <Section title={t('fm.io.excelTitle')} actions={<>
        <button className="btn-secondary" onClick={() => api.download('/api/import/templates/products', 'market-ai-products-template.xlsx').catch(e => setErr(errorText(t, e)))}><Download className="h-4 w-4" />{t('fm.io.templateXlsx')}</button>
        <button className="btn-secondary" onClick={() => api.download('/api/import/templates/products?format=csv', 'market-ai-products-template.csv').catch(e => setErr(errorText(t, e)))}><Download className="h-4 w-4" />{t('fm.io.templateCsv')}</button>
      </>}>
        <FileDrop accept=".xlsx,.xls,.csv" file={file} onFile={pick} label={t('fm.io.drop')} hint={t('fm.io.dropHint')} />
        {busy && <Spinner />}
        {err && <div className="mt-3"><Alert>{err}</Alert></div>}
      </Section>

      {heads && (
        <Section title={t('fm.io.mapping', { n: heads.rows })}>
          <p className="mb-3 text-xs muted">{t('fm.io.mappingHelp')}</p>
          <div className="overflow-x-auto">
            <table className="table text-sm">
              <thead><tr><th>{t('fm.io.fileColumn')}</th><th>{t('fm.io.sample')}</th><th>{t('fm.io.target')}</th></tr></thead>
              <tbody>{heads.headers.map((h, i) => (
                <tr key={`${h}-${i}`}>
                  <td className="font-semibold">{h || <span className="muted">({t('fm.io.empty')})</span>}</td>
                  <td className="max-w-[260px] truncate text-xs muted">{heads.sample.slice(0, 3).map(r => String(r[i] ?? '')).filter(Boolean).join(' · ')}</td>
                  <td>
                    <select className={`input w-60 ${dupTargets.includes(mapping[h]) ? 'border-red-400' : ''}`} value={mapping[h] ?? ''} onChange={e => setMapping(m => ({ ...m, [h]: e.target.value }))} aria-label={h}>
                      <option value="">{t('fm.io.ignore')}</option>
                      {heads.fields.map(f => <option key={f.key} value={f.key}>{t(`fm.io.fields.${f.key}`, { defaultValue: f.key })}{f.required ? ' *' : ''}</option>)}
                    </select>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {missingRequired.length > 0 && <div className="mt-3"><Alert kind="warning">{t('fm.io.requiredMissing')}: {missingRequired.map(k => t(`fm.io.fields.${k}`, { defaultValue: k })).join(', ')}</Alert></div>}
          {dupTargets.length > 0 && <div className="mt-3"><Alert>{t('fm.io.duplicateTarget')}</Alert></div>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn-secondary" disabled={busy || dupTargets.length > 0} onClick={() => run(false)}><FileCheck2 className="h-4 w-4" />{t('io.preview')}</button>
            <button className="btn-primary" disabled={busy || !result || result.committed || result.validRows === 0 || dupTargets.length > 0} onClick={() => run(true)}><FileUp className="h-4 w-4" />{t('fm.io.importValid', { n: result?.validRows ?? 0 })}</button>
          </div>
          <p className="mt-2 text-xs muted">{t('fm.io.boycottNote')}</p>
        </Section>
      )}
      {result && <Section title={t('fm.io.validation')}><ResultTable result={result} /></Section>}
    </div>
  );
}

/** SQL import/export. Uploaded SQL is parsed (INSERT ... VALUES only, allow-listed tables) - never executed. */
function SqlCenter() {
  const { t } = useTranslation();
  const { can } = useAuth();
  return (
    <div className="space-y-5">
      <div className="card flex gap-3 border-leaf/30 bg-leaf/5 p-4 text-sm">
        <ShieldCheck className="h-5 w-5 shrink-0 text-leaf" />
        <div><div className="font-bold">{t('fm.io.sqlSafeTitle')}</div><div className="mt-0.5 text-xs leading-relaxed muted">{t('fm.io.sqlSafeText')}</div></div>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <SqlBox kind="products" icon={<FileCode2 className="h-5 w-5" />} />
        {can('categories.write') && <SqlBox kind="categories" icon={<FileCode2 className="h-5 w-5" />} />}
      </div>
      {can('database.import') || can('database.export') ? <FullDatabase /> : null}
    </div>
  );
}

function SqlBox({ kind, icon }: { kind: 'products' | 'categories'; icon: JSX.Element }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<Result | CatResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (commit: boolean) => {
    if (!file) return;
    setBusy(true); setErr(null);
    try { setRes(await api.upload<Result | CatResult>(`/api/sql/import/${kind}?commit=${commit}`, file)); } catch (e) { setErr(errorText(t, e)); } finally { setBusy(false); }
  };
  const isProducts = (r: Result | CatResult): r is Result => 'validRows' in r;
  const okToCommit = res && !res.committed && (isProducts(res) ? res.validRows > 0 : res.errors.length === 0 && res.totalRows > 0);
  return (
    <Section title={<span className="flex items-center gap-2">{icon}{t(`fm.io.sql.${kind}`)}</span>} actions={<>
      <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => api.download(`/api/sql/templates/${kind}`, `${kind}_template.sql`).catch(e => setErr(errorText(t, e)))}><Download className="h-4 w-4" />{t('fm.io.template')}</button>
      {can('export.data') && <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => api.download(`/api/sql/export/${kind}`, `market_ai_${kind}.sql`).catch(e => setErr(errorText(t, e)))}><Download className="h-4 w-4" />{t('fm.io.exportSql')}</button>}
    </>}>
      <FileDrop accept=".sql,text/plain" file={file} onFile={f => { setFile(f); setRes(null); }} label={t('fm.io.dropSql')} hint={`${kind}_template.sql`} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-secondary" disabled={!file || busy} onClick={() => run(false)}><FileCheck2 className="h-4 w-4" />{t('io.preview')}</button>
        <button className="btn-primary" disabled={!okToCommit || busy} onClick={() => run(true)}><FileUp className="h-4 w-4" />{t('io.commit')}</button>
      </div>
      {busy && <Spinner />}
      {err && <div className="mt-3"><Alert>{err}</Alert></div>}
      {res && <div className="mt-3">{isProducts(res) ? <ResultTable result={res} /> : (
        <div className="space-y-2">
          <Alert kind={res.committed ? 'success' : res.errors.length ? 'warning' : 'info'}>
            {res.committed ? t('io.done', { created: res.created, updated: res.updated }) : t('fm.io.catPreview', { total: res.totalRows, c: res.wouldCreate, u: res.wouldUpdate, e: res.errors.length })}
          </Alert>
          {res.errors.length > 0 && <ul className="max-h-48 overflow-auto text-xs text-red-700 dark:text-red-400">{res.errors.map((e, i) => <li key={i}>{t('io.row')} {e.row}: {t(`errors.${e.code}`, { defaultValue: e.message ?? e.code })}</li>)}</ul>}
        </div>
      )}</div>}
    </Section>
  );
}

function FullDatabase() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<FullResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const preview = async () => {
    if (!file) return;
    setBusy(true); setErr(null);
    try { setRes(await api.upload<FullResult>('/api/sql/import/full?commit=false', file)); } catch (e) { setErr(errorText(t, e)); } finally { setBusy(false); }
  };
  const commit = async () => {
    if (!file) return;
    setBusy(true); setErr(null); setConfirm(false);
    try { setRes(await api.upload<FullResult>('/api/sql/import/full?commit=true&confirmOverwrite=true', file)); } catch (e) { setErr(errorText(t, e)); } finally { setBusy(false); }
  };
  return (
    <Section title={<span className="flex items-center gap-2"><Database className="h-5 w-5" />{t('fm.io.fullTitle')}</span>} actions={<>
      <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => api.download('/api/sql/templates/full', 'full_database_template.sql').catch(e => setErr(errorText(t, e)))}><Download className="h-4 w-4" />{t('fm.io.template')}</button>
      {can('database.export') && <button className="btn-secondary" onClick={() => api.download('/api/sql/export/full', 'market_ai_full_database.sql').catch(e => setErr(errorText(t, e)))}><Download className="h-4 w-4" />{t('fm.io.exportFull')}</button>}
    </>}>
      <p className="mb-3 text-xs muted">{t('fm.io.fullHelp')}</p>
      {can('database.import') ? <>
        <FileDrop accept=".sql,text/plain" file={file} onFile={f => { setFile(f); setRes(null); }} label={t('fm.io.dropSql')} hint="full_database_template.sql" />
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-secondary" disabled={!file || busy} onClick={preview}><FileCheck2 className="h-4 w-4" />{t('io.preview')}</button>
          <button className="btn-danger" disabled={!file || busy || !res || res.committed} onClick={() => setConfirm(true)}><AlertTriangle className="h-4 w-4" />{t('fm.io.restore')}</button>
        </div>
      </> : <Alert kind="info">{t('fm.io.fullNoPermission')}</Alert>}
      {busy && <Spinner />}
      {err && <div className="mt-3"><Alert>{err}</Alert></div>}
      {res && (
        <div className="mt-3 space-y-2">
          <Alert kind={res.committed ? 'success' : 'info'}>{res.committed ? t('fm.io.fullDone') : t('fm.io.fullPreview', { n: res.existingProducts })}</Alert>
          <div className="flex flex-wrap gap-2">{Object.entries(res.tables).map(([k, v]) => <span key={k} className="chip">{k}: {num(Number(v))}</span>)}</div>
        </div>
      )}
      <Confirm open={confirm} title={t('fm.io.restore')} confirmLabel={t('fm.io.restoreConfirm')} onCancel={() => setConfirm(false)} onConfirm={commit}
        message={<div className="space-y-2"><Alert kind="warning">{t('fm.io.restoreWarning', { n: res?.existingProducts ?? 0 })}</Alert><p className="text-xs muted">{t('fm.io.restoreAtomic')}</p></div>} />
    </Section>
  );
}

/** Competitor prices, real sales history and context (weather / customers) - the earlier importers. */
function OtherImports() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-5 xl:grid-cols-3">
      {(['competitors', 'sales', 'context'] as const).map(k => <SimpleImport key={k} kind={k} title={t(`fm.io.other.${k}`)} />)}
    </div>
  );
}

function SimpleImport({ kind, title }: { kind: 'competitors' | 'sales' | 'context'; title: string }) {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const endpoint = kind === 'competitors' ? '/api/import/competitor-prices' : `/api/import/${kind}`;
  const run = async (commit: boolean) => {
    if (!file) return;
    setBusy(true); setErr(null);
    try { setRes(await api.upload<Result>(`${endpoint}?commit=${commit}`, file)); } catch (e) { setErr(errorText(t, e)); } finally { setBusy(false); }
  };
  const tpl = kind === 'competitors' ? ['xlsx', 'market-ai-competitor-prices-template.xlsx'] : ['csv', `market-ai-${kind}-template.csv`];
  return (
    <Section title={title} actions={<button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => api.download(`/api/import/templates/${kind}${tpl[0] === 'csv' ? '?format=csv' : ''}`, tpl[1]).catch(e => setErr(errorText(t, e)))}><Download className="h-4 w-4" />{t('fm.io.template')}</button>}>
      <FileDrop accept=".xlsx,.xls,.csv" file={file} onFile={f => { setFile(f); setRes(null); }} label={t('fm.io.drop')} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-secondary" disabled={!file || busy} onClick={() => run(false)}>{t('io.preview')}</button>
        <button className="btn-primary" disabled={!file || busy || !res || res.committed || res.validRows === 0} onClick={() => run(true)}>{t('io.commit')}</button>
      </div>
      {busy && <Spinner />}
      {err && <div className="mt-3"><Alert>{err}</Alert></div>}
      {res && <div className="mt-3"><Alert kind={res.committed ? 'success' : res.errorRows ? 'warning' : 'info'}>{t('io.summary', { total: res.totalRows, valid: res.validRows, errors: res.errorRows })}{res.committed && <> — {t('io.done', { created: res.created, updated: res.updated })}</>}</Alert></div>}
    </Section>
  );
}

function ExportCenter() {
  const { t, i18n } = useTranslation();
  const { can } = useAuth();
  const [err, setErr] = useState<string | null>(null);
  const lang = i18n.language === 'az' ? 'az' : 'en';
  const dl = (p: string, name: string) => api.download(p, name).catch(e => setErr(errorText(t, e)));
  if (!can('export.data')) return <Alert kind="info">{t('fm.io.noExport')}</Alert>;
  const items: { label: string; xlsx?: string; csv?: string; sql?: string; name: string }[] = [
    { label: t('fm.io.exp.products'), xlsx: `/api/products/export?format=xlsx&lang=${lang}`, csv: `/api/products/export?format=csv&lang=${lang}`, sql: '/api/sql/export/products', name: 'market-ai-products' },
    { label: t('fm.io.exp.categories'), sql: '/api/sql/export/categories', name: 'market-ai-categories' },
    { label: t('fm.io.exp.inventory'), xlsx: `/api/export/inventory?lang=${lang}`, name: 'market-ai-inventory' },
    { label: t('fm.io.exp.sales'), xlsx: `/api/export/sales?lang=${lang}`, name: 'market-ai-sales' },
    { label: t('fm.io.exp.boycott'), xlsx: `/api/export/boycott?lang=${lang}`, name: 'market-ai-boycott' },
    { label: t('fm.io.exp.predictions'), xlsx: `/api/export/predictions?lang=${lang}`, name: 'market-ai-predictions' },
  ];
  return (
    <div className="space-y-4">
      {err && <Alert onClose={() => setErr(null)}>{err}</Alert>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {items.map(i => (
          <div key={i.name} className="card flex items-center gap-3 p-4">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-matcha/25 text-forest dark:text-cream"><FileSpreadsheet className="h-5 w-5" /></div>
            <div className="min-w-0 flex-1 font-bold">{i.label}</div>
            <div className="flex gap-1">
              {i.xlsx && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => dl(i.xlsx!, `${i.name}.xlsx`)}>XLSX</button>}
              {i.csv && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => dl(i.csv!, `${i.name}.csv`)}>CSV</button>}
              {i.sql && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => dl(i.sql!, `${i.name}.sql`)}>SQL</button>}
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs muted">{t('fm.io.exportFilteredHint')}</p>
    </div>
  );
}

function HistoryView() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const jobs = useLoad(() => (can('import.data') ? api.get<Job[]>('/api/import/jobs') : Promise.resolve([] as Job[])), []);
  const exps = useLoad(() => (can('export.data') ? api.get<Exp[]>('/api/export/history') : Promise.resolve([] as Exp[])), []);
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Section title={<span className="flex items-center gap-2"><History className="h-4 w-4" />{t('fm.io.importHistory')}</span>}>
        {jobs.error ? <ErrorState error={jobs.error} /> : jobs.loading ? <Skeleton /> : !jobs.data?.length ? <Empty /> : (
          <table className="table text-sm"><thead><tr><th>{t('common.date')}</th><th>{t('fm.io.file')}</th><th>{t('fm.io.type')}</th><th>{t('fm.io.rows')}</th><th>{t('io.errors')}</th></tr></thead>
            <tbody>{jobs.data.map(j => <tr key={j.id}><td className="whitespace-nowrap text-xs muted">{dateTime(j.createdAt)}</td><td className="max-w-[200px] truncate">{j.fileName}</td><td className="text-xs">{j.importType}</td><td>{j.importedRows}/{j.totalRows}</td><td className="text-red-600">{j.errorRows || ''}</td></tr>)}</tbody></table>
        )}
      </Section>
      <Section title={<span className="flex items-center gap-2"><History className="h-4 w-4" />{t('fm.io.exportHistory')}</span>}>
        {exps.error ? <ErrorState error={exps.error} /> : exps.loading ? <Skeleton /> : !exps.data?.length ? <Empty /> : (
          <table className="table text-sm"><thead><tr><th>{t('common.date')}</th><th>{t('fm.io.type')}</th><th>{t('fm.io.format')}</th><th>{t('fm.io.rows')}</th><th>{t('fm.io.user')}</th></tr></thead>
            <tbody>{exps.data.map(e => <tr key={e.id}><td className="whitespace-nowrap text-xs muted">{dateTime(e.createdAt)}</td><td className="text-xs">{e.exportType}</td><td className="uppercase">{e.format}</td><td>{num(e.rowCount)}</td><td className="text-xs">{e.userName ?? '—'}</td></tr>)}</tbody></table>
        )}
      </Section>
    </div>
  );
}
