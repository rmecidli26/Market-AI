import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { BoycottBrand, BoycottCategory, BoycottSource, BoycottStatus, Verification } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Empty, Field, Modal, Section, Spinner, date, dateTime, errorText, pct, PageHeader } from '../components/ui';
import { ProductName } from '../components/badges';

const CATEGORIES: BoycottCategory[] = ['BDS_PRIORITY', 'BDS_ORGANIC', 'PRESSURE_TARGET', 'GRASSROOTS', 'COMMUNITY_REPORTED', 'UNVERIFIED'];
const VERIF: Verification[] = ['VERIFIED', 'PENDING_REVIEW', 'DISPUTED', 'REJECTED'];
const CAT_STYLE: Record<BoycottCategory, string> = {
  BDS_PRIORITY: 'bg-red-600 text-white', BDS_ORGANIC: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200',
  PRESSURE_TARGET: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200',
  GRASSROOTS: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  COMMUNITY_REPORTED: 'bg-slate-200 text-slate-800 dark:bg-navy-800 dark:text-slate-200', UNVERIFIED: 'bg-slate-100 text-slate-500 dark:bg-navy-900 dark:text-slate-400',
};

export function CategoryBadge({ c }: { c: BoycottCategory }) {
  const { t } = useTranslation();
  return <span className={`badge normal-case ${CAT_STYLE[c]}`}>{t(`boycott.category.${c}`)}</span>;
}

