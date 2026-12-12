'use client';
import { useState } from 'react';
import { BatchTable } from '@/components/batch-table';
import { useData, useSession } from '@/components/session';
import { Badge, BranchSelect, Card, ErrorBox, Loading, PageHead } from '@/components/ui';
import { azn, formatDate, type TKey } from '@/lib/i18n';

const LANES = ['critical', 'high', 'medium', 'low'] as const;

export default function Expiry() {
  const { t } = useSession();
  const [branch, setBranch] = useState('');
  const [view, setView] = useState<'board' | 'table'>('board');
  const branches = useData<any[]>('/branches');
  const { data, error, loading, reload } = useData<any[]>(
    `/inventory/batches?within=21${branch ? `&branchId=${branch}` : ''}`,
    [branch],
  );
  const expired = useData<any[]>(
    `/inventory/batches?status=expired${branch ? `&branchId=${branch}` : ''}`,
    [branch],
  );
  const sellable = (data ?? []).filter(
    (b) => ['active', 'discounted', 'blocked'].includes(b.status) && b.days_left > 0,
  );
  return (
    <>
      <PageHead title={t('e.title')} sub={t('e.hint')}>
        <div className="tabs">
          <button className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>
            {t('e.board')}
          </button>
          <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>
            {t('e.list')}
          </button>
        </div>
        <BranchSelect value={branch} onChange={setBranch} branches={branches.data ?? []} />
      </PageHead>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && view === 'board' && (
        <div className="grid g4">
          {LANES.map((lane) => {
            const items = sellable.filter((b) => b.urgency === lane);
            return (
              <Card
                key={lane}
                title={<Badge kind={lane}>{t(`u.${lane}` as TKey)}</Badge>}
                sub={`${items.length} · ${items.reduce((a, b) => a + b.quantity_on_hand, 0)} ${t('c.units')}`}
              >
                <div className="stack">
                  {items.slice(0, 40).map((b) => (
                    <div key={b.id} className="card" style={{ padding: 10, boxShadow: 'none' }}>
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <b className="small">{b.full_name.replace(/^DEMO\s+/, '')}</b>
                        {b.discount_pct ? (
                          <Badge kind={b.proposal_status === 'approved' ? 'accent' : 'info'}>
                            −{b.discount_pct}%
                          </Badge>
                        ) : null}
                      </div>
                      <div className="small muted">
                        {b.branch_name} · {b.lot_number}
                      </div>
                      <div className="row small" style={{ justifyContent: 'space-between' }}>
                        <span>
                          {formatDate(b.expires_on)} · {b.days_left} {t('c.days')}
                        </span>
                        <span>
                          {b.quantity_on_hand} × {azn(b.selling_price)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {data && view === 'table' && (
        <Card>
          <BatchTable rows={sellable} onChanged={reload} />
        </Card>
      )}
      {expired.data && expired.data.filter((b) => b.quantity_on_hand > 0).length > 0 && (
        <Card
          title={<Badge kind="expired">{t('u.expired')}</Badge>}
          sub={t('d.expiredWaiting')}
          className=""
        >
          <BatchTable
            rows={expired.data.filter((b) => b.quantity_on_hand > 0)}
            onChanged={() => (expired.reload(), reload())}
            compact
          />
        </Card>
      )}
    </>
  );
}
