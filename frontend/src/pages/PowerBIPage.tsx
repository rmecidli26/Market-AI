import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BarChart3, CheckCircle2, Circle, ExternalLink, FilterX, Maximize2, RefreshCw, Settings2 } from 'lucide-react';
import * as pbi from 'powerbi-client';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Alert, ErrorState, PageHeader, Section, Skeleton, Spinner, Tabs, dateTime, errorText, useLoad } from '../components/ui';

interface Status { configured: boolean; missing: string[]; workspaceId?: string | null; reports: { key: string; configured: boolean }[]; rowLevelSecurity: boolean; mode: string }
interface Embed { key: string; reportId: string; reportName?: string; embedUrl: string; accessToken: string; expiration: string; tokenType: 'Embed' }

// one Power BI service per page (the client library keeps track of embedded iframes)
const service = new pbi.service.Service(pbi.factories.hpmFactory, pbi.factories.wpmpFactory, pbi.factories.routerFactory);

export default function PowerBIPage() {
  const { t } = useTranslation();
  const st = useLoad(() => api.get<Status>('/api/powerbi/status'), []);
  const [key, setKey] = useState<string>('executive');
  const s = st.data;
  return (
    <div className="space-y-5">
      <PageHeader title={t('nav.powerbi')} subtitle={t('fm.pbi.subtitle')} crumbs={[{ label: 'Market AI', to: '/' }, { label: t('nav.powerbi') }]} />
      {st.error ? <ErrorState error={st.error} onRetry={st.reload} /> : !s ? <Skeleton rows={5} /> : !s.configured ? <Setup status={s} /> : (
        <>
          <Tabs value={key} onChange={setKey} items={s.reports.map(r => ({ id: r.key, label: <span className="flex items-center gap-1.5">{t(`fm.pbi.reports.${r.key}`, { defaultValue: r.key })}{!r.configured && <Circle className="h-2.5 w-2.5 text-orange-500" />}</span> }))} />
          {s.reports.find(r => r.key === key)?.configured ? <ReportView key={key} reportKey={key} rls={s.rowLevelSecurity} /> : <Alert kind="warning">{t('fm.pbi.reportMissing', { key })}</Alert>}
        </>
      )}
    </div>
  );
}

