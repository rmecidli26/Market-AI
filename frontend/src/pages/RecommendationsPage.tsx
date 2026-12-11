import { Fragment, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, ChevronRight, Cpu, RefreshCw, Sparkles, X } from 'lucide-react';
import { api } from '../api/client';
import type { Recommendation } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Empty, Section, Spinner, date, dateTime, errorText, money, num, pct } from '../components/ui';
import { ProductName } from '../components/badges';

interface Summary { candidates: number; forecasts: number; created: number; noChangeNeeded: number; skipped: Record<string, number> }
interface Accuracy { summary: { method: string; n: number; mae: number; rmse: number; mape: number; bias: number }[]; recent: { id: number; productName: string; boycottStatus: string; predictionDate: string; horizonDays: number; method: string; predicted: number; actual: number }[]; openPredictions: number }
interface ModelInfo { reachable: boolean; service?: { trained: boolean; version?: string; name?: string; data_note?: string; all_metrics?: Record<string, { mae: number; rmse: number; mape: number | null; n: number }>; xgboost_available?: boolean } }

export default function RecommendationsPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'pending' | 'history' | 'accuracy'>('pending');
  return (
    <div className="space-y-4">
      <h1 className="page-title">{t('rec.title')}</h1>
      <Alert kind="info">{t('rec.boycottNever')}</Alert>
      <div className="flex gap-1 border-b border-slate-200 dark:border-navy-800" role="tablist">
        {(['pending', 'history', 'accuracy'] as const).map(k => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? 'border-navy-600 text-navy-900 dark:border-navy-300 dark:text-white' : 'border-transparent muted'}`}>
            {k === 'pending' ? t('rec.pending') : k === 'history' ? t('rec.history') : t('rec.accuracy')}
          </button>
        ))}
      </div>
      {tab === 'accuracy' ? <AccuracyTab /> : <RecTable status={tab === 'pending' ? 'PENDING' : 'ALL'} />}
    </div>
  );
}

function RecTable({ status }: { status: string }) {
  const { t, i18n } = useTranslation();
  const { can } = useAuth();
  const manage = can('discounts.manage');
  const [rows, setRows] = useState<Recommendation[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [modify, setModify] = useState<Record<number, string>>({});
  const load = useCallback(() => api.get<Recommendation[]>(`/api/recommendations?status=${status}`).then(setRows).catch(e => setMsg({ kind: 'error', text: errorText(t, e) })), [status, t]);
  useEffect(() => { load(); }, [load]);

  const generate = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const s = await api.post<Summary>('/api/recommendations/generate');
      setSummary(s);
      setMsg({ kind: 'success', text: t('rec.generated', { created: s.created, noChange: s.noChangeNeeded, forecasts: s.forecasts }) });
      load();
    } catch (e) {
      setMsg({ kind: 'error', text: errorText(t, e) });
    } finally {
      setBusy(false);
    }
  };
  const decide = async (r: Recommendation, action: 'approve' | 'reject' | 'modify') => {
    try {
      const body = action === 'modify' ? { discountPct: Number(modify[r.id]) } : {};
      await api.post(`/api/recommendations/${r.id}/${action}`, body);
      setMsg({ kind: 'success', text: action === 'reject' ? t('rec.rejected') : t('rec.approved') });
      load();
    } catch (e) {
      setMsg({ kind: 'error', text: errorText(t, e) });
    }
  };

  return (
    <div className="space-y-3">
      {status === 'PENDING' && manage && (
        <div className="flex justify-end">
          <button className="btn-primary" onClick={generate} disabled={busy}>{busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {t('rec.generate')}</button>
        </div>
      )}
      {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {summary && Object.keys(summary.skipped).length > 0 && (
        <div className="text-sm muted">{t('rec.skipped')}: {Object.entries(summary.skipped).map(([k, v]) => `${k} × ${v}`).join(' · ')}</div>
      )}
      <div className="card overflow-x-auto">
        {!rows ? <Spinner /> : rows.length === 0 ? <Empty>{status === 'PENDING' ? t('rec.noPending') : undefined}</Empty> : (
          <table className="table">
            <thead><tr>
              <th /><th>{t('rec.product')}</th><th>{t('product.stock')}</th><th>{t('product.expirationDate')}</th><th>{t('rec.predictedSales')}</th>
              <th>{t('rec.predictedUnsold')}</th><th>{t('product.originalPrice')}</th><th>{t('rec.recommendedPrice')}</th><th>{t('rec.discountPct')}</th>
              <th>{t('rec.expectedProfit')}</th><th>{status === 'PENDING' ? t('common.actions') : t('common.status')}</th>
            </tr></thead>
            <tbody>
              {rows.map(r => (
                <Fragment key={r.id}>
                  <tr>
                    <td><button className="btn-ghost p-1" onClick={() => setOpen(open === r.id ? null : r.id)} aria-label={t('rec.explanation')}>{open === r.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</button></td>
                    <td><ProductName name={r.productName} status={r.boycottStatus} /><div className="text-xs muted">{r.category}</div></td>
                    <td>{num(r.stock)}</td>
                    <td>{date(r.expirationDate)} <span className="muted">({r.daysToExpiry}d)</span></td>
                    <td>{num(r.expectedSales, 1)}</td>
                    <td><span className="muted line-through">{num(r.baselineRemaining, 1)}</span> → <span className="font-semibold">{num(r.expectedRemaining, 1)}</span></td>
                    <td>{money(r.originalPrice)}</td>
                    <td className="font-semibold text-green-700 dark:text-green-400">{money(r.recommendedPrice)}</td>
                    <td><span className="badge bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300">−{pct(r.recommendedDiscountPct)}</span></td>
                    <td>{money(r.expectedProfit)}</td>
                    <td className="whitespace-nowrap">
                      {r.status === 'PENDING' && manage ? (
                        <div className="flex items-center gap-1">
                          <button className="btn-success px-2 py-1 text-xs" onClick={() => decide(r, 'approve')}><Check className="h-3.5 w-3.5" /> {t('rec.approve')}</button>
                          <button className="btn-secondary px-2 py-1 text-xs" onClick={() => decide(r, 'reject')}><X className="h-3.5 w-3.5" /> {t('rec.reject')}</button>
                        </div>
                      ) : (
                        <span className="text-xs">{t(`rec.status.${r.status}`)}{r.finalPrice ? ` · ${money(r.finalPrice)}` : ''}<br /><span className="muted">{dateTime(r.decidedAt)}</span></span>
                      )}
                    </td>
                  </tr>
                  {open === r.id && (
                    <tr><td colSpan={11} className="bg-slate-50 dark:bg-navy-950/60">
                      <div className="space-y-3 p-2">
                        <div>
                          <div className="text-xs font-semibold uppercase muted">{t('rec.explanation')}</div>
                          <p className="text-sm">{i18n.language === 'az' ? r.explanationAz : r.explanationEn}</p>
                          <p className="text-xs muted">{t('rec.method')}: {r.method} · {t('rec.competitor')}: {r.competitorUnitPrice ? money(r.competitorUnitPrice) : t('rec.noCompetitor')}</p>
                        </div>
                        {r.context && (
                          <div className="flex flex-wrap gap-2 text-xs">
                            <span className="badge bg-slate-100 text-slate-700 dark:bg-navy-800 dark:text-slate-200">{r.context.weekend ? t('rec.ctx.weekend') : t('rec.ctx.weekday')}</span>
                            <span className="badge bg-slate-100 text-slate-700 dark:bg-navy-800 dark:text-slate-200">{r.context.tempC === null ? t('rec.ctx.noWeather') : `${Math.round(r.context.tempC)}°C · ${num(r.context.precipMm ?? 0, 0)} mm`}</span>
                            {r.context.customersIdx !== null && <span className="badge bg-slate-100 text-slate-700 dark:bg-navy-800 dark:text-slate-200">{t('rec.ctx.customers', { pct: Math.round(r.context.customersIdx * 100) })}</span>}
                          </div>
                        )}
                        {r.slotSchedule && r.slotSchedule.length > 0 && (
                          <div>
                            <div className="mb-1 text-xs font-semibold uppercase muted">{t('rec.slots')}</div>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                              {r.slotSchedule.map(sl => (
                                <div key={sl.slot} className="rounded-lg border border-slate-200 p-2 text-xs dark:border-navy-800">
                                  <div className="font-semibold">{sl.slot}</div>
                                  <div className="text-lg font-bold">{pct(sl.discountPct)} · {money(sl.price)}</div>
                                  <div className="muted">{sl.trafficShare === null ? '—' : t('rec.trafficShare', { pct: Math.round(sl.trafficShare * 100) })}</div>
                                </div>
                              ))}
                            </div>
                            <p className="mt-1 text-[11px] muted">{t('rec.slotsNote')}</p>
                          </div>
                        )}
                        <div className="overflow-x-auto">
                          <div className="mb-1 text-xs font-semibold uppercase muted">{t('rec.scenarios')}</div>
                          <table className="table text-xs">
                            <thead><tr><th>{t('rec.discountPct')}</th><th>{t('sales.unitPrice')}</th><th>{t('rec.predictedSales')}</th><th>{t('rec.predictedUnsold')}</th><th>{t('dash.probUnsold')}</th><th>{t('rec.expectedRevenue')}</th><th>{t('rec.expectedProfit')}</th></tr></thead>
                            <tbody>{r.scenarios.map(s => {
                              const chosen = Math.abs(s.discount_pct - r.recommendedDiscountPct) < 0.01;
                              return (
                                <tr key={s.discount_pct} className={chosen ? 'font-semibold' : ''}>
                                  <td>{pct(s.discount_pct)} {chosen && <span className="badge ml-1 bg-green-600 text-white">{t('rec.chosen')}</span>}</td>
                                  <td>{money(s.price)}</td><td>{num(s.expected_sales, 1)}</td><td>{num(s.expected_unsold, 1)}</td>
                                  <td>{pct(s.prob_unsold * 100)}</td><td>{money(s.expected_revenue)}</td><td>{money(s.expected_profit)}</td>
                                </tr>
                              );
                            })}</tbody>
                          </table>
                        </div>
                        {r.status === 'PENDING' && (
                          <div className="flex flex-wrap items-center gap-2">
                            <input className="input w-28" type="number" min={0} max={95} step={1} placeholder="%" value={modify[r.id] ?? ''} aria-label={t('rec.discountPct')}
                              onChange={e => setModify(m => ({ ...m, [r.id]: e.target.value }))} />
                            <button className="btn-secondary" disabled={!modify[r.id]} onClick={() => decide(r, 'modify')}>{t('rec.modify')}</button>
                          </div>
                        )}
                      </div>
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function AccuracyTab() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [acc, setAcc] = useState<Accuracy | null>(null);
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.get<Accuracy>('/api/recommendations/accuracy').then(setAcc).catch(e => setMsg({ kind: 'error', text: errorText(t, e) }));
    api.get<ModelInfo>('/api/ml/model').then(setModel).catch(() => {});
  }, [t]);
  useEffect(() => { load(); }, [load]);
  const train = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ trained: boolean; best_model?: string; reason?: string }>('/api/ml/train');
      setMsg(r.trained ? { kind: 'success', text: t('rec.trained', { model: r.best_model }) } : { kind: 'info', text: r.reason ?? '' });
      load();
    } catch (e) {
      setMsg({ kind: 'error', text: errorText(t, e) });
    } finally {
      setBusy(false);
    }
  };
  const svc = model?.service;
  return (
    <div className="space-y-4">
      {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <Section title={t('rec.model')} actions={can('ml.train') && <button className="btn-secondary" onClick={train} disabled={busy}><Cpu className="h-4 w-4" /> {t('rec.train')}</button>}>
        {!model ? <Spinner /> : !model.reachable ? <Alert>{t('rec.mlUnreachable')}</Alert> : !svc?.trained ? <Alert kind="info">{t('rec.notTrained')}</Alert> : (
          <div className="space-y-2 text-sm">
            <div><span className="font-semibold">{svc.name}</span> · {svc.version}</div>
            <div className="muted">{svc.data_note}</div>
            <div className="text-xs font-semibold uppercase muted">{t('rec.metrics')}</div>
            <table className="table"><thead><tr><th>Model</th><th>MAE</th><th>RMSE</th><th>MAPE</th><th>n</th></tr></thead>
              <tbody>{Object.entries(svc.all_metrics ?? {}).map(([k, m]) => (
                <tr key={k} className={k === svc.name ? 'font-semibold' : ''}><td>{k}</td><td>{num(m.mae, 2)}</td><td>{num(m.rmse, 2)}</td><td>{m.mape === null ? '—' : pct(m.mape)}</td><td>{num(m.n)}</td></tr>
              ))}</tbody></table>
          </div>
        )}
      </Section>
      <Section title={t('rec.accuracy')}>
        <p className="mb-3 text-sm muted">{t('rec.accuracyHelp')} {t('rec.openPredictions')}: {acc?.openPredictions ?? '—'}</p>
        {!acc ? <Spinner /> : acc.summary.length === 0 ? <Empty /> : (
          <>
            <table className="table mb-4"><thead><tr><th>{t('rec.method')}</th><th>n</th><th>MAE</th><th>RMSE</th><th>MAPE</th><th>{t('rec.bias')}</th></tr></thead>
              <tbody>{acc.summary.map(s => <tr key={s.method}><td>{s.method}</td><td>{s.n}</td><td>{num(s.mae, 2)}</td><td>{num(s.rmse, 2)}</td><td>{s.mape === null ? '—' : pct(s.mape)}</td><td>{num(s.bias, 2)}</td></tr>)}</tbody></table>
            <table className="table"><thead><tr><th>{t('rec.product')}</th><th>{t('common.date')}</th><th>{t('rec.method')}</th><th>{t('rec.predicted')}</th><th>{t('rec.actual')}</th></tr></thead>
              <tbody>{acc.recent.slice(0, 30).map(r => (
                <tr key={r.id}><td><ProductName name={r.productName} status={r.boycottStatus as Recommendation['boycottStatus']} /></td><td>{date(r.predictionDate)} (+{r.horizonDays}d)</td><td className="text-xs">{r.method}</td><td>{num(r.predicted, 1)}</td><td>{num(r.actual, 1)}</td></tr>
              ))}</tbody></table>
          </>
        )}
      </Section>
    </div>
  );
}
