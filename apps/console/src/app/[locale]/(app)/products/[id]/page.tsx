'use client';
import { use, useState } from 'react';
import { AreaChart } from '@/components/charts';
import { Icon } from '@/components/icons';
import { Barcode } from '@/components/barcode';
import { ProductForm } from '@/components/product-form';
import { ProductImage } from '@/components/product-image';
import { SimulatorModal } from '@/components/simulator';
import { useData, useSession } from '@/components/session';
import {
  Badge,
  Can,
  Card,
  Empty,
  ErrorBox,
  Kpi,
  Loading,
  PageHead,
  StatusBadge,
  toast,
  Urgency,
} from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { confirmDialog } from '@/lib/confirm';
import { azn, formatDate, formatDateTime, type TKey } from '@/lib/i18n';

const urg = (d: number) =>
  d <= 0
    ? 'expired'
    : d <= 2
      ? 'critical'
      : d <= 5
        ? 'high'
        : d <= 10
          ? 'medium'
          : d <= 21
            ? 'low'
            : 'very_low';

export default function ProductCard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t, href, can } = useSession();
  const { data, error, loading, reload } = useData<any>(`/catalog/variants/${id}`, [id]);
  const meta = useData<any>('/catalog/meta');
  const [edit, setEdit] = useState(false);
  const [sim, setSim] = useState<string | null>(null);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !data) return <Loading />;
  const v = data.variant;
  const stock = data.batches
    .filter((b: any) => ['active', 'discounted'].includes(b.status))
    .reduce((a: number, b: any) => a + b.quantity_on_hand, 0);
  const sellable = data.batches
    .filter(
      (b: any) =>
        b.quantity_on_hand > 0 && b.days_left > 0 && ['active', 'discounted'].includes(b.status),
    )
    .sort((a: any, b: any) => a.days_left - b.days_left);
  const margin =
    Number(v.selling_price) > 0
      ? ((Number(v.selling_price) - Number(v.cost_price)) / Number(v.selling_price)) * 100
      : 0;
  const remove = async () => {
    if (!(await confirmDialog({ title: t('p.deleteConfirm', { name: String(v.full_name).replace(/^DEMO\s+/, '') }), danger: true }))) return;
    try {
      await api(`/catalog/variants/${id}`, { method: 'DELETE' });
      window.location.href = href('/products');
    } catch (e) {
      toast(errorText(e), true);
    }
  };
  return (
    <>
      <PageHead
        title={v.full_name}
        sub={
          <>
            <a href={href('/products')}>← {t('p.title')}</a> · {v.group_name} · {v.brand ?? '—'} ·{' '}
            {v.category ?? '—'}
          </>
        }
      >
        <StatusBadge value={v.status} />
        {can('report.view') && (
          <a className="btn" href={href(`/analytics?q=${encodeURIComponent(v.group_name ?? v.full_name)}`)}>
            <Icon name="chart" size={16} /> {t('an2.openAnalysis')}
          </a>
        )}
        {can('discount.view') && sellable.length > 0 && (
          <button className="btn" onClick={() => setSim(sellable[0].id)}>
            <Icon name="sim" size={16} /> {t('p.simulate')}
          </button>
        )}
        <Can perm="catalog.edit">
          <button className="btn primary" onClick={() => setEdit(true)}>
            <Icon name="edit" size={16} /> {t('p.editInfo')}
          </button>
        </Can>
        <Can perm="catalog.delete">
          <button className="btn danger" title={t('p.deleteNote')} onClick={remove}>
            {t('p.delete')}
          </button>
        </Can>
      </PageHead>
      <div className="grid">
        <section className="card phero">
          <ProductImage name={v.full_name} url={v.image_url} size="xl" />
          <div className="stack" style={{ minWidth: 0 }}>
            <div className="row">
              <Badge kind="accent">{v.group_name}</Badge>
              {v.category && <Badge>{v.category}</Badge>}
              {v.brand && <Badge>{v.brand}</Badge>}
            </div>
            <h2 style={{ fontSize: 24 }}>{v.full_name.replace(/^DEMO\s+/, '')}</h2>
            <div className="row" style={{ gap: 18 }}>
              <div>
                <div className="small muted">{t('p.selling')}</div>
                <div style={{ fontSize: 28, fontWeight: 800 }}>{azn(v.selling_price)}</div>
              </div>
              <div>
                <div className="small muted">{t('p.cost')}</div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>{azn(v.cost_price)}</div>
              </div>
              <div>
                <div className="small muted">{t('p.margin')}</div>
                <div
                  style={{ fontSize: 18, fontWeight: 700 }}
                  className={margin >= 0 ? 'up' : 'down'}
                >
                  {margin.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="small muted">SKU</div>
                <div className="mono" style={{ fontSize: 15 }}>
                  {v.sku}
                </div>
              </div>
            </div>
            <div className="row">
              {data.barcodes.map((b: any) => (
                <Barcode key={b.id} value={b.barcode} height={46} />
              ))}
            </div>
          </div>
        </section>
        <div className="grid g4">
          <Kpi
            icon="wallet"
            label={t('p.selling')}
            value={azn(v.selling_price)}
            note={`${t('p.cost')}: ${azn(v.cost_price)}`}
          />
          <Kpi
            icon="percent"
            label={t('p.margin')}
            value={`${margin.toFixed(1)}%`}
            note={`max −${v.max_discount_pct ?? 50}%`}
          />
          <Kpi
            icon="layers"
            label={t('p.stock')}
            value={`${stock} ${t('c.units')}`}
            note={`${data.batches.filter((b: any) => b.quantity_on_hand > 0).length} ${t('p.batches').toLowerCase()}`}
          />
          <Kpi
            icon="clock"
            label={t('p.nearest')}
            value={formatDate(
              data.batches
                .filter(
                  (b: any) => b.quantity_on_hand > 0 && ['active', 'discounted'].includes(b.status),
                )
                .sort((a: any, b: any) => (a.expires_on < b.expires_on ? -1 : 1))[0]?.expires_on,
            )}
          />
        </div>
        <div className="grid g-main">
          <Card title={t('p.card')}>
            <dl className="kv">
              <dt>{t('p.sku')}</dt>
              <dd className="mono">{v.sku}</dd>
              <dt>{t('p.barcodes')}</dt>
              <dd className="row">
                {data.barcodes.length === 0 && '—'}
                {data.barcodes.map((b: any) => (
                  <Badge key={b.id} kind={b.is_primary ? 'accent' : ''}>
                    <Icon name="barcode" size={13} /> <span className="mono">{b.barcode}</span>{' '}
                    {b.kind.toUpperCase()}
                  </Badge>
                ))}
              </dd>
              <dt>{t('p.group')}</dt>
              <dd>
                {v.group_name} <span className="faint mono">({v.group_code})</span>
              </dd>
              <dt>{t('p.productName')}</dt>
              <dd>{v.product_name}</dd>
              <dt>{t('p.variant')}</dt>
              <dd>{v.variant ?? '—'}</dd>
              <dt>{t('p.size')}</dt>
              <dd>{v.size_value ? `${v.size_value} ${v.size_unit}` : '—'}</dd>
              <dt>{t('p.purchase')}</dt>
              <dd>{azn(v.purchase_price)}</dd>
              <dt>{t('p.shelf')}</dt>
              <dd>{v.shelf_life_days ?? '—'}</dd>
              <dt>{t('p.category')}</dt>
              <dd>{[v.parent_category, v.category].filter(Boolean).join(' › ') || '—'}</dd>
            </dl>
          </Card>
          <Card title={t('p.sales30')}>
            {data.sales30d.length > 1 ? (
              <AreaChart
                height={180}
                values={data.sales30d.map((s: any) => s.quantity)}
                labels={data.sales30d.map((s: any) => formatDate(s.sold_on).slice(0, 5))}
              />
            ) : (
              <Empty />
            )}
          </Card>
        </div>
        <Card title={t('p.batches')} sub="FEFO">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('c.branch')}</th>
                  <th>{t('c.lot')}</th>
                  <th>{t('i.manufactured')}</th>
                  <th>{t('c.expires')}</th>
                  <th>{t('c.daysLeft')}</th>
                  <th className="right">{t('i.onHand')}</th>
                  <th className="right">{t('p.purchase')}</th>
                  <th>{t('c.status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.batches.map((b: any) => (
                  <tr key={b.id}>
                    <td>{b.branch_name}</td>
                    <td className="mono">
                      {b.lot_number}
                      {b.serial_number ? (
                        <div className="faint small">{b.serial_number}</div>
                      ) : null}
                    </td>
                    <td>{formatDate(b.manufactured_on)}</td>
                    <td>{formatDate(b.expires_on)}</td>
                    <td>
                      <Urgency value={urg(b.days_left)} /> {b.days_left}
                    </td>
                    <td className="right">
                      {b.quantity_on_hand}{' '}
                      <span className="faint small">/ {b.quantity_received}</span>
                    </td>
                    <td className="right">{azn(b.purchase_price)}</td>
                    <td>
                      <StatusBadge value={b.status} />
                    </td>
                    <td className="right">
                      {can('discount.view') && sellable.some((x: any) => x.id === b.id) && (
                        <button
                          className="btn sm"
                          onClick={() => setSim(b.id)}
                          title={t('p.simulate')}
                        >
                          <Icon name="sim" size={14} /> %
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <div className="grid g3">
          <Card title={t('p.proposals')}>
            {data.proposals.length === 0 ? (
              <Empty />
            ) : (
              <div className="stack">
                {data.proposals.map((p: any) => (
                  <div key={p.id} className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="mono small">{p.lot_number}</span>
                    <Badge kind="accent">−{p.discount_pct}%</Badge>
                    <span>{azn(p.proposed_price)}</span>
                    <StatusBadge value={p.status} />
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card title={t('p.priceHistory')}>
            <div className="stack">
              {data.priceHistory.map((p: any, i: number) => (
                <div key={i} className="row" style={{ justifyContent: 'space-between' }}>
                  <b>{azn(p.price)}</b>
                  <Badge>{p.source}</Badge>
                  <span className="small faint">{formatDateTime(p.valid_from)}</span>
                </div>
              ))}
            </div>
          </Card>
          <Card title={t('p.movements')}>
            <div className="stack">
              {data.movements.slice(0, 12).map((m: any) => (
                <div key={m.id} className="small">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span>
                      {t(`mv.${m.movement_type}` as TKey)}{' '}
                      <b className={m.quantity < 0 ? 'down' : 'up'}>
                        {m.quantity > 0 ? '+' : ''}
                        {m.quantity}
                      </b>
                    </span>
                    <span className="faint">{formatDateTime(m.created_at)}</span>
                  </div>
                  <div className="faint">
                    {m.branch_name} · {m.lot_number} · {m.account_code ?? 'system'}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
      {sim && <SimulatorModal batchId={sim} onClose={() => setSim(null)} />}
      {edit && (
        <ProductForm
          initial={data}
          meta={meta.data}
          onClose={() => setEdit(false)}
          onSaved={() => (setEdit(false), reload())}
        />
      )}
    </>
  );
}
