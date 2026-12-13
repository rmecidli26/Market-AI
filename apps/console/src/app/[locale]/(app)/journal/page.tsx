'use client';
import { useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { Book, buildPages, PrintSheets, type JItem } from '@/components/journal';
import { useData, useSession } from '@/components/session';
import { BranchSelect, Card, ErrorBox, Loading, NoAccess, PageHead, toast } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { formatDate } from '@/lib/i18n';

/** Journal opens by itself once this many products are on offer (fewer: it can still be made on request). */
const MIN_ITEMS = 30;

export default function Journal() {
  const { t, can, me } = useSession();
  const [branch, setBranch] = useState('');
  const [onlyApproved, setOnlyApproved] = useState(false);
  const [force, setForce] = useState(false);
  const [running, setRunning] = useState(false);
  const branches = useData<any[]>('/branches');
  const q = branch ? `&branchId=${branch}` : '';
  const proposed = useData<JItem[]>(can('discount.view') ? `/ai/proposals?status=proposed${q}` : null, [branch]);
  const approved = useData<JItem[]>(can('discount.view') ? `/ai/proposals?status=approved${q}` : null, [branch]);
  const holiday = useData<{ holiday: { name: string; phase: 'before' | 'during'; daysTo: number } | null }>(can('discount.view') ? '/ai/holiday' : null);
  const items = useMemoItems(proposed.data, approved.data, onlyApproved);
  const ready = items.length >= MIN_ITEMS || force;
  const hol = holiday.data?.holiday ?? null;
  const meta = {
    store: branch ? (branches.data?.find((b) => b.id === branch)?.name ?? '') : (me.branchName ?? me.companyName ?? 'Market AI'),
    date: formatDate(new Date()),
    count: items.length,
    holiday: hol?.name ?? null,
  };
  const pages = useMemo(() => buildPages(items), [items]);
  if (!can('discount.view')) return <NoAccess />;
  const loading = (proposed.loading && !proposed.data) || (approved.loading && !approved.data);
  const error = proposed.error || approved.error;

  const run = async () => {
    setRunning(true);
    try {
      const r = await api('/ai/run', { body: branch ? { branchId: branch } : {} });
      toast(t('a.ran', { a: r.analysed, p: r.proposed, m: r.monitored }) + (r.failed ? ` · ${r.failed} ⚠ ${r.firstError ?? ''}` : ''), !!r.failed);
      proposed.reload();
      approved.reload();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <PageHead title={t('j.title')}>
        <BranchSelect value={branch} onChange={setBranch} branches={branches.data ?? []} />
        <button className="btn" onClick={run} disabled={running}>
          {running ? <span className="spin" /> : <Icon name="brain" size={16} />} {t('j.runAi')}
        </button>
        {ready && items.length > 0 && (
          <button className="btn primary" onClick={() => window.print()}>
            <Icon name="download" size={16} /> {t('j.pdf')}
          </button>
        )}
      </PageHead>
      <div className="chart-note" style={{ margin: '-4px 0 12px' }}>{t('j.hint')}</div>
      {error && <ErrorBox error={error} onRetry={() => (proposed.reload(), approved.reload())} />}
      {loading && <Loading />}
      {hol && (
        <div className="notice ok" style={{ marginBottom: 12 }}>
          🎉 {hol.phase === 'during' ? t('j.holidayDuring', { name: hol.name }) : t('j.holidayBefore', { name: hol.name, d: hol.daysTo })}
        </div>
      )}
      <label className="row small" style={{ marginBottom: 12, gap: 8, cursor: 'pointer' }}>
        <input type="checkbox" checked={onlyApproved} onChange={(e) => setOnlyApproved(e.target.checked)} style={{ width: 'auto' }} />
        {t('j.onlyApproved')}
      </label>
      {!loading && !ready && (
        <Card title={t('j.notReadyTitle', { n: items.length, min: MIN_ITEMS })}>
          <div className="bar" style={{ marginBottom: 12 }}>
            <span style={{ width: `${Math.min(100, (items.length / MIN_ITEMS) * 100)}%` }} />
          </div>
          <p className="muted" style={{ marginTop: 0 }}>{t('j.notReady', { min: MIN_ITEMS })}</p>
          <div className="row">
            <button className="btn" onClick={run} disabled={running}>
              <Icon name="brain" size={16} /> {t('j.runAi')}
            </button>
            {items.length > 0 && (
              <button className="btn primary" onClick={() => setForce(true)}>
                {t('j.force')}
              </button>
            )}
          </div>
        </Card>
      )}
      {!loading && ready && items.length === 0 && <div className="empty">{t('j.empty')}</div>}
      {!loading && ready && items.length > 0 && (
        <>
          <div className="notice ok small" style={{ marginBottom: 8 }}>{t('j.ready', { n: items.length })}</div>
          <Book pages={pages} meta={meta} />
          <div className="chart-note" style={{ textAlign: 'center' }}>{t('j.pdfHint')}</div>
          <PrintSheets pages={pages} meta={meta} />
        </>
      )}
    </>
  );
}

/** Pending and approved offers that are still sellable, one per product (the deepest discount), grouped by category. */
function useMemoItems(proposed: JItem[] | null, approved: JItem[] | null, onlyApproved: boolean): JItem[] {
  return useMemo(() => {
    const all = [...(onlyApproved ? [] : (proposed ?? [])), ...(approved ?? [])].filter((p) => p.days_left > 0 && p.discount_pct > 0);
    const best = new Map<string, JItem>();
    for (const p of all) {
      const cur = best.get(p.variant_id);
      if (!cur || p.discount_pct > cur.discount_pct) best.set(p.variant_id, p);
    }
    return [...best.values()].sort(
      (a, b) => String(a.group_name ?? '').localeCompare(String(b.group_name ?? '')) || b.discount_pct - a.discount_pct,
    );
  }, [proposed, approved, onlyApproved]);
}