export default function BoycottPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const admin = can('boycott.manage');
  const [tab, setTab] = useState<'entries' | 'review' | 'sources' | 'policy'>('entries');
  const tabs = (['entries', 'review', 'sources', 'policy'] as const).filter(k => admin || k === 'entries' || k === 'sources');
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.boycott')} subtitle={t('fm.boy.subtitle')} crumbs={[{ label: 'Market AI', to: '/' }, { label: t('nav.boycott') }]} />
      <Alert kind="info">{t('boycott.disclaimer')}</Alert>
      <div className="flex gap-1 border-b border-slate-200 dark:border-navy-800" role="tablist">
        {tabs.map(k => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? 'border-navy-600 text-navy-900 dark:border-navy-300 dark:text-white' : 'border-transparent muted'}`}>
            {t(k === 'review' ? 'boycott.reviewQueue' : `boycott.${k}`)}
          </button>
        ))}
      </div>
      {tab === 'entries' && <Entries admin={admin} />}
      {tab === 'review' && <Reviews />}
      {tab === 'sources' && <Sources />}
      {tab === 'policy' && <Policy />}
    </div>
  );
}

function Entries({ admin }: { admin: boolean }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<BoycottBrand[] | null>(null);
  const [filter, setFilter] = useState('');
  const [cat, setCat] = useState('');
  const [edit, setEdit] = useState<BoycottBrand | 'new' | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const load = useCallback(() => api.get<BoycottBrand[]>('/api/boycott/brands').then(setRows).catch(e => setMsg({ kind: 'error', text: errorText(t, e) })), [t]);
  useEffect(() => { load(); }, [load]);
  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); setMsg({ kind: 'success', text: t('common.saved') }); load(); } catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); }
  };
  const visible = (rows ?? []).filter(b => (!cat || b.category === cat)
    && (!filter || [b.brandName, b.parentCompany, ...b.aliases, ...b.relationships.map(r => r.name)].some(x => x?.toLowerCase().includes(filter.toLowerCase()))));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input className="input pl-9" placeholder={t('common.search')} value={filter} onChange={e => setFilter(e.target.value)} />
        </div>
        <select className="input w-auto" value={cat} onChange={e => setCat(e.target.value)}>
          <option value="">{t('common.all')}</option>
          {CATEGORIES.map(c => <option key={c} value={c}>{t(`boycott.category.${c}`)}</option>)}
        </select>
        {admin && <button className="btn-primary" onClick={() => setEdit('new')}><Plus className="h-4 w-4" /> {t('boycott.newEntry')}</button>}
      </div>
      {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <div className="card overflow-x-auto">
        {!rows ? <Spinner /> : visible.length === 0 ? <Empty /> : (
          <table className="table">
            <thead><tr><th>{t('boycott.brandName')}</th><th>{t('product.category')}</th><th>{t('boycott.reason')}</th><th>{t('boycott.verificationStatus')}</th><th>{t('common.source')}</th><th>{t('boycott.lastUpdated')}</th>{admin && <th className="text-right">{t('common.actions')}</th>}</tr></thead>
            <tbody>{visible.map(b => (
              <tr key={b.id} className={b.active ? '' : 'opacity-60'}>
                <td>
                  <ProductName name={b.brandName} status={b.restrictsPricing ? 'RESTRICTED' : b.verificationStatus === 'PENDING_REVIEW' || b.verificationStatus === 'DISPUTED' ? 'UNDER_REVIEW' : 'CLEAR'} />
                  {b.parentCompany && <div className="text-xs muted">{t('boycott.parent')}: {b.parentCompany}</div>}
                  {(b.aliases.length > 0 || b.relationships.length > 0) && (
                    <div className="max-w-xs text-xs muted">{[...b.aliases, ...b.relationships.filter(r => r.type !== 'PARENT').map(r => r.name)].join(', ')}</div>
                  )}
                </td>
                <td><CategoryBadge c={b.category} /></td>
                <td className="max-w-md text-xs">{b.reason}{b.evidenceNote && <div className="mt-1 italic muted">{b.evidenceNote}</div>}</td>
                <td className="text-xs">{t(`boycott.verification.${b.verificationStatus}`)}{b.dateVerified && <div className="muted">{date(b.dateVerified)}</div>}{!b.active && <div className="muted">inactive</div>}</td>
                <td className="text-xs">{b.primarySource && (
                  <a className="inline-flex items-center gap-1 text-navy-600 underline dark:text-navy-300" href={b.primarySource.url} target="_blank" rel="noopener noreferrer">
                    {b.primarySource.publisher} <ExternalLink className="h-3 w-3" /></a>)}
                </td>
                <td className="text-xs muted">{dateTime(b.lastUpdated)}</td>
                {admin && (
                  <td className="whitespace-nowrap text-right">
                    <select className="input inline-block w-auto py-1 text-xs" value={b.verificationStatus} aria-label={t('boycott.verificationStatus')}
                      onChange={e => act(() => api.patch(`/api/boycott/brands/${b.id}/status`, { status: e.target.value }))}>
                      {VERIF.map(v => <option key={v} value={v}>{t(`boycott.verification.${v}`)}</option>)}
                    </select>
                    <button className="btn-ghost p-1.5" onClick={() => setEdit(b)} aria-label={t('common.edit')}><Pencil className="h-4 w-4" /></button>
                    <button className="btn-ghost p-1.5 text-red-600" aria-label={t('common.delete')} onClick={() => window.confirm(t('common.confirmDelete')) && act(() => api.del(`/api/boycott/brands/${b.id}`))}><Trash2 className="h-4 w-4" /></button>
                  </td>
                )}
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {edit && <EntryForm entry={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function EntryForm({ entry, onClose, onSaved }: { entry: BoycottBrand | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [f, setF] = useState({
    brandName: entry?.brandName ?? '', parentCompany: entry?.parentCompany ?? '', category: entry?.category ?? 'BDS_PRIORITY',
    reason: entry?.reason ?? '', evidenceNote: entry?.evidenceNote ?? '', verificationStatus: entry?.verificationStatus ?? 'PENDING_REVIEW',
    active: entry?.active ?? true, aliases: entry?.aliases.join(', ') ?? '',
    relationships: entry?.relationships.map(r => `${r.name} | ${r.type}`).join('\n') ?? '',
    sourceTitle: '', sourceUrl: '', publisher: '', sourceType: 'OFFICIAL_BDS',
  });
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const rels = f.relationships.split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0])
      .map(([name, type]) => ({ name, type: (type || 'OWNED_BRAND').toUpperCase() }));
    const body = {
      brandName: f.brandName, parentCompany: f.parentCompany || null, category: f.category, reason: f.reason,
      evidenceNote: f.evidenceNote || null, verificationStatus: f.verificationStatus, active: f.active,
      primarySourceId: f.sourceUrl ? null : entry?.primarySource?.id ?? null,
      newSource: f.sourceUrl ? { title: f.sourceTitle || f.sourceUrl, url: f.sourceUrl, publisher: f.publisher || 'Unknown', sourceType: f.sourceType } : null,
      aliases: f.aliases.split(',').map(a => a.trim()).filter(Boolean), relationships: rels,
    };
    try {
      if (entry) await api.put(`/api/boycott/brands/${entry.id}`, body);
      else await api.post('/api/boycott/brands', body);
      onSaved();
    } catch (ex) {
      setErr(errorText(t, ex));
    }
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open wide title={entry ? `${t('common.edit')}: ${entry.brandName}` : t('boycott.newEntry')} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label={t('boycott.brandName')}><input className="input" required value={f.brandName} onChange={set('brandName')} /></Field>
        <Field label={t('boycott.parent')}><input className="input" value={f.parentCompany} onChange={set('parentCompany')} /></Field>
        <Field label={t('product.category')}>
          <select className="input" value={f.category} onChange={set('category')}>{CATEGORIES.map(c => <option key={c} value={c}>{t(`boycott.category.${c}`)}</option>)}</select>
        </Field>
        <Field label={t('boycott.verificationStatus')}>
          <select className="input" value={f.verificationStatus} onChange={set('verificationStatus')}>{VERIF.map(v => <option key={v} value={v}>{t(`boycott.verification.${v}`)}</option>)}</select>
        </Field>
        <div className="sm:col-span-2"><Field label={t('boycott.reason')}><textarea className="input" rows={2} required value={f.reason} onChange={set('reason')} /></Field></div>
        <div className="sm:col-span-2"><Field label={t('boycott.evidence')}><textarea className="input" rows={2} value={f.evidenceNote} onChange={set('evidenceNote')} /></Field></div>
        <Field label={t('boycott.aliases')} hint={t('boycott.addAlias')}><input className="input" value={f.aliases} onChange={set('aliases')} /></Field>
        <Field label={t('boycott.relationships')} hint={t('boycott.relHelp')}><textarea className="input font-mono text-xs" rows={3} value={f.relationships} onChange={set('relationships')} /></Field>
        <div className="sm:col-span-2 rounded-lg border border-slate-200 p-3 dark:border-navy-800">
          <div className="mb-2 text-xs font-semibold uppercase muted">{t('common.source')} {entry?.primarySource && <>— {entry.primarySource.title}</>}</div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label={t('boycott.sourceUrl')}><input className="input" type="url" pattern="https?://.+" value={f.sourceUrl} onChange={set('sourceUrl')} /></Field>
            <Field label={t('boycott.sourceTitle')}><input className="input" value={f.sourceTitle} onChange={set('sourceTitle')} /></Field>
            <Field label={t('boycott.publisher')}><input className="input" value={f.publisher} onChange={set('publisher')} /></Field>
            <Field label={t('boycott.sourceType')}>
              <select className="input" value={f.sourceType} onChange={set('sourceType')}>
                {['OFFICIAL_BDS', 'CAMPAIGN_PUBLICATION', 'INDEPENDENT_DATABASE', 'NEWS_REPORT', 'COMPANY_STATEMENT', 'CORPORATE_RECORD', 'COMMUNITY', 'OTHER'].map(s => <option key={s}>{s}</option>)}
              </select>
            </Field>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} /> {t('boycott.active')}</label>
        {err && <div className="sm:col-span-2"><Alert>{err}</Alert></div>}
        <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button><button className="btn-primary">{t('common.save')}</button></div>
      </form>
    </Modal>
  );
}

interface Review { id: number; productId: number; productName: string; productBrand?: string; boycottBrandName: string; category: BoycottCategory; matchType: string; confidence: number; matchedText?: string; createdAt: string }

function Reviews() {
  const { t } = useTranslation();
  const [rows, setRows] = useState<Review[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api.get<Review[]>('/api/boycott/reviews').then(setRows).catch(e => setErr(errorText(t, e))), [t]);
  useEffect(() => { load(); }, [load]);
  const decide = (id: number, confirm: boolean) => api.post(`/api/boycott/reviews/${id}/decision`, { confirm }).then(load).catch(e => setErr(errorText(t, e)));
  return (
    <div className="card overflow-x-auto">
      {err && <div className="p-3"><Alert>{err}</Alert></div>}
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty>{t('boycott.noReviews')}</Empty> : (
        <table className="table">
          <thead><tr><th>{t('rec.product')}</th><th>{t('boycott.brandName')}</th><th>{t('boycott.matchType')}</th><th>{t('boycott.confidence')}</th><th>{t('common.date')}</th><th className="text-right">{t('common.actions')}</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.id}>
              <td><ProductName name={r.productName} status={'UNDER_REVIEW' as BoycottStatus} />{r.productBrand && <div className="text-xs muted">{r.productBrand}</div>}</td>
              <td>{r.boycottBrandName}<div><CategoryBadge c={r.category} /></div></td>
              <td className="text-xs">{r.matchType}{r.matchedText && <div className="muted">“{r.matchedText}”</div>}</td>
              <td>{pct(r.confidence * 100)}</td>
              <td className="text-xs muted">{dateTime(r.createdAt)}</td>
              <td className="whitespace-nowrap text-right">
                <button className="btn-danger px-2 py-1 text-xs" onClick={() => decide(r.id, true)}>{t('boycott.confirmMatch')}</button>{' '}
                <button className="btn-secondary px-2 py-1 text-xs" onClick={() => decide(r.id, false)}>{t('boycott.dismissMatch')}</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

function Sources() {
  const { t } = useTranslation();
  const [rows, setRows] = useState<BoycottSource[] | null>(null);
  useEffect(() => { api.get<BoycottSource[]>('/api/boycott/sources').then(setRows).catch(() => setRows([])); }, []);
  return (
    <div className="card overflow-x-auto">
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty /> : (
        <table className="table">
          <thead><tr><th>{t('boycott.sourceTitle')}</th><th>{t('boycott.publisher')}</th><th>{t('boycott.sourceType')}</th><th>{t('common.date')}</th><th>{t('common.note')}</th></tr></thead>
          <tbody>{rows.map(s => (
            <tr key={s.id}>
              <td><a className="inline-flex items-center gap-1 text-navy-600 underline dark:text-navy-300" href={s.url} target="_blank" rel="noopener noreferrer">{s.title} <ExternalLink className="h-3 w-3" /></a></td>
              <td>{s.publisher}</td><td className="text-xs">{s.sourceType}</td>
              <td className="text-xs">{s.publishedDate ? date(s.publishedDate) : '—'}<div className="muted">accessed {date(s.accessedDate)}</div></td>
              <td className="max-w-md text-xs muted">{s.notes}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

function Policy() {
  const { t } = useTranslation();
  const [policy, setPolicy] = useState<{ restrictedCategories: string[]; blockUnderReview: boolean } | null>(null);
  const [feeds, setFeeds] = useState<{ id: string; configured: boolean }[]>([]);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [check, setCheck] = useState({ brand: '', productName: '' });
  const [checkResult, setCheckResult] = useState<{ status: BoycottStatus; reason?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.get<typeof policy>('/api/boycott/policy').then(setPolicy).catch(() => {});
    api.get<typeof feeds>('/api/boycott/feeds').then(setFeeds).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!policy) return <Spinner />;
  const toggle = async (c: string) => {
    const next = policy.restrictedCategories.includes(c) ? policy.restrictedCategories.filter(x => x !== c) : [...policy.restrictedCategories, c];
    try {
      await api.put('/api/settings/boycott.restricted_categories', { value: next.join(',') });
      setMsg({ kind: 'success', text: t('common.saved') });
      load();
    } catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); }
  };
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try { setMsg({ kind: 'info', text: await fn() }); } catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {msg && <div className="lg:col-span-2"><Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert></div>}
      <Section title={t('boycott.restrictedCategories')}>
        <div className="space-y-2">
          {CATEGORIES.map(c => (
            <label key={c} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={policy.restrictedCategories.includes(c)} onChange={() => toggle(c)} /> <CategoryBadge c={c} />
            </label>
          ))}
          <label className="mt-3 flex items-center gap-2 border-t border-slate-200 pt-3 text-sm dark:border-navy-800">
            <input type="checkbox" checked={policy.blockUnderReview}
              onChange={e => api.put('/api/settings/boycott.block_under_review', { value: String(e.target.checked) }).then(load).catch(er => setMsg({ kind: 'error', text: errorText(t, er) }))} />
            {t('boycott.blockUnderReview')}
          </label>
        </div>
      </Section>
      <Section title={t('boycott.feeds')}>
        <ul className="mb-3 space-y-1 text-sm">{feeds.map(f => <li key={f.id}>{f.id}: {f.configured ? '✓' : t('boycott.notConfigured')}</li>)}</ul>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" disabled={busy} onClick={() => run(async () => {
            const r = await api.post<{ provider: string; added: number; unchanged: number; changed: string[] }[]>('/api/boycott/feeds/refresh');
            return r.map(x => t('boycott.feedResult', { provider: x.provider, added: x.added, unchanged: x.unchanged, changed: x.changed.length })).join(' · ');
          })}><RefreshCw className="h-4 w-4" /> {t('boycott.refreshFeeds')}</button>
          <button className="btn-secondary" disabled={busy} onClick={() => run(async () => {
            const r = await api.post<Record<string, number>>('/api/boycott/reevaluate');
            return Object.entries(r).map(([k, v]) => `${t(`boycott.status.${k}`)}: ${v}`).join(' · ');
          })}>{t('boycott.reevaluate')}</button>
        </div>
      </Section>
      <Section title={t('boycott.checkBrand')} className="lg:col-span-2">
        <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); api.post<{ status: BoycottStatus; reason?: string }>('/api/boycott/check', check).then(setCheckResult).catch(er => setMsg({ kind: 'error', text: errorText(t, er) })); }}>
          <div className="min-w-[180px] flex-1"><Field label={t('product.brand')}><input className="input" value={check.brand} onChange={e => setCheck({ ...check, brand: e.target.value })} /></Field></div>
          <div className="min-w-[180px] flex-1"><Field label={t('product.name')}><input className="input" value={check.productName} onChange={e => setCheck({ ...check, productName: e.target.value })} /></Field></div>
          <button className="btn-primary">{t('boycott.checkBrand')}</button>
        </form>
        {checkResult && (
          <div className="mt-3 text-sm">
            <ProductName name={check.productName || check.brand} status={checkResult.status} /> — {t(`boycott.status.${checkResult.status}`)}
            {checkResult.reason && <div className="muted">{checkResult.reason}</div>}
          </div>
        )}
      </Section>
    </div>
  );
}
