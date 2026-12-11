import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { AlarmClock, BarChart3, Boxes, Brain, CloudSun, Languages, Lock, Palette, Scale, ShieldBan, Store, Tags } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { Preferences } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { getCurrency, setCurrency, setLanguage } from '../i18n';
import { PALETTES, useTheme } from '../theme/ThemeContext';
import { Alert, Empty, ErrorState, Field, PageHeader, Section, Skeleton, dateTime, errorText, money, useLoad } from '../components/ui';

interface Setting { key: string; value: string; description?: string; updatedAt: string }

type SectionId = 'general' | 'appearance' | 'language' | 'inventory' | 'expiration' | 'discounts' | 'pricing' | 'boycott' | 'competitors' | 'weather' | 'powerbi' | 'security';
const SECTIONS: { id: SectionId; icon: typeof Store; prefixes?: string[] }[] = [
  { id: 'general', icon: Store, prefixes: ['general.store_name'] },
  { id: 'appearance', icon: Palette },
  { id: 'language', icon: Languages, prefixes: ['general.currency'] },
  { id: 'inventory', icon: Boxes, prefixes: ['inventory.'] },
  { id: 'expiration', icon: AlarmClock, prefixes: ['expiry.'] },
  { id: 'discounts', icon: Tags, prefixes: ['discount.', 'pricing.floor_step', 'pricing.cost_floor_margin_pct'] },
  { id: 'pricing', icon: Brain, prefixes: ['pricing.', 'ml.'] },
  { id: 'boycott', icon: ShieldBan, prefixes: ['boycott.'] },
  { id: 'competitors', icon: Scale, prefixes: ['competitor.'] },
  { id: 'weather', icon: CloudSun, prefixes: ['store.', 'weather.'] },
  { id: 'powerbi', icon: BarChart3 },
  { id: 'security', icon: Lock },
];
const CURRENCIES = ['AZN', 'USD', 'EUR', 'TRY', 'GBP', 'RUB'];
/** A setting belongs to the section with the most specific matching prefix. */
function ownerOf(key: string): SectionId | null {
  let best: SectionId | null = null;
  let len = -1;
  for (const x of SECTIONS) for (const p of x.prefixes ?? []) if (key.startsWith(p) && p.length > len) { best = x.id; len = p.length; }
  return best;
}

