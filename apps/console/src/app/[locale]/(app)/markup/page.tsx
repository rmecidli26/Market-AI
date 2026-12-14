'use client';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { useData, useSession } from '@/components/session';
import { Badge, Card, ErrorBox, Field, Loading, NoAccess, PageHead, toast } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { confirmDialog } from '@/lib/confirm';
import { azn } from '@/lib/i18n';

/**
 * "Qiymət artımı": newly received products that still have a long shelf life get a price of cost + a percentage.
 * The AI says which products should get it; anything with 1-2 months (or less) left is never raised.
 */
export default function MarkupPage() {
  const { t, can } = useSession();
  const [pct, setPct] = useState('');
  const [minDays, setMinDays] = useState('');
  const [pctNow, setPctNow] = useState<string>('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const canEdit = can('catalog.edit');

  // The list follows the typed percentage (a short pause after typing).
  useEffect(() => {
    const id = setTimeout(() => setPctNow(pct), 350);
    return () => clearTimeout(id);
  }, [pct]);
  const { data, error, loading, reload } = useData<any>(`/pricing/markup${pctNow !== '' ? `?pct=${encodeURIComponent(pctNow)}` : ''}`, [pctNow]);

  useEffect(() => {
    if (data && pct === '') {
      setPct(String(data.savedPct));
      setMinDays(String(data.minDays));
    }
  }, [data, pct]);
  // Pre-select what the AI recommends whenever the list changes.
  useEffect(() => {
    if (data) setPicked(new Set((data.items as any[]).filter((i) => i.ai === 'yes').map((i) => i.id)));
  }, [data]);

  const items: any[] = useMemo(() => data?.items ?? [], [data]);
  if (!can('discount.view')) return <NoAccess />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;

  const pctNum = Number(String(pct).replace(',', '.'));
  const daysNum = Number(minDays);
  const okPct = pct !== '' && Number.isFinite(pctNum) && pctNum >= 0 && pctNum <= 300;
  const okDays = Number.isInteger(daysNum) && daysNum >= 7 && daysNum <= 365;
  const settingsChanged = okPct && okDays && (pctNum !== data.savedPct || daysNum !== data.minDays);

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const saveSettings = async () => {
    if (!okPct || !okDays) return;
    const ok = await confirmDialog({
      title: t('mk.confirmSettings'),
      lines: [`${t('mk.pct')}: ${data.savedPct}% → ${pctNum}%`, `${t('mk.minDays')}: ${data.minDays} → ${daysNum}`],
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api('/pricing/markup/settings', { method: 'PUT', body: { pct: pctNum, minDays: daysNum } });
      toast(t('c.saved'));
      await reload();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    const chosen = items.filter((i) => picked.has(i.id));
    if (!chosen.length || !okPct) return;
    const ok = await confirmDialog({
      title: t('mk.confirmApply', { n: chosen.length, p: pctNum }),
      lines: [
        ...chosen.slice(0, 20).map((i) => `${i.full_name}: ${azn(i.price)} → ${azn(i.new_price)}`),
        ...(chosen.length > 20 ? [`… +${chosen.length - 20}`] : []),
      ],
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await api<{ applied: number; skipped: any[] }>('/pricing/markup/apply', {
        body: { pct: pctNum, variantIds: chosen.map((i) => i.id) },
      });
      toast(t('mk.applied', { n: r.applied }));
      if (r.skipped.length) toast(t('mk.skipped', { n: r.skipped.length }), true);
      await reload();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  const aiBadge = (a: string) =>
    a === 'yes' ? <Badge kind="ok">{t('mk.aiYes')}</Badge> : a === 'no' ? <Badge kind="warn">{t('mk.aiNo')}</Badge> : <Badge>{t('mk.aiUnknown')}</Badge>;

  return (
    <>
      <PageHead title={t('mk.title')} sub={t('mk.sub')} />
      <div className="stack">
        <Card title={t('mk.settings')}>
          <div className="stack">
            <div className="form-grid">
              <Field label={t('mk.pct')} hint={t('mk.pctHint')}>
                <input type="number" min="0" max="300" step="0.5" value={pct} disabled={!canEdit || busy} onChange={(e) => setPct(e.target.value)} />
              </Field>
              <Field label={t('mk.minDays')} hint={t('mk.minDaysHint')}>
                <input type="number" min="7" max="365" value={minDays} disabled={!canEdit || busy} onChange={(e) => setMinDays(e.target.value)} />
              </Field>
            </div>
            {canEdit && (
              <div className="row">
                <button className="btn" onClick={saveSettings} disabled={busy || !settingsChanged}>
                  <Icon name="check" size={16} /> {t('c.save')}
                </button>
              </div>
            )}
            <div className="notice small">{t('mk.rule', { d: data.minDays })}</div>
          </div>
        </Card>
        <Card title={t('mk.list')}>
          <div className="stack">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div className="small muted">
                {t('mk.counts', { a: items.length, c: data.tooClose, h: data.alreadyHigh })}
              </div>
              {canEdit && (
                <button className="btn primary" onClick={apply} disabled={busy || picked.size === 0 || !okPct}>
                  {busy ? <span className="spin" /> : <Icon name="trend" size={16} />} {t('mk.apply')} ({picked.size})
                </button>
              )}
            </div>
            {items.length === 0 ? (
              <div className="empty">{t('mk.empty')}</div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th />
                      <th>{t('mk.product')}</th>
                      <th className="num">{t('mk.cost')}</th>
                      <th className="num">{t('mk.price')}</th>
                      <th className="num">{t('mk.newPrice')}</th>
                      <th className="num">{t('mk.daysLeft')}</th>
                      <th className="num">{t('mk.sales')}</th>
                      <th>{t('mk.ai')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => (
                      <tr key={i.id}>
                        <td>
                          <input type="checkbox" disabled={!canEdit} checked={picked.has(i.id)} onChange={() => toggle(i.id)} aria-label={i.full_name} />
                        </td>
                        <td>
                          <b>{String(i.full_name).replace(/^DEMO\s+/, '')}</b>
                          <div className="small faint">{i.category}</div>
                        </td>
                        <td className="num">{azn(i.cost)}</td>
                        <td className="num">{azn(i.price)}</td>
                        <td className="num">
                          <b>{azn(i.new_price)}</b> <span className="small up">+{i.rise_pct}%</span>
                        </td>
                        <td className="num">{i.days_left}</td>
                        <td className="num">{i.daily_sales}/{t('mk.perDay')}</td>
                        <td>{aiBadge(i.ai)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
