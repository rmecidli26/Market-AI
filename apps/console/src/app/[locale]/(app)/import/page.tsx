'use client';
import { useState } from 'react';
import { Icon } from '@/components/icons';
import { useData, useSession } from '@/components/session';
import { Badge, Card, Empty, Field, PageHead, StatusBadge, toast } from '@/components/ui';
import { api, errorText, fileToBase64 } from '@/lib/api';
import { confirmDialog } from '@/lib/confirm';
import { formatDateTime, type TKey } from '@/lib/i18n';

const KINDS = ['products', 'batches', 'sales', 'prices'] as const;

export default function ImportPage() {
  const { t, can, me } = useSession();
  const [kind, setKind] = useState<(typeof KINDS)[number]>('products');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const jobs = useData<any[]>('/import/jobs');
  const branches = useData<any[]>('/branches');
  const [branchId, setBranchId] = useState('');
  const format = (f: File) =>
    f.name.toLowerCase().endsWith('.xlsx')
      ? 'xlsx'
      : f.name.toLowerCase().endsWith('.sql')
        ? 'sql'
        : 'csv';
  const check = async () => {
    if (!file) return;
    setBusy(true);
    setErr(null);
    setResult(null);
    try {
      setPreview(
        await api('/import/preview', {
          body: {
            fileName: file.name,
            format: format(file),
            kind,
            branchId: branchId || null,
            content: await fileToBase64(file),
          },
        }),
      );
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  /** One click: check the file and, when every row is valid, write it to the database straight away. */
  const saveNow = async () => {
    if (!file) return;
    setBusy(true);
    setErr(null);
    setResult(null);
    try {
      const p: any = await api('/import/preview', {
        body: { fileName: file.name, format: format(file), kind, branchId: branchId || null, content: await fileToBase64(file) },
      });
      if (p.invalid === 0 && p.valid > 0) {
        setPreview(null);
        setResult(await api(`/import/jobs/${p.jobId}/commit`, { body: {} }));
        jobs.reload();
        toast(t('im.saved'));
        await autoAi();
      } else {
        setPreview(p);
        if (p.invalid > 0) setErr(t('im.hasErrors'));
      }
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  /** After data was written the AI analysis runs by itself, so nobody has to press it separately. */
  const autoAi = async () => {
    try {
      await api('/ai/run', { body: {} });
      toast(t('im.aiAuto'));
    } catch {
      /* the account may not be allowed to run the AI; the Discounts page still has its own button */
    }
  };
  const confirmJob = async (j: any) => {
    if (!(await confirmDialog({ title: t('im.confirmJob'), lines: [j.file_name] }))) return;
    setBusy(true);
    setErr(null);
    try {
      setResult(await api(`/import/jobs/${j.id}/commit`, { body: {} }));
      jobs.reload();
      toast(t('im.saved'));
      await autoAi();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const discardJob = async (j: any) => {
    if (!(await confirmDialog({ title: t('im.discardConfirm'), lines: [j.file_name], danger: true }))) return;
    try {
      await api(`/import/jobs/${j.id}`, { method: 'DELETE' });
      jobs.reload();
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const [clearScope, setClearScope] = useState<'all' | 'sales'>('all');
  const [clearWord, setClearWord] = useState('');
  const [clearRes, setClearRes] = useState<{ ok: boolean; text: string } | null>(null);
  const clearData = async () => {
    if (!(await confirmDialog({ title: t('im.clearConfirm'), danger: true }))) return;
    setBusy(true);
    setErr(null);
    setClearRes(null);
    try {
      const r = await api<{ scope: string; counts: Record<string, number> }>('/import/clear-data', {
        body: { scope: clearScope, confirm: clearWord },
      });
      setClearWord('');
      setPreview(null);
      setResult(null);
      jobs.reload();
      const list = Object.entries(r.counts)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => `${k}: ${n}`)
        .join(', ');
      setClearRes({ ok: true, text: `${t('im.clearDone')} ${list || '0'}` });
      toast(t('im.clearDone'));
    } catch (e) {
      setClearRes({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const commit = async () => {
    setBusy(true);
    try {
      setResult(await api(`/import/jobs/${preview.jobId}/commit`, { body: {} }));
      setPreview(null);
      jobs.reload();
      toast(t('c.done'));
      await autoAi();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHead title={t('im.title')} sub={t('im.sqlNote')} />
      <div className="grid">
        <div className="grid g-main">
          <Card title={t('nav.import')}>
            <div className="stack">
              <Field label={t('im.kind')}>
                <div className="tabs">
                  {KINDS.map((k) => (
                    <button
                      key={k}
                      className={kind === k ? 'on' : ''}
                      onClick={() => (setKind(k), setPreview(null), setResult(null))}
                    >
                      {t(`im.${k}` as TKey)}
                    </button>
                  ))}
                </div>
              </Field>
              {kind === 'batches' && <div className="notice small">{t('im.stockNote')}</div>}
              {kind === 'prices' && <div className="notice small">{t('im.pricesNote')}</div>}
              {kind !== 'products' && me.scope !== 'branch' && (
                <Field label={t('im.branch')} hint={t('im.branchHint')}>
                  <select value={branchId} onChange={(e) => (setBranchId(e.target.value), setPreview(null), setResult(null))}>
                    <option value="">{t('im.branchFile')}</option>
                    {(branches.data ?? []).map((b: any) => (
                      <option key={b.id} value={b.id}>
                        {String(b.name).replace(/^DEMO\s+/, '')} ({b.code})
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label={t('im.file')}>
                <input
                  type="file"
                  accept=".xlsx,.csv,.sql,text/csv"
                  onChange={(e) => (
                    setFile(e.target.files?.[0] ?? null),
                    setPreview(null),
                    setResult(null)
                  )}
                />
              </Field>
              <div className="row">
                <button className="btn primary" disabled={!file || busy} onClick={saveNow}>
                  {busy ? <span className="spin" /> : <Icon name="upload" size={16} />} {t('im.saveNow')}
                </button>
                <button className="btn" disabled={!file || busy} onClick={check}>
                  {busy && !preview ? <span className="spin" /> : <Icon name="search" size={16} />}{' '}
                  {t('im.preview')}
                </button>
                {preview && preview.valid > 0 && (
                  <button className="btn" disabled={busy} onClick={commit}>
                    <Icon name="upload" size={16} /> {t('im.commit')} ({preview.valid})
                  </button>
                )}
              </div>
              <div className="small muted">{t('im.previewHint')}</div>
              {err && <div className="notice bad">{err}</div>}
              {result && (
                <div className="notice ok">
                  {t('im.saved')}{' '}
                  {t('im.result', {
                    a: result.applied,
                    h: result.held,
                    u: result.unchanged,
                    f: result.failed.length,
                  })}
                </div>
              )}
              {result?.failed?.length > 0 && (
                <table>
                  <tbody>
                    {result.failed.map((f: any) => (
                      <tr key={f.line}>
                        <td>
                          {t('im.line')} {f.line}
                        </td>
                        <td className="small">{f.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {preview && (
                <div className="stack">
                  <div className="row">
                    <Badge kind="ok">
                      {t('im.valid')}: {preview.valid}
                    </Badge>
                    <Badge kind={preview.invalid ? 'bad' : ''}>
                      {t('im.invalid')}: {preview.invalid}
                    </Badge>
                    {Object.entries(preview.actions).map(([k, v]) => (
                      <Badge key={k} kind="info">
                        {k}: {String(v)}
                      </Badge>
                    ))}
                  </div>
                  {preview.errors.length > 0 && (
                    <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
                      <table>
                        <tbody>
                          {preview.errors.map((e: any, i: number) => (
                            <tr key={i}>
                              <td className="nowrap">
                                {e.line ? `${t('im.line')} ${e.line}` : 'SQL'}
                              </td>
                              <td className="small down">{e.message}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {preview.sample.length > 0 && (
                    <details>
                      <summary>
                        {preview.sample.length} / {preview.valid}
                      </summary>
                      <pre className="json">
                        {JSON.stringify(
                          preview.sample.map((s: any) => ({
                            line: s.line,
                            action: s.action,
                            ...s.data,
                          })),
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                  )}
                </div>
              )}
            </div>
          </Card>
          {can('company.manage') && (
            <Card title={t('im.clearTitle')}>
              <div className="stack">
                <div className="notice warn small">{t('im.clearInfo')}</div>
                <label className="row" style={{ gap: 8 }}>
                  <input type="radio" checked={clearScope === 'all'} onChange={() => setClearScope('all')} />
                  <span>{t('im.clearAll')}</span>
                </label>
                <label className="row" style={{ gap: 8 }}>
                  <input type="radio" checked={clearScope === 'sales'} onChange={() => setClearScope('sales')} />
                  <span>{t('im.clearSales')}</span>
                </label>
                <Field label={t('im.clearType')}>
                  <input value={clearWord} onChange={(e) => setClearWord(e.target.value)} autoComplete="off" />
                </Field>
                {clearRes && <div className={`notice small ${clearRes.ok ? 'ok' : 'bad'}`}>{clearRes.text}</div>}
                <button
                  className="btn"
                  style={{ color: 'var(--bad)' }}
                  disabled={busy || clearWord.trim().toLocaleUpperCase('az').replace(/İ/g, 'I') !== 'SIL'}
                  onClick={clearData}
                >
                  <Icon name="x" size={16} /> {t('im.clearTitle')}
                </button>
              </div>
            </Card>
          )}
          <Card title={t('im.templates')}>
            <div className="stack">
              {KINDS.map((k) => (
                <div key={k} className="stack" style={{ gap: 6 }}>
                  <span>{t(`im.${k}` as TKey)}</span>
                  <span className="row">
                    {(['xlsx', 'csv', 'sql'] as const).map((f) => (
                      <a key={f} className="btn sm" href={`/api/v1/import/templates/${k}/${f}`}>
                        <Icon name="download" size={14} /> .{f}
                      </a>
                    ))}
                  </span>
                </div>
              ))}
              {can('report.view') && (
                <a className="btn" href="/api/v1/import/export/batches.xlsx">
                  <Icon name="download" size={16} /> {t('an.export')}
                </a>
              )}
            </div>
          </Card>
        </div>
        <Card title={t('im.history')} className="">
          {jobs.data && jobs.data.length === 0 && <Empty />}
          {jobs.data && jobs.data.length > 0 && (
            <table>
              <tbody>
                {jobs.data.map((j) => (
                  <tr key={j.id}>
                    <td className="small nowrap">{formatDateTime(j.created_at)}</td>
                    <td>{j.file_name}</td>
                    <td>
                      <Badge>{j.format}</Badge> {j.summary?.kind}
                    </td>
                    <td className="small">
                      {j.summary?.valid}/{j.summary?.total}{' '}
                      {j.summary?.result
                        ? `→ ${j.summary.result.applied} / ${j.summary.result.held}`
                        : ''}
                    </td>
                    <td>
                      <StatusBadge
                        value={
                          j.status === 'committed'
                            ? 'approved'
                            : j.status === 'failed'
                              ? 'rejected'
                              : 'pending'
                        }
                      />
                    </td>
                    <td className="small muted">{j.created_name}</td>
                    <td className="nowrap">
                      {j.status === 'previewed' && (
                        <div className="row" style={{ gap: 6 }}>
                          <button className="btn sm primary" disabled={busy} onClick={() => confirmJob(j)}>
                            {t('im.confirmJobBtn')}
                          </button>
                          <button className="btn sm" disabled={busy} onClick={() => discardJob(j)}>
                            {t('im.discardBtn')}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
