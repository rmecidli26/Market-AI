import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, CalendarClock, CheckCircle2, Layers, PackageX, Pencil, Play, Plus, Scale, ShieldBan, Trash2, TrendingDown } from 'lucide-react';
import { api } from '../api/client';
import type { BoycottStatus } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { ProductName } from '../components/badges';
import { Alert, Confirm, Empty, ErrorState, Field, Modal, PageHeader, Section, Skeleton, Tabs, date, dateTime, errorText, money, num, pct, useLoad } from '../components/ui';
import type { Cat } from './CategoriesPage';

type Step =
  | { step: 'members'; eligible: number; excluded: number; excludedBy: Record<string, number> }
  | { step: 'nearest'; date: string | null; daysLeft?: number; product?: string; reason?: string }
  | { step: 'tier'; pct: number }
  | { step: 'stock'; groupStock: number; expectedSales: number; ratio: number; overstocked: boolean; addedPct: number }
  | { step: 'cap'; maxPct: number }
  | { step: 'floor'; pct: number; product: string; cost: number };
interface Member { id: number; name: string; boycottStatus: BoycottStatus; stock: number; sellable: number; nearest?: string; originalPrice: number; currentPrice: number; floorPrice: number; excludedBy?: string | null }
interface Group {
  id: number; name: string; nameAz: string; categoryId?: number; categoryName?: string; categoryNameAz?: string; active: boolean; stockAdjustment: boolean;
  description?: string; appliedPct: number; calculatedPct: number; nearestExpiration?: string; daysLeft?: number; decidedAt?: string; steps: Step[];
  products: Member[]; eligibleCount: number; boycottExcluded: number; expiredExcluded: number; originalValue: number; discountedValue: number;
}
interface Rule { id?: number; minDays: number; maxDays: number | null; discountPct: number }
interface Overview { groups: Group[]; rules: Rule[]; settings: Record<string, string>; lastRun?: { id: number; startedAt: string; trigger: string; groups: number; changed: number } }
interface Hist { id: number; groupName?: string; groupNameAz?: string; productName: string; boycottStatus: BoycottStatus; oldPct: number; newPct: number; oldPrice: number; newPrice: number; reason: string; createdAt: string }

