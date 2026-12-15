'use client';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { useData, useSession } from '@/components/session';
import { Card, Empty, ErrorBox, Loading, NoAccess, PageHead, toast } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { confirmDialog } from '@/lib/confirm';
import { azn, formatDate, formatDateTime } from '@/lib/i18n';

interface Item {
  id: string;
  sku: string;
  full_name: string;
  selling_price: number;
  deleted_at: string;
  image_url: string | null;
  brand_name: string | null;
  category_name: string | null;
  deleted_by_name: string | null;
  sales_rows: number;
  last_sold_on: string | null;
}

/**
 * The recycle bin: every product that was removed from the catalog. Removed products leave all screens and figures at
 * once; they stay in the database, so they are listed here (who removed them and when) and can be restored.
 */
export default function DeletedPage() {
  const { t, can } = useSession();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const h = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(h);
  }, [q]);
  const allowed = can('catalog.delete');
  const list = useData<{ items: Item[]; total: number }>(allowed ? `/catalog/deleted?q=${encodeURIComponent(term)}` : null, [term]);
  const items = useMemo(() => list.data?.items ?? [], [list.data]);
  const allOn = items.length > 0 && items.every((i) => picked.has(i.id));
  if (!allowed) return <NoAccess />;

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const restore = async (ids: string[]) => {
    if (!ids.length) return;
    const names = items.filter((i) => ids.includes(i.id)).map((i) => i.full_name);
    const lines = names.length <= 6 ? names : [...names.slice(0, 5), `… +${names.length - 5}`];
    if (!(await confirmDialog({ title: t('rb.confirm', { n: ids.length }), lines }))) return;
    setBusy(true);
    try {
      const r = await api<{ restored: number }>('/catalog/deleted/restore', { body: { ids } });
      toast(t('rb.done', { n: r.restored }));
      setPicked(new Set());
      await list.reload();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHead title={t('rb.title')} sub={t('rb.sub')}>
        <button className="btn" disabled={busy || picked.size === 0} onClick={() => restore([...picked])}>
          <Icon name="check" size={16} /> {t('rb.restoreSel')} ({picked.size})
        </button>
        <button className="btn primary" disabled={busy || items.length === 0} onClick={() => restore(items.map((i) => i.id))}>
          {busy ? <span className="spin" /> : <Icon name="check" size={16} />} {t('rb.restoreAll')} ({items.length})
        </button>
      </PageHead>

      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12, marginBottom: 12 }}>
        <Card>
          <div className="muted small">{t('rb.total')}</div>
          <div style={{ fontSize: 28, fontWeight: 800 }}>{list.data?.total ?? '…'}</div>
        </Card>
        <Card>
          <div className="muted small">{t('rb.shown')}</div>
          <div style={{ fontSize: 28, fontWeight: 800 }}>{items.length}</div>
        </Card>
      </div>

      <Card>
        <div className="row" style={{ marginBottom: 12, justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span className="muted small">{t('rb.note')}</span>
          <input style={{ width: 260 }} placeholder={t('p.searchHint')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {list.loading && !list.data ? (
          <Loading />
        ) : items.length === 0 ? (
          <Empty>{t('rb.none')}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <input type="checkbox" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(items.map((i) => i.id)))} />
                  </th>
                  <th>{t('c.product')}</th>
                  <th className="right">{t('c.price')}</th>
                  <th>{t('rb.when')}</th>
                  <th>{t('rb.by')}</th>
                  <th>{t('rb.history')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} />
                    </td>
                    <td>
                      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                        {i.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={i.image_url} alt="" width={36} height={36} style={{ objectFit: 'cover', borderRadius: 6 }} />
                        ) : null}
                        <div>
                          {i.full_name}
                          <div className="small faint">
                            <span className="mono">{i.sku}</span>
                            {i.brand_name ? ` · ${i.brand_name}` : ''}
                            {i.category_name ? ` · ${i.category_name}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="right nowrap">{azn(i.selling_price)}</td>
                    <td className="nowrap">{formatDateTime(i.deleted_at)}</td>
                    <td className="muted">{i.deleted_by_name ?? '—'}</td>
                    <td className="small">
                      {i.sales_rows > 0 ? t('rb.sales', { n: i.sales_rows, d: formatDate(i.last_sold_on) }) : <span className="faint">{t('rb.noSales')}</span>}
                    </td>
                    <td className="right">
                      <button className="btn sm" disabled={busy} onClick={() => restore([i.id])}>
                        <Icon name="check" size={14} /> {t('rb.restore')}
                      </button>
                    </td>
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
