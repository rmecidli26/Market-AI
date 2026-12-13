'use client';
import { useState } from 'react';
import { api, errorText } from '@/lib/api';
import { azn, formatDate, type TKey } from '@/lib/i18n';
import { useSession } from './session';
import { Badge, Field, Modal, toast } from './ui';

/** Explains an AI proposal: inputs, memberships, fired rules, forecast, prices evaluated, transfer option. */
export function Explain({
  p,
  onClose,
  onChanged,
}: {
  p: any;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t, can } = useSession();
  const x = p.explanation ?? {};
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      toast(t('c.done'));
      onChanged();
      onClose();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };
  const label: Record<string, TKey> = {
    urgency: 'a.urgency',
    pressure: 'a.pressure',
    velocity: 'a.velocity',
    demand: 'a.demand',
    margin: 'a.marginIn',
    holiday: 'a.holiday',
  };
  return (
    <Modal title={`${p.full_name} · ${p.lot_number}`} onClose={onClose} wide>
      <div className="stack">
        <div className="grid g4">
          <div className="card">
            <div className="muted small">{t('a.discount')}</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--accent2)' }}>
              −{p.discount_pct}%
            </div>
            <div className="small">
              {azn(p.current_price)} → <b>{azn(p.proposed_price)}</b>
            </div>
          </div>
          <div className="card">
            <div className="muted small">{t('a.expProfit')}</div>
            <div style={{ fontSize: 20, fontWeight: 700 }}>{azn(p.expected_profit)}</div>
            <div className="small faint">
              {t('a.baseline')}: {azn(p.baseline_profit)}
            </div>
          </div>
          <div className="card">
            <div className="muted small">
              {t('a.sold')} / {t('a.unsold')}
            </div>
            <div style={{ fontSize: 20, fontWeight: 700 }}>
              {p.expected_units} / {p.expected_unsold}
            </div>
            <div className="small faint">
              {t('i.onHand')}: {p.quantity_on_hand}
            </div>
          </div>
          <div className="card">
            <div className="muted small">{t('a.confidence')}</div>
            <div>
              <Badge
                kind={
                  p.confidence === 'high' ? 'ok' : p.confidence === 'medium' ? 'medium' : 'high'
                }
              >
                {t(`u.${p.confidence}` as TKey)}
              </Badge>
            </div>
            <div className="small faint">
              {x.forecast?.historyDays ?? 0} {t('c.days')} · {x.forecast?.method}
            </div>
          </div>
        </div>
        {p.below_cost && <div className="notice warn">{t('a.belowCost')}</div>}
        <div className="grid g2">
          <div className="card">
            <h3 style={{ marginBottom: 8 }}>{t('a.why')}</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {(x.reasons ?? []).map((r: string) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <h3 style={{ margin: '14px 0 8px' }}>{t('a.rules')}</h3>
            {(x.firedRules ?? []).map((r: any) => (
              <div key={r.id} className="row" style={{ justifyContent: 'space-between' }}>
                <span>
                  <Badge kind="accent">{r.id}</Badge> <span className="small">{r.note}</span>
                </span>
                <div className="bar" style={{ width: 90 }}>
                  <span style={{ width: `${r.strength * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 8 }}>{t('a.inputs')}</h3>
            <table>
              <tbody>
                {Object.entries(x.inputs ?? {}).map(([k, v]) => {
                  const m = x.memberships?.[k] ?? {};
                  const top = Object.entries(m as Record<string, number>).sort(
                    (a, b) => b[1] - a[1],
                  )[0];
                  return (
                    <tr key={k}>
                      <td>{t(label[k] ?? 'a.inputs')}</td>
                      <td className="right">
                        <b>{String(v)}</b>
                      </td>
                      <td className="small muted">{top ? `${top[0]} (${top[1]})` : ''}</td>
                    </tr>
                  );
                })}
                <tr>
                  <td>{t('a.forecast')}</td>
                  <td className="right">
                    <b>{x.forecast?.demandForBatch}</b>
                  </td>
                  <td className="small muted">
                    {x.forecast?.low}–{x.forecast?.high} · {x.forecast?.perDay}/{t('c.days')}
                  </td>
                </tr>
                <tr>
                  <td>{t('a.elasticity')}</td>
                  <td className="right">
                    <b>{x.elasticity?.value}</b>
                  </td>
                  <td className="small muted">
                    {x.elasticity?.estimated ? t('a.estimated') : t('a.assumed')}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>{t('a.candidates')}</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('a.discount')}</th>
                  <th className="right">{t('c.price')}</th>
                  <th className="right">{t('a.sold')}</th>
                  <th className="right">{t('a.unsold')}</th>
                  <th className="right">{t('a.expProfit')}</th>
                </tr>
              </thead>
              <tbody>
                {[x.optimiser?.baseline, ...(x.optimiser?.candidates ?? [])]
                  .filter(Boolean)
                  .map((c: any) => (
                    <tr
                      key={c.discountPct}
                      style={
                        c.discountPct === p.discount_pct
                          ? { background: 'color-mix(in srgb, var(--accent) 14%, transparent)' }
                          : undefined
                      }
                    >
                      <td>{c.discountPct === 0 ? t('a.baseline') : `−${c.discountPct}%`}</td>
                      <td className="right">{azn(c.price)}</td>
                      <td className="right">{c.expectedUnits}</td>
                      <td className="right">{c.expectedUnsold}</td>
                      <td className={`right ${c.profit < 0 ? 'down' : ''}`}>{azn(c.profit)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
        {x.transfer && (
          <div className="notice row" style={{ justifyContent: 'space-between' }}>
            <span>
              <b>{t('a.transfer')}:</b> {x.transfer.branchName} · {x.transfer.quantity}{' '}
              {t('c.units')} · {azn(x.transfer.expectedGain)}
            </span>
            {can('transfer.request') && (
              <button
                className="btn sm"
                disabled={busy}
                onClick={() =>
                  act(() =>
                    api('/transfers', {
                      body: {
                        batchId: p.batch_id,
                        toBranchId: x.transfer.branchId,
                        quantity: x.transfer.quantity,
                        reason: 'AI',
                        source: 'ai',
                        expectedGain: x.transfer.expectedGain,
                        transportCost: x.transfer.transportCostAssumed,
                      },
                    }),
                  )
                }
              >
                {t('a.createTransfer')}
              </button>
            )}
          </div>
        )}
        <div className="small faint">
          {t('a.version')}: {x.engine} · {t('c.expires')}: {formatDate(p.expires_on)}
        </div>
        {p.status === 'proposed' && can('discount.approve') && (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Field label={t('c.note')}>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                style={{ width: 280 }}
              />
            </Field>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() =>
                act(() =>
                  api(`/ai/proposals/${p.id}/decision`, {
                    body: { decision: 'rejected', note: note || null },
                  }),
                )
              }
            >
              {t('c.reject')}
            </button>
            <button
              className="btn ok"
              disabled={busy}
              onClick={() =>
                act(() =>
                  api(`/ai/proposals/${p.id}/decision`, {
                    body: { decision: 'approved', note: note || null },
                  }),
                )
              }
            >
              {t('c.approve')}
            </button>
          </div>
        )}
        {p.status === 'approved' && can('discount.approve') && (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button
              className="btn"
              disabled={busy}
              onClick={() => act(() => api(`/ai/proposals/${p.id}/end`, { body: {} }))}
            >
              {t('a.end')}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