export default function DiscountsPage() {
  const { t, i18n } = useTranslation();
  const az = i18n.language === 'az';
  const { can } = useAuth();
  const manage = can('discounts.manage');
  const [tab, setTab] = useState<'groups' | 'rules' | 'history'>('groups');
  const { data, error, loading, reload } = useLoad(() => api.get<Overview>('/api/discounts'), []);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Group | 'new' | null>(null);
  const [del, setDel] = useState<Group | null>(null);

  const runNow = async () => {
    setBusy(true);
    try { const r = await api.post<{ changed: number }>('/api/discounts/run'); setMsg({ kind: 'success', text: t('fm.disc.ran', { n: r.changed ?? 0 }) }); void reload(); }
    catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!del) return;
    try { await api.del(`/api/discounts/groups/${del.id}`); setDel(null); void reload(); } catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); setDel(null); }
  };
  const engineOn = data?.settings['discount.engine_enabled'] !== 'false';

  return (
    <div className="space-y-5">
      <PageHeader title={t('nav.discounts')} subtitle={t('fm.disc.subtitle')} crumbs={[{ label: 'Market AI', to: '/' }, { label: t('nav.discounts') }]}
        actions={manage && <>
          <button className="btn-secondary" onClick={() => setEdit('new')}><Plus className="h-4 w-4" />{t('fm.disc.newGroup')}</button>
          <button className="btn-primary" disabled={busy} onClick={runNow}><Play className="h-4 w-4" />{t('fm.disc.runNow')}</button>
        </>} />
      {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}

      <div className="grid gap-3 md:grid-cols-3">
        <Rule icon={<Layers className="h-5 w-5" />} title={t('fm.disc.rule1Title')} text={t('fm.disc.rule1')} />
        <Rule icon={<ShieldBan className="h-5 w-5" />} title={t('fm.disc.rule2Title')} text={t('fm.disc.rule2')} tone="red" />
        <Rule icon={<Scale className="h-5 w-5" />} title={t('fm.disc.rule3Title')} text={t('fm.disc.rule3')} />
      </div>
      {data && !engineOn && <Alert kind="warning">{t('fm.disc.engineOff')}</Alert>}
      {data?.lastRun && <div className="text-xs muted">{t('fm.disc.lastRun', { at: dateTime(data.lastRun.startedAt), n: data.lastRun.changed, trigger: t(`fm.disc.trigger.${data.lastRun.trigger}`, { defaultValue: data.lastRun.trigger }) })}</div>}

      <Tabs value={tab} onChange={setTab} items={[{ id: 'groups', label: t('fm.disc.tabGroups') }, { id: 'rules', label: t('fm.disc.tabRules') }, { id: 'history', label: t('fm.disc.tabHistory') }]} />

      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Skeleton rows={6} /> : data && tab === 'groups' && (
        data.groups.length === 0 ? <div className="card"><Empty>{t('fm.disc.noGroups')}</Empty></div> : (
          <div className="grid gap-4 xl:grid-cols-2">
            {data.groups.map(g => <GroupCard key={g.id} g={g} az={az} manage={manage} onEdit={() => setEdit(g)} onDelete={() => setDel(g)} />)}
          </div>
        )
      )}
      {data && tab === 'rules' && <RulesEditor rules={data.rules} settings={data.settings} manage={manage} onSaved={() => { setMsg({ kind: 'success', text: t('common.saved') }); void reload(); }} />}
      {tab === 'history' && <History groups={data?.groups ?? []} az={az} />}

      {edit && <GroupForm group={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
      <Confirm open={!!del} title={t('fm.disc.deleteGroup')} message={t('fm.disc.deleteGroupText')} onCancel={() => setDel(null)} onConfirm={remove} />
    </div>
  );
}

function Rule({ icon, title, text, tone }: { icon: JSX.Element; title: string; text: string; tone?: 'red' }) {
  return (
    <div className="card flex gap-3 p-4">
      <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tone === 'red' ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' : 'bg-matcha/25 text-forest dark:text-cream'}`}>{icon}</div>
      <div><div className="text-sm font-bold">{title}</div><div className="mt-0.5 text-xs leading-relaxed muted">{text}</div></div>
    </div>
  );
}

function StepLine({ s }: { s: Step }) {
  const { t } = useTranslation();
  const wrap = (icon: JSX.Element, text: string, tone = '') => <li className={`flex gap-2.5 text-sm ${tone}`}><span className="mt-0.5 shrink-0">{icon}</span><span>{text}</span></li>;
  switch (s.step) {
    case 'members': return wrap(<CheckCircle2 className="h-4 w-4 text-leaf" />, t('fm.disc.step.members', { e: s.eligible, x: s.excluded }));
    case 'nearest': return s.date
      ? wrap(<CalendarClock className="h-4 w-4 text-orange-600" />, t('fm.disc.step.nearest', { date: date(s.date), count: s.daysLeft ?? 0, product: s.product }))
      : wrap(<CalendarClock className="h-4 w-4 muted" />, t(`fm.disc.step.${s.reason === 'GROUP_INACTIVE' ? 'inactive' : 'nothingInWindow'}`));
    case 'tier': return wrap(<TrendingDown className="h-4 w-4 text-leaf" />, t('fm.disc.step.tier', { pct: pct(s.pct) }));
    case 'stock': return wrap(<Layers className="h-4 w-4 text-leaf" />, s.overstocked ? t('fm.disc.step.stockOver', { stock: num(s.groupStock), exp: num(s.expectedSales, 1), add: pct(s.addedPct) }) : t('fm.disc.step.stockOk', { stock: num(s.groupStock), exp: num(s.expectedSales, 1) }));
    case 'cap': return wrap(<Scale className="h-4 w-4 text-orange-600" />, t('fm.disc.step.cap', { pct: pct(s.maxPct) }));
    case 'floor': return wrap(<Scale className="h-4 w-4 text-orange-600" />, t('fm.disc.step.floor', { pct: pct(s.pct), product: s.product, cost: money(s.cost) }));
  }
}