export default function SettingsPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const section = (SECTIONS.find(x => x.id === params.get('section'))?.id ?? 'general') as SectionId;
  const go = (id: SectionId) => setParams({ section: id });
  return (
    <div className="space-y-5">
      <PageHeader title={t('nav.settings')} subtitle={t('fm.set.subtitle')} crumbs={[{ label: 'Market AI', to: '/' }, { label: t('nav.settings') }, { label: t(`fm.set.sections.${section}`) }]} />
      <div className="grid gap-5 lg:grid-cols-[250px_1fr]">
        <nav className="card h-max space-y-1 p-2" aria-label={t('nav.settings')}>
          {SECTIONS.map(x => {
            const Icon = x.icon;
            return <button key={x.id} onClick={() => go(x.id)} aria-current={section === x.id} className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${section === x.id ? 'bg-forest text-cream' : 'hover:bg-cream dark:hover:bg-forest-700'}`}><Icon className="h-4 w-4" />{t(`fm.set.sections.${x.id}`)}</button>;
          })}
        </nav>
        <div className="min-w-0 space-y-5">
          {section === 'appearance' && <Appearance />}
          {section === 'language' && <LanguageSection />}
          {section === 'powerbi' && <PowerBISection />}
          {section === 'security' && <SecuritySection />}
          {SECTIONS.find(x => x.id === section)?.prefixes && section !== 'language' && <KeyValues section={section} />}
        </div>
      </div>
    </div>
  );
}

/** Editable application settings of one section (keys filtered by prefix; the server validates every value). */
function KeyValues({ section }: { section: SectionId }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const editable = can('settings.write');
  const { data, error, loading, reload } = useLoad(() => api.get<Setting[]>('/api/settings'), []);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const rows = (data ?? []).filter(s => ownerOf(s.key) === section);
  const value = (s: Setting) => draft[s.key] ?? s.value;
  const save = async (s: Setting) => {
    try { await api.put(`/api/settings/${s.key}`, { value: value(s) }); setMsg({ kind: 'success', text: `${t(`fm.set.keys.${s.key}`, { defaultValue: s.key })}: ${t('common.saved')}` }); setDraft(d => { const n = { ...d }; delete n[s.key]; return n; }); void reload(); }
    catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); }
  };
  return (
    <Section title={t(`fm.set.sections.${section}`)}>
      <p className="mb-4 text-sm muted">{t(`fm.set.help.${section}`)}</p>
      {msg && <div className="mb-3"><Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert></div>}
      {!editable && <div className="mb-3"><Alert kind="info">{t('fm.set.readOnly')}</Alert></div>}
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Skeleton /> : rows.length === 0 ? <Empty /> : (
        <div className="divide-y divide-sand/60 dark:divide-forest-700">
          {rows.map(s => {
            const bool = s.value === 'true' || s.value === 'false';
            return (
              <div key={s.key} className="flex flex-wrap items-center gap-3 py-3.5">
                <div className="min-w-[220px] flex-1">
                  <div className="text-sm font-semibold">{t(`fm.set.keys.${s.key}`, { defaultValue: s.key })}</div>
                  <div className="text-xs muted">{s.description} <code className="ml-1 opacity-60">{s.key}</code></div>
                </div>
                {bool ? (
                  <input type="checkbox" role="switch" className="h-5 w-9 cursor-pointer accent-leaf" disabled={!editable} checked={value(s) === 'true'}
                    onChange={e => { setDraft(d => ({ ...d, [s.key]: String(e.target.checked) })); }} aria-label={s.key} />
                ) : (
                  <input className="input w-56" disabled={!editable} value={value(s)} onChange={e => setDraft(d => ({ ...d, [s.key]: e.target.value }))} aria-label={s.key} />
                )}
                {editable && <button className="btn-secondary" disabled={value(s) === s.value} onClick={() => save(s)}>{t('common.save')}</button>}
                <span className="hidden w-32 text-right text-[11px] muted xl:block">{dateTime(s.updatedAt)}</span>
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}

function LanguageSection() {
  const { t, i18n } = useTranslation();
  const { can } = useAuth();
  const { data, reload } = useLoad(() => api.get<Setting[]>('/api/settings'), []);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const current = data?.find(s => s.key === 'general.currency')?.value ?? getCurrency();
  const lang = (l: 'az' | 'en') => { setLanguage(l); api.put('/api/auth/me/language', { language: l }).catch(() => {}); };
  const setCur = async (c: string) => {
    try { await api.put('/api/settings/general.currency', { value: c }); setCurrency(c); setMsg({ kind: 'success', text: t('common.saved') }); void reload(); }
    catch (e) { setMsg({ kind: 'error', text: errorText(t, e) }); }
  };
  return (
    <Section title={t('fm.set.sections.language')}>
      <div className="space-y-6">
        <div>
          <div className="label">{t('prefs.language')}</div>
          <div className="flex flex-wrap gap-2">
            {(['az', 'en'] as const).map(l => (
              <button key={l} onClick={() => lang(l)} aria-pressed={i18n.language === l} className={`rounded-2xl border px-5 py-3 text-left transition ${i18n.language === l ? 'border-leaf bg-leaf/10 ring-2 ring-matcha/40' : 'border-sand hover:border-matcha dark:border-forest-700'}`}>
                <div className="font-bold">{l === 'az' ? 'Azərbaycan dili' : 'English'}</div><div className="text-xs muted">{l === 'az' ? 'az-AZ · 1 234,50' : 'en-US · 1,234.50'}</div>
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs muted">{t('fm.set.langHint')}</p>
        </div>
        <div>
          <div className="label">{t('fm.set.currency')}</div>
          <div className="flex flex-wrap gap-2">
            {CURRENCIES.map(c => <button key={c} disabled={!can('settings.write')} onClick={() => setCur(c)} className={current === c ? 'btn-dark' : 'btn-secondary'}>{c}</button>)}
          </div>
          <p className="mt-2 text-xs muted">{t('fm.set.currencyHint', { example: money(1234.5) })}</p>
        </div>
        {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      </div>
    </Section>
  );
}

function PowerBISection() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const st = useLoad(() => (can('reports.read') ? api.get<{ configured: boolean; missing: string[]; reports: { key: string; configured: boolean }[]; rowLevelSecurity: boolean }>('/api/powerbi/status') : Promise.reject(new ApiError(403, 'FORBIDDEN', 'forbidden'))), []);
  return (
    <Section title={t('fm.set.sections.powerbi')}>
      {st.error ? <ErrorState error={st.error} /> : !st.data ? <Skeleton /> : (
        <div className="space-y-3 text-sm">
          <Alert kind={st.data.configured ? 'success' : 'warning'}>{st.data.configured ? t('fm.pbi.configured') : t('fm.pbi.notConfigured')}</Alert>
          {!st.data.configured && <div>{t('fm.pbi.missing')}: <code className="text-xs">{st.data.missing.join(', ')}</code></div>}
          <ul className="grid gap-1 sm:grid-cols-2">{st.data.reports.map(r => <li key={r.key} className="flex justify-between rounded-lg bg-cream px-3 py-1.5 dark:bg-forest-900/50"><span>{t(`fm.pbi.reports.${r.key}`, { defaultValue: r.key })}</span><span className={r.configured ? 'text-leaf' : 'text-orange-600'}>{r.configured ? t('fm.pbi.set') : t('fm.pbi.missing')}</span></li>)}</ul>
          <p className="text-xs muted">{t('fm.set.pbiHint')}</p>
          <Link to="/powerbi" className="btn-secondary">{t('nav.powerbi')}</Link>
        </div>
      )}
    </Section>
  );
}

interface RoleInfo { name: string; description?: string; permissions: string[] }

function SecuritySection() {
  const { t } = useTranslation();
  const { user, can } = useAuth();
  const roles = useLoad(() => (can('users.manage') ? api.get<RoleInfo[]>('/api/roles') : Promise.resolve([] as RoleInfo[])), []);
  return (
    <>
      <Section title={t('fm.set.myAccess')}>
        <div className="text-sm"><b>{user?.fullName}</b> · {user?.email} · <span className="badge bg-matcha/30 text-forest dark:text-cream">{user && t(`roles.${user.role}`)}</span></div>
        <div className="mt-3 flex flex-wrap gap-1.5">{(user?.permissions ?? []).map(p => <span key={p} className="chip font-mono text-[11px]">{p}</span>)}</div>
      </Section>
      <ChangePassword />
      {can('users.manage') && (
        <Section title={t('fm.set.roles')} actions={<Link to="/users" className="btn-secondary">{t('nav.users')}</Link>}>
          {roles.loading ? <Skeleton /> : (
            <div className="overflow-x-auto">
              <table className="table text-sm">
                <thead><tr><th>{t('fm.set.role')}</th><th>{t('fm.set.permissions')}</th></tr></thead>
                <tbody>{(roles.data ?? []).map(r => <tr key={r.name}><td className="whitespace-nowrap font-semibold">{t(`roles.${r.name}`, { defaultValue: r.name })}</td><td><div className="flex flex-wrap gap-1">{r.permissions.map(p => <span key={p} className="chip font-mono text-[10px]">{p}</span>)}</div></td></tr>)}</tbody>
              </table>
            </div>
          )}
        </Section>
      )}
    </>
  );
}

function ChangePassword() {
  const { t } = useTranslation();
  const [f, setF] = useState({ currentPassword: '', newPassword: '' });
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    api.post('/api/auth/change-password', f).then(() => { setMsg({ kind: 'success', text: t('auth.passwordUpdated') }); setTimeout(() => window.location.assign('/login'), 1200); })
      .catch(ex => setMsg({ kind: 'error', text: errorText(t, ex) }));
  };
  return (
    <Section title={t('auth.changePassword')}>
      <form onSubmit={submit} className="grid max-w-xl gap-3 sm:grid-cols-2">
        <Field label={t('auth.currentPassword')}><input className="input" type="password" required value={f.currentPassword} onChange={e => setF({ ...f, currentPassword: e.target.value })} /></Field>
        <Field label={t('auth.newPassword')} hint={t('auth.passwordRule')}><input className="input" type="password" required minLength={8} value={f.newPassword} onChange={e => setF({ ...f, newPassword: e.target.value })} /></Field>
        {msg && <div className="sm:col-span-2"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
        <div><button className="btn-primary">{t('auth.changePassword')}</button></div>
      </form>
    </Section>
  );
}

function Appearance() {
  const { t } = useTranslation();
  const { preferences, savePreferences } = useAuth();
  const { apply } = useTheme();
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (p: Partial<Preferences>) => {
    apply({ mode: p.theme, palette: p.palette, compact: p.compactTables });
    try { await savePreferences(p); setMsg(t('common.saved')); } catch (e) { setMsg(errorText(t, e)); }
  };
  return (
    <Section title={t('prefs.title')}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <Field label={t('prefs.palette')}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PALETTES.map(p => (
                <button key={p.id} onClick={() => save({ palette: p.id })} aria-pressed={preferences.palette === p.id}
                  className={`rounded-xl border p-2 text-left ${preferences.palette === p.id ? 'border-leaf ring-2 ring-matcha/50' : 'border-sand dark:border-forest-700'}`}>
                  <div className="flex h-8 overflow-hidden rounded-md">{p.swatch.map(c => <span key={c} className="flex-1" style={{ background: c }} />)}</div>
                  <div className="mt-1 text-xs font-semibold">{t(`prefs.palettes.${p.id}`)}</div>
                </button>
              ))}
            </div>
          </Field>
          <Field label={t('prefs.theme')}>
            <div className="inline-flex rounded-xl border border-sand p-1 dark:border-forest-700">
              {(['light', 'dark', 'system'] as const).map(m => <button key={m} className={preferences.theme === m ? 'btn-primary px-3 py-1' : 'btn-ghost px-3 py-1'} onClick={() => save({ theme: m })}>{t(`prefs.themes.${m}`)}</button>)}
            </div>
          </Field>
        </div>
        <div className="space-y-3">
          <Toggle label={t('prefs.showBoycott')} hint={t('prefs.showBoycottHint')} value={preferences.showBoycott} onChange={v => save({ showBoycott: v })} />
          <Toggle label={t('prefs.highlightBoycott')} hint={t('prefs.highlightBoycottHint')} value={preferences.highlightBoycott} onChange={v => save({ highlightBoycott: v })} />
          <Toggle label={t('prefs.compact')} hint={t('prefs.compactHint')} value={preferences.compactTables} onChange={v => save({ compactTables: v })} />
          {msg && <p className="text-xs muted">{msg}</p>}
        </div>
      </div>
    </Section>
  );
}

function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-sand p-3 dark:border-forest-700">
      <span><span className="block text-sm font-semibold">{label}</span>{hint && <span className="block text-xs muted">{hint}</span>}</span>
      <input type="checkbox" className="mt-1 h-5 w-9 cursor-pointer accent-leaf" role="switch" checked={value} onChange={e => onChange(e.target.checked)} />
    </label>
  );
}