/** Shown when the server has no Power BI configuration - we never pretend to be connected. */
function Setup({ status }: { status: Status }) {
  const { t } = useTranslation();
  const vars = ['POWERBI_TENANT_ID', 'POWERBI_CLIENT_ID', 'POWERBI_CLIENT_SECRET', 'POWERBI_WORKSPACE_ID', 'POWERBI_REPORTS'];
  return (
    <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
      <Section title={<span className="flex items-center gap-2"><Settings2 className="h-5 w-5" />{t('fm.pbi.notConfigured')}</span>}>
        <p className="text-sm muted">{t('fm.pbi.notConfiguredText')}</p>
        <ol className="mt-4 space-y-3 text-sm">
          {[1, 2, 3, 4, 5, 6].map(i => <li key={i} className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-forest text-xs font-bold text-cream">{i}</span><span>{t(`fm.pbi.step${i}`)}</span></li>)}
        </ol>
        <pre className="mt-4 overflow-x-auto rounded-xl bg-forest-900 p-4 text-xs leading-relaxed text-cream">{`# backend/.env  (server only - never in the frontend)
POWERBI_TENANT_ID=<directory (tenant) id>
POWERBI_CLIENT_ID=<application (client) id>
POWERBI_CLIENT_SECRET=<client secret>
POWERBI_WORKSPACE_ID=<workspace id>
POWERBI_REPORTS=executive=<reportId>,inventory=<reportId>,expiration=<reportId>,discount=<reportId>,boycott=<reportId>,sales=<reportId>
# optional: POWERBI_RLS_ROLE=StoreUser`}</pre>
        <p className="mt-3 text-xs muted">{t('fm.pbi.docs')}</p>
      </Section>
      <Section title={t('fm.pbi.checklist')}>
        <ul className="space-y-2 text-sm">
          {vars.map(v => {
            const ok = !status.missing.includes(v);
            return <li key={v} className="flex items-center gap-2">{ok ? <CheckCircle2 className="h-4 w-4 text-leaf" /> : <Circle className="h-4 w-4 text-orange-500" />}<code className="text-xs">{v}</code><span className={`ml-auto text-xs font-semibold ${ok ? 'text-leaf' : 'text-orange-600'}`}>{ok ? t('fm.pbi.set') : t('fm.pbi.missing')}</span></li>;
          })}
        </ul>
        <div className="mt-4 rounded-xl bg-cream p-3 text-xs muted dark:bg-forest-900/50">{t('fm.pbi.model')}</div>
      </Section>
    </div>
  );
}

function ReportView({ reportKey, rls }: { reportKey: string; rls: boolean }) {
  const { t } = useTranslation();
  const { can } = useAuth();
  const host = useRef<HTMLDivElement>(null);
  const report = useRef<pbi.Report | null>(null);
  const [info, setInfo] = useState<Embed | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let timer = 0;
    let alive = true;
    const schedule = (e: Embed) => {
      // renew the embed token two minutes before it expires
      const ms = Math.max(60_000, new Date(e.expiration).getTime() - Date.now() - 120_000);
      timer = window.setTimeout(async () => {
        try {
          const n = await api.get<Embed>(`/api/powerbi/embed/${reportKey}`);
          await report.current?.setAccessToken(n.accessToken);
          if (alive) { setInfo(n); schedule(n); }
        } catch (ex) { if (alive) setErr(errorText(t, ex)); }
      }, ms);
    };
    api.get<Embed>(`/api/powerbi/embed/${reportKey}`).then(e => {
      if (!alive || !host.current) return;
      setInfo(e);
      const r = service.embed(host.current, {
        type: 'report', id: e.reportId, embedUrl: e.embedUrl, accessToken: e.accessToken, tokenType: pbi.models.TokenType.Embed,
        settings: { panes: { filters: { visible: true, expanded: false }, pageNavigation: { visible: true } }, background: pbi.models.BackgroundType.Transparent },
      }) as pbi.Report;
      report.current = r;
      r.on('loaded', () => alive && setLoading(false));
      r.on('error', ev => { if (alive) { setLoading(false); setErr(String((ev.detail as { message?: string })?.message ?? t('fm.pbi.embedError'))); } });
      schedule(e);
    }).catch(ex => { if (alive) { setLoading(false); setErr(errorText(t, ex)); } });
    return () => { alive = false; window.clearTimeout(timer); if (host.current) service.reset(host.current); report.current = null; };
  }, [reportKey, t]);

  const refreshData = async () => {
    setMsg(null);
    try { await api.post(`/api/powerbi/refresh/${reportKey}`); setMsg(t('fm.pbi.refreshRequested')); } catch (ex) { setErr(errorText(t, ex)); }
  };
  return (
    <Section title={<span className="flex items-center gap-2"><BarChart3 className="h-5 w-5" />{info?.reportName ?? t(`fm.pbi.reports.${reportKey}`, { defaultValue: reportKey })}</span>} actions={<>
      <button className="btn-ghost px-2.5 py-1.5 text-xs" disabled={!report.current} onClick={() => report.current?.refresh().catch(() => {})}><RefreshCw className="h-4 w-4" />{t('fm.pbi.reload')}</button>
      <button className="btn-ghost px-2.5 py-1.5 text-xs" disabled={!report.current} onClick={() => report.current?.removeFilters().catch(() => {})}><FilterX className="h-4 w-4" />{t('fm.pbi.clearFilters')}</button>
      {can('powerbi.manage') && <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={refreshData}><RefreshCw className="h-4 w-4" />{t('fm.pbi.refreshData')}</button>}
      <button className="btn-secondary px-2.5 py-1.5 text-xs" disabled={!report.current} onClick={() => report.current?.fullscreen()}><Maximize2 className="h-4 w-4" />{t('fm.pbi.fullscreen')}</button>
    </>}>
      {err && <div className="mb-3"><Alert>{err}</Alert></div>}
      {msg && <div className="mb-3"><Alert kind="success" onClose={() => setMsg(null)}>{msg}</Alert></div>}
      {loading && !err && <Spinner label={t('fm.pbi.loading')} />}
      <div ref={host} className={`h-[72vh] min-h-[520px] w-full overflow-hidden rounded-xl border border-sand bg-white dark:border-forest-700 ${err ? 'hidden' : ''}`} />
      {info && <div className="mt-2 flex flex-wrap gap-3 text-[11px] muted"><span>{t('fm.pbi.tokenUntil', { at: dateTime(info.expiration) })}</span>{rls && <span>{t('fm.pbi.rlsOn')}</span>}<a className="inline-flex items-center gap-1 hover:text-leaf" href="https://app.powerbi.com" target="_blank" rel="noreferrer"><ExternalLink className="h-3 w-3" />Power BI Service</a></div>}
    </Section>
  );
}