function GroupCard({ g, az, manage, onEdit, onDelete }: { g: Group; az: boolean; manage: boolean; onEdit: () => void; onDelete: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const why = (m: Member) => m.excludedBy === 'BOYCOTT' ? t('fm.disc.why.BOYCOTT') : m.excludedBy === 'BOYCOTT_UNDER_REVIEW' ? t('fm.disc.why.BOYCOTT_UNDER_REVIEW') : m.excludedBy === 'EXPIRED' ? t('fm.disc.why.EXPIRED') : m.excludedBy === 'NO_STOCK' ? t('fm.disc.why.NO_STOCK') : null;
  return (
    <section className={`card overflow-hidden p-0 ${g.active ? '' : 'opacity-70'}`}>
      <div className="flex items-start gap-4 p-5">
        <div className={`grid h-16 w-16 shrink-0 place-items-center rounded-2xl font-display text-xl font-extrabold ${g.appliedPct > 0 ? 'bg-forest text-cream' : 'bg-sand/60 text-forest/60 dark:bg-forest-700 dark:text-cream/60'}`}>{g.appliedPct > 0 ? `−${num(g.appliedPct)}%` : '0%'}</div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold">{az ? g.nameAz : g.name}</h3>
            {!g.active && <span className="badge bg-sand text-forest">{t('fm.disc.inactive')}</span>}
          </div>
          <div className="text-xs muted">{(az ? g.categoryNameAz : g.categoryName) ?? t('fm.disc.manualMembers')} · {t('fm.disc.eligible', { n: g.eligibleCount })}</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {g.nearestExpiration && <span className="badge bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200"><CalendarClock className="h-3 w-3" />{date(g.nearestExpiration)}</span>}
            {g.boycottExcluded > 0 && <span className="badge bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"><Ban className="h-3 w-3" />{t('fm.disc.boycottExcluded', { n: g.boycottExcluded })}</span>}
            {g.expiredExcluded > 0 && <span className="badge bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"><PackageX className="h-3 w-3" />{t('fm.disc.expiredExcluded', { n: g.expiredExcluded })}</span>}
          </div>
        </div>
        {manage && <div className="flex gap-1"><button className="btn-ghost p-2" aria-label={t('common.edit')} onClick={onEdit}><Pencil className="h-4 w-4" /></button><button className="btn-ghost p-2 text-red-600" aria-label={t('common.delete')} onClick={onDelete}><Trash2 className="h-4 w-4" /></button></div>}
      </div>
      <div className="border-t border-sand/60 bg-cream/50 px-5 py-4 dark:border-forest-700 dark:bg-forest-900/30">
        <div className="mb-2 text-xs font-bold uppercase tracking-wider muted">{t('fm.disc.whyTitle')}</div>
        <ol className="space-y-1.5">{g.steps.map((s, i) => <StepLine key={i} s={s} />)}</ol>
        {g.appliedPct !== g.calculatedPct && <div className="mt-2 text-xs text-orange-700 dark:text-orange-300">{t('fm.disc.pendingRun', { pct: pct(g.calculatedPct) })}</div>}
      </div>
      <div className="px-5 py-3">
        <button className="text-sm font-semibold text-leaf hover:underline" onClick={() => setOpen(o => !o)} aria-expanded={open}>{open ? t('fm.disc.hideProducts') : t('fm.disc.showProducts', { n: g.products.length })}</button>
        {open && (
          <div className="mt-2 overflow-x-auto">
            <table className="table text-xs">
              <thead><tr><th>{t('product.name')}</th><th>{t('fm.disc.sellable')}</th><th>{t('fm.disc.nearest')}</th><th>{t('product.originalPrice')}</th><th>{t('fm.disc.price')}</th><th>{t('fm.disc.floor')}</th></tr></thead>
              <tbody>{g.products.map(m => (
                <tr key={m.id}>
                  <td><ProductName name={m.name} status={m.boycottStatus} showLabel={false} />{why(m) && <div className="text-[11px] font-semibold text-red-600">{why(m)}</div>}</td>
                  <td>{num(m.sellable)}</td><td>{date(m.nearest)}</td><td>{money(m.originalPrice)}</td>
                  <td className={m.currentPrice < m.originalPrice ? 'font-bold text-leaf dark:text-matcha' : ''}>{money(m.currentPrice)}</td><td className="muted">{money(m.floorPrice)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function RulesEditor({ rules, settings, manage, onSaved }: { rules: Rule[]; settings: Record<string, string>; manage: boolean; onSaved: () => void }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<Rule[]>(rules.map(r => ({ ...r })));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (i: number, k: keyof Rule, v: string) => setRows(r => r.map((x, j) => (j === i ? { ...x, [k]: k === 'maxDays' && v === '' ? null : Number(v) } : x)));
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api.put('/api/discounts/rules', rows); onSaved(); } catch (e) { setErr(errorText(t, e)); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      <Section title={t('fm.disc.tiersTitle')} actions={manage && <button className="btn-secondary" onClick={() => setRows(r => [...r, { minDays: (r.at(-1)?.maxDays ?? r.at(-1)?.minDays ?? 0) + 1, maxDays: null, discountPct: 0 }])}><Plus className="h-4 w-4" />{t('fm.disc.addTier')}</button>}>
        <p className="mb-3 text-xs muted">{t('fm.disc.tiersHelp')}</p>
        <table className="table">
          <thead><tr><th>{t('fm.disc.fromDays')}</th><th>{t('fm.disc.toDays')}</th><th>{t('fm.disc.pctCol')}</th><th /></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={i}>
              <td><input className="input w-24" type="number" min={0} disabled={!manage} value={r.minDays} onChange={e => set(i, 'minDays', e.target.value)} aria-label={t('fm.disc.fromDays')} /></td>
              <td><input className="input w-24" type="number" min={0} disabled={!manage} placeholder="∞" value={r.maxDays ?? ''} onChange={e => set(i, 'maxDays', e.target.value)} aria-label={t('fm.disc.toDays')} /></td>
              <td><input className="input w-24" type="number" min={0} max={99} step="0.5" disabled={!manage} value={r.discountPct} onChange={e => set(i, 'discountPct', e.target.value)} aria-label={t('fm.disc.pctCol')} /></td>
              <td>{manage && rows.length > 1 && <button className="btn-ghost p-2 text-red-600" aria-label={t('common.delete')} onClick={() => setRows(x => x.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>}</td>
            </tr>
          ))}</tbody>
        </table>
        {err && <div className="mt-3"><Alert>{err}</Alert></div>}
        {manage && <div className="mt-4 flex justify-end"><button className="btn-primary" disabled={busy} onClick={save}>{t('common.save')}</button></div>}
      </Section>
      <Section title={t('fm.disc.engineSettings')}>
        <dl className="space-y-3 text-sm">
          {['discount.engine_enabled', 'discount.window_days', 'discount.stock_adjust_pct', 'discount.overstock_ratio', 'discount.max_pct', 'pricing.floor_step'].map(k => (
            <div key={k} className="flex items-start justify-between gap-3"><dt className="muted">{t(`fm.set.keys.${k}`)}</dt><dd className="font-bold">{settings[k] ?? '—'}</dd></div>
          ))}
        </dl>
        <p className="mt-4 text-xs muted">{t('fm.disc.engineSettingsHint')}</p>
      </Section>
    </div>
  );
}

/** Engine reasons are stored as codes ("GROUP 20% (nearest 2026-12-01)", "BOYCOTT", ...) and translated here. */
function reasonText(t: (k: string, o?: Record<string, unknown>) => string, r: string) {
  const m = /^GROUP (\d+)% \(nearest ([\d-]+)\)$/.exec(r);
  if (m) return t('fm.disc.reason.GROUP', { pct: `${m[1]}%`, date: date(m[2]) });
  return t(`fm.disc.reason.${r}`, { defaultValue: r });
}

function History({ groups, az }: { groups: Group[]; az: boolean }) {
  const { t } = useTranslation();
  const [gid, setGid] = useState('');
  const { data, error, loading, reload } = useLoad(() => api.get<Hist[]>(`/api/discounts/history?limit=300${gid ? `&groupId=${gid}` : ''}`), [gid]);
  return (
    <Section title={t('fm.disc.tabHistory')} actions={<select className="input w-56" value={gid} onChange={e => setGid(e.target.value)} aria-label={t('fm.disc.group')}><option value="">{t('common.all')}</option>{groups.map(g => <option key={g.id} value={g.id}>{az ? g.nameAz : g.name}</option>)}</select>}>
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Skeleton /> : !data?.length ? <Empty /> : (
        <div className="max-h-[560px] overflow-auto">
          <table className="table text-sm">
            <thead><tr><th>{t('common.date')}</th><th>{t('fm.disc.group')}</th><th>{t('product.name')}</th><th>%</th><th>{t('fm.disc.price')}</th><th>{t('common.reason')}</th></tr></thead>
            <tbody>{data.map(h => (
              <tr key={h.id}>
                <td className="whitespace-nowrap text-xs muted">{dateTime(h.createdAt)}</td>
                <td className="text-xs">{az ? h.groupNameAz : h.groupName}</td>
                <td><ProductName name={h.productName} status={h.boycottStatus} showLabel={false} /></td>
                <td className="whitespace-nowrap">{pct(h.oldPct)} → <b>{pct(h.newPct)}</b></td>
                <td className="whitespace-nowrap">{money(h.oldPrice)} → <b>{money(h.newPrice)}</b></td>
                <td className="text-xs">{reasonText(t, h.reason)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function GroupForm({ group, onClose, onSaved }: { group: Group | null; onClose: () => void; onSaved: () => void }) {
  const { t, i18n } = useTranslation();
  const cats = useLoad(() => api.get<Cat[]>('/api/categories?topOnly=true'), []);
  const [f, setF] = useState({ name: group?.name ?? '', nameAz: group?.nameAz ?? '', categoryId: String(group?.categoryId ?? ''), active: group?.active ?? true, stockAdjustment: group?.stockAdjustment ?? true, description: group?.description ?? '' });
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { ...f, categoryId: f.categoryId ? Number(f.categoryId) : null };
    try { group ? await api.put(`/api/discounts/groups/${group.id}`, body) : await api.post('/api/discounts/groups', body); onSaved(); } catch (ex) { setErr(errorText(t, ex)); }
  };
  return (
    <Modal open title={group ? t('fm.disc.editGroup') : t('fm.disc.newGroup')} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label={`${t('fm.cat.name')} (AZ)`}><input className="input" required value={f.nameAz} onChange={e => setF({ ...f, nameAz: e.target.value })} /></Field>
        <Field label={`${t('fm.cat.name')} (EN)`}><input className="input" required value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
        <div className="sm:col-span-2">
          <Field label={t('product.category')} hint={t('fm.disc.categoryHint')}>
            <select className="input" value={f.categoryId} onChange={e => setF({ ...f, categoryId: e.target.value })}>
              <option value="">{t('fm.disc.manualMembers')}</option>
              {(cats.data ?? []).map(c => <option key={c.id} value={c.id}>{i18n.language === 'az' ? c.nameAz : c.name}</option>)}
            </select>
          </Field>
        </div>
        <div className="sm:col-span-2"><Field label={t('fm.cat.description')}><textarea className="input" value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></Field></div>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-4 w-4 accent-leaf" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} />{t('fm.disc.activeLabel')}</label>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-4 w-4 accent-leaf" checked={f.stockAdjustment} onChange={e => setF({ ...f, stockAdjustment: e.target.checked })} />{t('fm.disc.stockAdjLabel')}</label>
        {err && <div className="sm:col-span-2"><Alert>{err}</Alert></div>}
        <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button><button className="btn-primary">{t('common.save')}</button></div>
      </form>
    </Modal>
  );
}
