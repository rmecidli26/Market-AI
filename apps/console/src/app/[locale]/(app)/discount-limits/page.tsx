'use client';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { useData, useSession } from '@/components/session';
import { Badge, Card, ErrorBox, Loading, NoAccess, PageHead, toast } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { confirmDialog } from '@/lib/confirm';

type Row = {
  id: string;
  name: string;
  max_discount_pct: number;
  suggested_pct: number;
  products: number;
  shelf_days: number | null;
  margin_pct: number | null;
  over_limit: number;
};

/**
 * "Endirim limitləri": the highest discount the AI may propose per category. The AI suggests values,
 * the manager can accept them, edit them, step back, and finally save (after a confirmation that lists every change).
 */
export default function DiscountLimitsPage() {
  const { t, can } = useSession();
  const { data, error, loading, reload } = useData<Row[]>('/pricing/limits');
  const [vals, setVals] = useState<Record<string, string>>({});
  const [undo, setUndo] = useState<Record<string, string>[]>([]);
  const [last, setLast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const canEdit = can('ai.configure');

  const saved = useMemo(() => Object.fromEntries((data ?? []).map((r) => [r.id, String(r.max_discount_pct)])), [data]);
  useEffect(() => {
    setVals(saved);
    setUndo([]);
    setLast(null);
  }, [saved]);

  if (!can('discount.view')) return <NoAccess />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;

  const num = (s: string | undefined) => Number(String(s ?? '').replace(',', '.'));
  const valid = (s: string | undefined) => s !== undefined && s !== '' && Number.isFinite(num(s)) && num(s) >= 0 && num(s) <= 90;
  const changed = data.filter((r) => valid(vals[r.id]) && num(vals[r.id]) !== r.max_discount_pct);
  const invalid = data.filter((r) => !valid(vals[r.id]));

  const push = () => setUndo((u) => [...u.slice(-30), vals]);
  const edit = (id: string, v: string) => {
    if (last !== id) push();
    setLast(id);
    setVals({ ...vals, [id]: v });
  };
  const askAi = () => {
    push();
    setLast(null);
    setVals(Object.fromEntries(data.map((r) => [r.id, String(r.suggested_pct)])));
  };
  const back = () => {
    const prev = undo[undo.length - 1];
    if (!prev) return;
    setUndo(undo.slice(0, -1));
    setLast(null);
    setVals(prev);
  };
  const discard = () => {
    setVals(saved);
    setUndo([]);
    setLast(null);
  };
  const save = async () => {
    if (!changed.length || invalid.length) return;
    const ok = await confirmDialog({
      title: t('dl.confirmTitle', { n: changed.length }),
      lines: [
        ...changed.slice(0, 25).map((r) => `${r.name}: ${r.max_discount_pct}% → ${num(vals[r.id])}%`),
        ...(changed.length > 25 ? [`… +${changed.length - 25}`] : []),
        t('dl.confirmNote'),
      ],
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await api<{ changed: number; cappedProposals: number; runningAbove: number }>('/pricing/limits', {
        method: 'PUT',
        body: { items: changed.map((x) => ({ id: x.id, maxDiscountPct: num(vals[x.id]) })) },
      });
      toast(t('dl.saved', { n: r.changed, p: r.cappedProposals }));
      if (r.runningAbove > 0) toast(t('dl.runningAbove', { n: r.runningAbove }));
      await reload();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  const shown = data.filter((r) => !q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <PageHead title={t('dl.title')} sub={t('dl.sub')}>
        {canEdit && (
          <>
            <button className="btn" onClick={askAi} disabled={busy}>
              <Icon name="brain" size={16} /> {t('dl.ai')}
            </button>
            <button className="btn" onClick={back} disabled={busy || undo.length === 0}>
              ↶ {t('dl.back')}
            </button>
            <button className="btn" onClick={discard} disabled={busy || changed.length === 0}>
              {t('dl.discard')}
            </button>
            <button className="btn primary" onClick={save} disabled={busy || changed.length === 0 || invalid.length > 0}>
              {busy ? <span className="spin" /> : <Icon name="check" size={16} />} {t('c.save')}
              {changed.length > 0 && ` (${changed.length})`}
            </button>
          </>
        )}
      </PageHead>
      <div className="stack">
        <div className="notice small">{t('dl.how')}</div>
        {invalid.length > 0 && <div className="notice bad small">{t('dl.invalid')}</div>}
        <Card>
          <div className="stack">
            <input placeholder={t('c.search')} value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('dl.category')}</th>
                    <th className="num">{t('dl.products')}</th>
                    <th className="num">{t('dl.shelf')}</th>
                    <th className="num">{t('dl.margin')}</th>
                    <th className="num">{t('dl.current')}</th>
                    <th className="num">{t('dl.suggested')}</th>
                    <th>{t('dl.new')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const dirty = valid(vals[r.id]) && num(vals[r.id]) !== r.max_discount_pct;
                    return (
                      <tr key={r.id}>
                        <td>
                          <b>{r.name}</b>
                          {r.over_limit > 0 && (
                            <div className="small faint">{t('dl.overLimit', { n: r.over_limit })}</div>
                          )}
                        </td>
                        <td className="num">{r.products}</td>
                        <td className="num">{r.shelf_days ?? '—'}</td>
                        <td className="num">{r.margin_pct == null ? '—' : `${r.margin_pct}%`}</td>
                        <td className="num">{r.max_discount_pct}%</td>
                        <td className="num">
                          <Badge kind={r.suggested_pct === r.max_discount_pct ? '' : 'info'}>{r.suggested_pct}%</Badge>
                        </td>
                        <td style={{ width: 130 }}>
                          <input
                            type="number"
                            min="0"
                            max="90"
                            disabled={!canEdit || busy}
                            value={vals[r.id] ?? ''}
                            onChange={(e) => edit(r.id, e.target.value)}
                            style={dirty ? { borderColor: 'var(--gold)' } : undefined}
                            aria-label={r.name}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
