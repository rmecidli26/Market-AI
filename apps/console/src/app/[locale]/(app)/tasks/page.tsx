'use client';
import { BatchTable } from '@/components/batch-table';
import { useData, useSession } from '@/components/session';
import { Badge, Card, Empty, Loading, PageHead } from '@/components/ui';
import { formatDate } from '@/lib/i18n';

/** Home page for branch employees: what to do on the shop floor today. */
export default function Tasks() {
  const { t, me, href, can } = useSession();
  const batches = useData<any[]>('/inventory/batches?within=5');
  const transfers = useData<any[]>(
    can('transfer.view') || can('transfer.receive') ? '/transfers' : null,
  );
  const rows = batches.data ?? [];
  const critical = rows.filter((b) => b.days_left <= 2 && b.days_left > 0);
  const labels = rows.filter((b) => b.proposal_status === 'approved');
  const incoming = (transfers.data ?? []).filter(
    (x) => x.status === 'in_transit' && x.to_branch_id === me.branchId,
  );
  const outgoing = (transfers.data ?? []).filter(
    (x) => x.status === 'approved' && x.from_branch_id === me.branchId,
  );
  return (
    <>
      <PageHead title={t('tk.title')} sub={me.branchName ?? undefined} />
      {batches.loading && !batches.data ? (
        <Loading />
      ) : (
        <div className="grid">
          <Card title={t('tk.discounted')} sub={`${labels.length}`}>
            {labels.length === 0 ? (
              <Empty />
            ) : (
              <BatchTable rows={labels} onChanged={batches.reload} compact />
            )}
          </Card>
          <Card title={t('tk.critical')} sub={`${critical.length}`}>
            {critical.length === 0 ? (
              <Empty />
            ) : (
              <BatchTable rows={critical} onChanged={batches.reload} compact />
            )}
          </Card>
          <div className="grid g2">
            <Card title={t('tk.incoming')}>
              {incoming.length === 0 ? (
                <Empty />
              ) : (
                incoming.map((x) => (
                  <div key={x.id} className="row" style={{ justifyContent: 'space-between' }}>
                    <span>
                      {x.full_name} × <b>{x.quantity}</b>{' '}
                      <span className="faint">({x.from_name})</span>
                    </span>
                    <a className="btn sm" href={href('/transfers')}>
                      {t('t.receive')}
                    </a>
                  </div>
                ))
              )}
            </Card>
            <Card title={t('tk.outgoing')}>
              {outgoing.length === 0 ? (
                <Empty />
              ) : (
                outgoing.map((x) => (
                  <div key={x.id} className="row" style={{ justifyContent: 'space-between' }}>
                    <span>
                      {x.full_name} × <b>{x.quantity}</b> → {x.to_name}{' '}
                      <Badge>{formatDate(x.expires_on)}</Badge>
                    </span>
                    <a className="btn sm" href={href('/transfers')}>
                      {t('t.dispatch')}
                    </a>
                  </div>
                ))
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
