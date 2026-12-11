'use client';
import { useEffect, useState } from 'react';
import { ProductImage } from '@/components/product-image';
import { useData, useSession } from '@/components/session';
import { Simulator } from '@/components/simulator';
import { BranchSelect, Card, Empty, ErrorBox, Loading, NoAccess, PageHead } from '@/components/ui';

/** Pick a batch, move the discount slider, see profit with and without the discount. */
export default function SimulatorPage() {
  const { t, can } = useSession();
  const [branch, setBranch] = useState('');
  const [q, setQ] = useState('');
  const [batch, setBatch] = useState<string | null>(null);
  const branches = useData<any[]>('/branches');
  const { data, error, loading, reload } = useData<any[]>(
    can('batch.view')
      ? `/inventory/batches?within=60${branch ? `&branchId=${branch}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`
      : null,
    [branch, q],
  );
  useEffect(() => {
    const b = new URLSearchParams(window.location.search).get('batch');
    if (b) setBatch(b);
  }, []);
  if (!can('discount.view')) return <NoAccess />;
  const list = (data ?? []).filter(
    (b) => b.days_left > 0 && ['active', 'discounted'].includes(b.status),
  );
  return (
    <>
      <PageHead title={t('sim.title')} sub={t('sim.sub')}>
        <BranchSelect value={branch} onChange={setBranch} branches={branches.data ?? []} />
      </PageHead>
      <div
        className="grid"
        style={{ gridTemplateColumns: 'minmax(260px, 340px) minmax(0, 1fr)', alignItems: 'start' }}
      >
        <Card title={t('sim.pick')}>
          <input
            placeholder={`${t('c.search')}…`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ marginBottom: 10 }}
          />
          {error && <ErrorBox error={error} onRetry={reload} />}
          {loading && !data && <Loading />}
          {data && list.length === 0 && <Empty>{t('sim.none')}</Empty>}
          <div className="plist" style={{ maxHeight: 620, overflowY: 'auto' }}>
            {list.slice(0, 80).map((b) => (
              <div
                key={b.id}
                onClick={() => setBatch(b.id)}
                style={{
                  cursor: 'pointer',
                  background: batch === b.id ? 'var(--surface2)' : undefined,
                  borderRadius: 10,
                  padding: '8px 6px',
                }}
              >
                <ProductImage name={b.full_name} url={null} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="pname">{b.full_name.replace(/^DEMO\s+/, '')}</div>
                  <div className="psub">
                    {b.branch_name} · {b.lot_number} · {b.quantity_on_hand} {t('dash.units')}
                  </div>
                </div>
                <span
                  className={`pill ${b.days_left <= 2 ? 'red' : b.days_left <= 5 ? 'orange' : 'green'}`}
                >
                  {t('dash.daysN', { n: b.days_left })}
                </span>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          {batch ? <Simulator key={batch} batchId={batch} /> : <Empty>{t('sim.pick')}</Empty>}
        </Card>
      </div>
    </>
  );
}
