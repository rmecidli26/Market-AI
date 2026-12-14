'use client';
import { useState } from 'react';
import { BatchTable } from '@/components/batch-table';
import { Icon } from '@/components/icons';
import { useData, useSession } from '@/components/session';
import { ReceiveForm } from '@/components/stock-forms';
import { BranchSelect, Can, Card, Empty, ErrorBox, Loading, PageHead, toast } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { confirmDialog } from '@/lib/confirm';
import { formatDateTime, type TKey } from '@/lib/i18n';

export default function Inventory() {
  const { t, can } = useSession();
  const [tab, setTab] = useState<'batches' | 'history'>('batches');
  const [branch, setBranch] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [receive, setReceive] = useState(false);
  const [busy, setBusy] = useState(false);
  const branches = useData<any[]>('/branches');
  const params = new URLSearchParams({
    ...(branch && { branchId: branch }),
    ...(status && { status }),
    ...(query && { q: query }),
  });
  const batches = useData<any[]>(tab === 'batches' ? `/inventory/batches?${params}` : null, [
    branch,
    status,
    query,
    tab,
  ]);
  const history = useData<any[]>(
    tab === 'history' && can('inventory.view')
      ? `/inventory/movements?${branch ? `branchId=${branch}` : ''}`
      : null,
    [branch, tab],
  );
  const expiredLeft = status === 'expired' ? (batches.data ?? []).filter((b) => b.quantity_on_hand > 0) : [];
  const blockAll = async () => {
    const n = expiredLeft.length;
    const u = expiredLeft.reduce((sum, b) => sum + Number(b.quantity_on_hand), 0);
    if (!n || !(await confirmDialog({ title: t('i.blockAllConfirm', { n, u }), danger: true }))) return;
    setBusy(true);
    try {
      const r = await api('/inventory/expired/write-off', { body: branch ? { branchId: branch } : {} });
      toast(t('i.blockAllDone', { n: r.batches, u: r.units }));
      batches.reload();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHead title={t('i.title')} sub="FEFO">
        {status === 'expired' && expiredLeft.length > 0 && can('inventory.write_off') && can('inventory.approve_removal') && (
          <button className="btn danger" onClick={blockAll} disabled={busy}>
            {busy ? <span className="spin" /> : <Icon name="x" size={16} />} {t('i.blockAll')} ({expiredLeft.length})
          </button>
        )}
        <Can perm="batch.edit">
          <button className="btn primary" onClick={() => setReceive(true)}>
            <Icon name="plus" size={16} /> {t('i.receive')}
          </button>
        </Can>
      </PageHead>
      <Card>
        <div className="row" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
          <div className="tabs">
            <button className={tab === 'batches' ? 'on' : ''} onClick={() => setTab('batches')}>
              {t('p.batches')}
            </button>
            {can('inventory.view') && (
              <button className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>
                {t('i.history')}
              </button>
            )}
          </div>
          <form className="row" onSubmit={(e) => (e.preventDefault(), setQuery(q))}>
            {tab === 'batches' && (
              <>
                <input
                  style={{ width: 240 }}
                  placeholder={t('p.searchHint')}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  style={{ width: 'auto' }}
                >
                  <option value="">
                    {t('c.status')}: {t('c.all')}
                  </option>
                  {['active', 'discounted', 'blocked', 'expired', 'depleted', 'written_off'].map(
                    (s) => (
                      <option key={s} value={s}>
                        {t(`s.${s}` as TKey)}
                      </option>
                    ),
                  )}
                </select>
              </>
            )}
            <BranchSelect value={branch} onChange={setBranch} branches={branches.data ?? []} />
          </form>
        </div>
        {tab === 'batches' && (
          <>
            {batches.error && <ErrorBox error={batches.error} onRetry={batches.reload} />}
            {batches.loading && !batches.data ? (
              <Loading />
            ) : (
              batches.data && <BatchTable rows={batches.data} onChanged={batches.reload} />
            )}
          </>
        )}
        {tab === 'history' && (
          <>
            {history.error && <ErrorBox error={history.error} />}
            {history.loading && !history.data && <Loading />}
            {history.data && history.data.length === 0 && <Empty />}
            {history.data && history.data.length > 0 && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('c.date')}</th>
                      <th>{t('sec.action')}</th>
                      <th>{t('c.product')}</th>
                      <th>{t('c.lot')}</th>
                      <th className="right">{t('c.quantity')}</th>
                      <th className="right">{t('i.onHand')}</th>
                      <th>{t('c.reason')}</th>
                      <th>{t('sec.actor')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.data.map((m) => (
                      <tr key={m.id}>
                        <td className="nowrap small">{formatDateTime(m.created_at)}</td>
                        <td>{t(`mv.${m.movement_type}` as TKey)}</td>
                        <td>{m.full_name}</td>
                        <td className="mono">{m.lot_number}</td>
                        <td className={`right ${m.quantity < 0 ? 'down' : 'up'}`}>
                          {m.quantity > 0 ? '+' : ''}
                          {m.quantity}
                        </td>
                        <td className="right muted">
                          {m.quantity_before} → {m.quantity_after}
                        </td>
                        <td className="small">
                          {m.reason_code ? t(`r.${m.reason_code}` as TKey) : '—'}
                        </td>
                        <td className="small">{m.account_code ?? 'system'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Card>
      {receive && (
        <ReceiveForm
          branches={branches.data ?? []}
          onClose={() => setReceive(false)}
          onDone={() => (setReceive(false), batches.reload())}
        />
      )}
    </>
  );
}
