'use client';
import { useState } from 'react';
import { useData, useSession } from '@/components/session';
import {
  Badge,
  Card,
  Empty,
  ErrorBox,
  Loading,
  PageHead,
  StatusBadge,
  toast,
} from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { formatDate, formatDateTime, type TKey } from '@/lib/i18n';

const PERM: Record<string, string> = {
  stock_removal: 'inventory.approve_removal',
  transfer: 'transfer.approve',
  campaign: 'campaign.approve',
  discount: 'discount.approve',
  below_cost_price: 'price.approve_below_cost',
};

export default function Approvals() {
  const { t, can, me, href } = useSession();
  const [status, setStatus] = useState('pending');
  const { data, error, loading, reload } = useData<any[]>(
    `/approvals${status ? `?status=${status}` : ''}`,
    [status],
  );
  const [notes, setNotes] = useState<Record<string, string>>({});
  const decide = async (a: any, decision: 'approved' | 'rejected') => {
    try {
      await api(`/approvals/${a.id}/decision`, { body: { decision, note: notes[a.id] || null } });
      toast(t('c.done'));
      reload();
    } catch (e) {
      toast(errorText(e), true);
    }
  };
  return (
    <>
      <PageHead title={t('ap.title')}>
        <div className="tabs">
          {['pending', 'approved', 'rejected', ''].map((s) => (
            <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>
              {s ? t(`s.${s}` as TKey) : t('c.all')}
            </button>
          ))}
        </div>
      </PageHead>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && data.length === 0 && (
        <Card>
          <Empty />
        </Card>
      )}
      <div className="stack">
        {data?.map((a) => {
          const p = a.payload ?? {};
          const factors = a.risk_factors?.factors ?? [];
          const own = a.requested_by === me.id;
          const page =
            a.kind === 'transfer' ? '/transfers' : a.kind === 'campaign' ? '/campaigns' : null;
          return (
            <Card
              key={a.id}
              title={
                <span className="row">
                  <Badge kind={a.kind === 'stock_removal' ? 'high' : 'info'}>
                    {t(`ap.${a.kind}` as TKey)}
                  </Badge>{' '}
                  {p.product}
                </span>
              }
              sub={`${a.branch_name ?? ''} · ${formatDateTime(a.created_at)} · ${t('ap.requestedBy')}: ${a.requested_name ?? '—'} (${a.requested_code ?? ''})`}
              actions={<StatusBadge value={a.status} />}
            >
              <div className="grid g2">
                <dl className="kv">
                  {a.kind === 'stock_removal' && (
                    <>
                      <dt>{t('c.quantity')}</dt>
                      <dd>
                        <b>{-p.delta}</b> ({p.quantityBefore} → {p.quantityAfter})
                      </dd>
                      <dt>{t('c.lot')}</dt>
                      <dd className="mono">
                        {p.lot} · {p.barcode ?? ''}
                      </dd>
                      <dt>{t('c.expires')}</dt>
                      <dd>{formatDate(p.expiresOn)}</dd>
                      <dt>{t('c.reason')}</dt>
                      <dd>
                        {p.reasonCode ? t(`r.${p.reasonCode}` as TKey) : '—'} {p.note ?? ''}
                      </dd>
                    </>
                  )}
                  {a.kind === 'transfer' && (
                    <>
                      <dt>{t('c.quantity')}</dt>
                      <dd>{p.quantity}</dd>
                      <dt>{t('c.to')}</dt>
                      <dd>{p.to}</dd>
                    </>
                  )}
                  {a.kind === 'campaign' && (
                    <>
                      <dt>{t('k.items')}</dt>
                      <dd>{p.items}</dd>
                    </>
                  )}
                  {a.decided_name && (
                    <>
                      <dt>{t('ap.decidedBy')}</dt>
                      <dd>
                        {a.decided_name} {a.decision_note ? `· ${a.decision_note}` : ''}
                      </dd>
                    </>
                  )}
                </dl>
                {a.risk_score !== null && (
                  <div>
                    <div className="row" style={{ marginBottom: 6 }}>
                      {t('i.risk')}:{' '}
                      <Badge
                        kind={
                          a.risk_score >= 80 ? 'critical' : a.risk_score >= 50 ? 'high' : 'medium'
                        }
                      >
                        {a.risk_score}/100
                      </Badge>
                      {a.risk_factors?.hardRule && (
                        <Badge kind="critical">{a.risk_factors.hardRule}</Badge>
                      )}
                    </div>
                    {factors.map((f: any) => (
                      <div
                        key={f.key}
                        className="row small"
                        style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}
                      >
                        <span className="muted">{f.detail}</span>
                        <b className="nowrap">
                          {f.points}/{f.max}
                        </b>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {a.status === 'pending' && (
                <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
                  {page ? (
                    <a className="btn" href={href(page)}>
                      {t('ap.openPage')}
                    </a>
                  ) : can(PERM[a.kind]) && !own ? (
                    <>
                      <input
                        placeholder={t('c.note')}
                        value={notes[a.id] ?? ''}
                        onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })}
                        style={{ width: 260 }}
                      />
                      <button className="btn danger" onClick={() => decide(a, 'rejected')}>
                        {t('c.reject')}
                      </button>
                      <button className="btn ok" onClick={() => decide(a, 'approved')}>
                        {t('c.approve')}
                      </button>
                    </>
                  ) : (
                    <span className="small faint">{t('s.pending')}</span>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}
