'use client';
import { useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { useData, useSession } from '@/components/session';
import { BranchSelect, Card, Empty, ErrorBox, Loading, PageHead, toast } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { confirmDialog } from '@/lib/confirm';
import { azn, formatDate, type TKey } from '@/lib/i18n';

/** Every batch whose expiry date has passed, per branch or for all branches. Admins can delete them for good. */
export default function ExpiredPage() {
  const { t, can, me } = useSession();
  const [branch, setBranch] = useState('');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const branches = useData<any[]>('/branches');
  const list = useData<any[]>(`/inventory/expired${branch ? `?branchId=${branch}` : ''}`, [branch]);
  const canPurge = can('inventory.write_off') && can('inventory.approve_removal');

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (list.data ?? []).filter(
      (b) => !s || b.full_name.toLowerCase().includes(s) || String(b.lot_number).toLowerCase().includes(s) || String(b.sku ?? '').toLowerCase().includes(s),
    );
  }, [list.data, q]);
  const units = rows.reduce((s, b) => s + Number(b.quantity_on_hand), 0);
  const value = rows.reduce((s, b) => s + Number(b.value), 0);
  const perBranch = useMemo(() => {
    const m = new Map<string, { id: string; name: string; n: number }>();
    for (const b of list.data ?? []) {
      const x = m.get(b.branch_id) ?? { id: b.branch_id, name: b.branch_name, n: 0 };
      x.n++;
      m.set(b.branch_id, x);
    }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [list.data]);

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const allOn = rows.length > 0 && rows.every((b) => picked.has(b.id));

  const purge = async (ids: string[]) => {
    if (!ids.length) return;
    const u = rows.filter((b) => ids.includes(b.id)).reduce((s, b) => s + Number(b.quantity_on_hand), 0);
    if (!(await confirmDialog({ title: t('x.confirm', { n: ids.length, u }), danger: true }))) return;
    setBusy(true);
    try {
      const r = await api('/inventory/expired/purge', { body: { ids } });
      toast(t('x.done', { n: r.batches, u: r.units }));
      setPicked(new Set());
      list.reload();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHead title={t('x.title')} sub={t('x.sub')}>
        {canPurge && (
          <>
            <button className="btn" disabled={busy || picked.size === 0} onClick={() => purge([...picked])}>
              <Icon name="x" size={16} /> {t('x.delSel')} ({picked.size})
            </button>
            <button className="btn danger" disabled={busy || rows.length === 0} onClick={() => purge(rows.map((b) => b.id))}>
              {busy ? <span className="spin" /> : <Icon name="x" size={16} />} {t('x.delAll')} ({rows.length})
            </button>
          </>
        )}
      </PageHead>

      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12, marginBottom: 12 }}>
        <Card><div className="muted small">{t('x.batches')}</div><div style={{ fontSize: 28, fontWeight: 800 }}>{rows.length}</div></Card>
        <Card><div className="muted small">{t('x.units')}</div><div style={{ fontSize: 28, fontWeight: 800 }}>{units}</div></Card>
        <Card><div className="muted small">{t('x.loss')}</div><div style={{ fontSize: 28, fontWeight: 800 }}>{azn(value, { compact: true })}</div></Card>
      </div>

      <Card>
        <div className="row" style={{ marginBottom: 12, justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {me.scope !== 'branch' && (
              <>
                <button className={`chip-btn ${branch === '' ? 'on' : ''}`} onClick={() => setBranch('')}>
                  {t('x.allBranches')} ({list.data && !branch ? list.data.length : '…'})
                </button>
                {!branch && perBranch.map((b) => (
                  <button key={b.id} className="chip-btn" onClick={() => setBranch(b.id)}>
                    {b.name} ({b.n})
                  </button>
                ))}
              </>
            )}
          </div>
          <div className="row">
            <input style={{ width: 240 }} placeholder={t('p.searchHint')} value={q} onChange={(e) => setQ(e.target.value)} />
            <BranchSelect value={branch} onChange={setBranch} branches={branches.data ?? []} />
          </div>
        </div>
        {list.loading && !list.data ? (
          <Loading />
        ) : rows.length === 0 ? (
          <Empty>{t('x.none')}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {canPurge && (
                    <th style={{ width: 32 }}>
                      <input type="checkbox" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(rows.map((b) => b.id)))} />
                    </th>
                  )}
                  <th>{t('c.product')}</th>
                  {me.scope !== 'branch' && <th>{t('c.branch')}</th>}
                  <th>{t('c.lot')}</th>
                  <th>{t('c.expires')}</th>
                  <th className="right">{t('x.daysOver')}</th>
                  <th className="right">{t('i.onHand')}</th>
                  <th className="right">{t('x.loss')}</th>
                  <th>{t('c.status')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id}>
                    {canPurge && (
                      <td>
                        <input type="checkbox" checked={picked.has(b.id)} onChange={() => toggle(b.id)} />
                      </td>
                    )}
                    <td>
                      {b.full_name}
                      <div className="small faint mono">{b.sku}</div>
                    </td>
                    {me.scope !== 'branch' && <td className="muted">{b.branch_name}</td>}
                    <td className="mono">{b.lot_number}</td>
                    <td className="nowrap">{formatDate(b.expires_on)}</td>
                    <td className="right">{b.days_over}</td>
                    <td className="right">{b.quantity_on_hand}</td>
                    <td className="right nowrap">{azn(b.value)}</td>
                    <td>{t(`s.${b.status}` as TKey)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
