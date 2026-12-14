'use client';
import { useState } from 'react';
import { Icon } from '@/components/icons';
import { useData, useSession } from '@/components/session';
import { Badge, Card, Field, Kpi, NoAccess, PageHead, toast } from '@/components/ui';
import { api, errorText, fileToBase64 } from '@/lib/api';
import { azn, formatDate, type TKey } from '@/lib/i18n';

type Period = {
  from: string;
  to: string;
  units: number;
  revenue: number;
  profit: number;
  discount: number;
  rows: number;
  products: number;
  days: number;
  top: { id: string; name: string; units: number; revenue: number; profit: number }[];
};

const pct = (a: number, b: number) => (a ? ((b - a) / Math.abs(a)) * 100 : b ? 100 : 0);

/**
 * "Satış yüklə": the shop has no POS link, so daily sales arrive as a CSV/Excel file.
 * The page checks the file, uploads it, and shows how the numbers for that period changed.
 */
export default function SalesUploadPage() {
  const { t, can, href, me } = useSession();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<any>(null);
  const [before, setBefore] = useState<Period | null>(null);
  const [after, setAfter] = useState<Period | null>(null);
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const branches = useData<any[]>('/branches');
  const [branchId, setBranchId] = useState('');
  const [err, setErr] = useState<string | null>(null);
  if (!can('integration.manage')) return <NoAccess />;

  const period = (s: { from: string; to: string }) => api<Period>(`/analytics/period?from=${s.from}&to=${s.to}`);
  const reset = () => (setPreview(null), setBefore(null), setAfter(null), setResult(null), setErr(null));

  const check = async () => {
    if (!file) return;
    setBusy(true);
    reset();
    try {
      const format = file.name.toLowerCase().endsWith('.xlsx') ? 'xlsx' : 'csv';
      const p = await api<any>('/import/preview', {
        body: { fileName: file.name, format, kind: 'sales', branchId: branchId || null, content: await fileToBase64(file) },
      });
      setPreview(p);
      if (p.summary) setBefore(await period(p.summary));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const commit = async () => {
    setBusy(true);
    try {
      setResult(await api(`/import/jobs/${preview.jobId}/commit`, { body: {} }));
      setAfter(await period(preview.summary));
      toast(t('c.done'));
      try {
        await api('/ai/run', { body: {} }); // the AI analysis follows the new sales by itself
      } catch {
        /* not allowed to run the AI: the Discounts page has its own button */
      }
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const s = preview?.summary;
  const margin = (p: Period) => (p.revenue ? (p.profit / p.revenue) * 100 : 0);
  return (
    <>
      <PageHead title={t('sl.title')} sub={t('sl.sub')} />
      <div className="stack">
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 16, alignItems: 'start' }}>
          <Card title={t('sl.step1')}>
            <div className="stack">
              <div className="small muted">{t('sl.columns')}</div>
              <div className="row">
                {(['csv', 'xlsx'] as const).map((f) => (
                  <a key={f} className="btn sm" href={`/api/v1/import/templates/sales/${f}`}>
                    <Icon name="download" size={14} /> {t('sl.template')} .{f}
                  </a>
                ))}
              </div>
            </div>
          </Card>
          <Card title={t('sl.step2')}>
            <div className="stack">
              {me.scope !== 'branch' && (
                <Field label={t('im.branch')} hint={t('im.branchHint')}>
                  <select value={branchId} onChange={(e) => (setBranchId(e.target.value), reset())}>
                    <option value="">{t('im.branchFile')}</option>
                    {(branches.data ?? []).map((b: any) => (
                      <option key={b.id} value={b.id}>
                        {String(b.name).replace(/^DEMO\s+/, '')} ({b.code})
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label={t('sl.file')}>
                <input
                  type="file"
                  accept=".csv,.xlsx,text/csv"
                  onChange={(e) => (setFile(e.target.files?.[0] ?? null), reset())}
                />
              </Field>
              <div className="row">
                <button className="btn" disabled={!file || busy} onClick={check}>
                  {busy && !preview ? <span className="spin" /> : <Icon name="search" size={16} />} {t('im.preview')}
                </button>
                {preview && preview.valid > 0 && !result && (
                  <button className="btn primary" disabled={busy} onClick={commit}>
                    {busy ? <span className="spin" /> : <Icon name="upload" size={16} />} {t('sl.upload')} ({preview.valid})
                  </button>
                )}
              </div>
              {err && <div className="notice bad">{err}</div>}
              {preview && (
                <div className="row">
                  <Badge kind="ok">{t('im.valid')}: {preview.valid}</Badge>
                  {preview.invalid > 0 && <Badge kind="bad">{t('im.invalid')}: {preview.invalid}</Badge>}
                  {preview.actions?.insert > 0 && <Badge kind="info">{t('sl.new')}: {preview.actions.insert}</Badge>}
                  {preview.actions?.replace > 0 && <Badge kind="warn">{t('sl.replace')}: {preview.actions.replace}</Badge>}
                </div>
              )}
              {preview?.errors?.length > 0 && (
                <div className="table-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
                  <table>
                    <tbody>
                      {preview.errors.map((e: any, i: number) => (
                        <tr key={i}>
                          <td className="nowrap">{e.line ? `${t('im.line')} ${e.line}` : '—'}</td>
                          <td className="small down">{e.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {s && (
                <div className="notice small">
                  {t('sl.fileHas', {
                    u: s.units.toLocaleString('az'),
                    r: azn(s.revenue),
                    p: s.products,
                    b: s.branches,
                    f: formatDate(s.from),
                    t: formatDate(s.to),
                  })}
                </div>
              )}
            </div>
          </Card>
        </div>

        <Card title={t(after ? 'sl.changed' : 'sl.step3')}>
          {!before && <div className="muted small">{t('sl.howItWorks')}</div>}
          {before && (
            <div className="stack">
              <div className="small muted">
                {formatDate(before.from)} – {formatDate(before.to)} · {t(after ? 'sl.beforeAfter' : 'sl.nowInDb')}
              </div>
              <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
                {(
                  [
                    ['box', 'sl.units', (p: Period) => p.units.toLocaleString('az'), (p: Period) => p.units],
                    ['wallet', 'an2.revenue', (p: Period) => azn(p.revenue), (p: Period) => p.revenue],
                    ['chart', 'an2.profit', (p: Period) => azn(p.profit), (p: Period) => p.profit],
                  ] as const
                ).map(([icon, label, show, num]) => (
                  <Kpi
                    key={label}
                    icon={icon}
                    label={t(label as TKey)}
                    value={show(after ?? before)}
                    delta={after ? pct(num(before), num(after)) : null}
                    note={after ? `${t('sl.was')}: ${show(before)}` : undefined}
                  />
                ))}
                <Kpi
                  icon="discount"
                  label={t('sl.margin')}
                  value={`${margin(after ?? before).toFixed(1)}%`}
                  note={after ? `${t('sl.was')}: ${margin(before).toFixed(1)}%` : undefined}
                />
              </div>
              {after && <ChangedProducts before={before} after={after} t={t} />}
              {after && (
                <div className="notice ok small">
                  {t('sl.done', { n: result.applied })} {t('sl.next')}
                </div>
              )}
              {after && (
                <div className="row">
                  <a className="btn primary" href={href('/analytics')}>
                    <Icon name="chart" size={16} /> {t('an2.openAnalysis')}
                  </a>
                  <a className="btn" href={href('/dashboard')}>
                    <Icon name="home" size={16} /> {t('nav.dashboard')}
                  </a>
                  {can('ai.run') && (
                    <a className="btn" href={href('/discounts')}>
                      <Icon name="discount" size={16} /> {t('nav.discounts')}
                    </a>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

function ChangedProducts({ before, after, t }: { before: Period; after: Period; t: (k: TKey, v?: any) => string }) {
  const old = new Map(before.top.map((p) => [p.id, p]));
  const changed = after.top
    .map((p) => ({ ...p, was: old.get(p.id) }))
    .filter((p) => !p.was || p.was.units !== p.units || p.was.revenue !== p.revenue)
    .slice(0, 12);
  if (!changed.length) return <div className="small muted">{t('sl.noChange')}</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{t('sl.product')}</th>
            <th className="right">{t('sl.units')}</th>
            <th className="right">{t('an2.revenue')}</th>
            <th className="right">{t('an2.profit')}</th>
          </tr>
        </thead>
        <tbody>
          {changed.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td>
              <td className="right nowrap">
                <span className="muted">{p.was?.units ?? 0} →</span> <b>{p.units}</b>
              </td>
              <td className="right nowrap">
                <span className="muted">{azn(p.was?.revenue ?? 0)} →</span> <b>{azn(p.revenue)}</b>
              </td>
              <td className={`right nowrap ${p.profit < 0 ? 'down' : 'up'}`}>{azn(p.profit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
