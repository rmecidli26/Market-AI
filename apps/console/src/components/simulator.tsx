'use client';
import { useEffect, useMemo, useState } from 'react';
import { AreaChart } from './charts';
import { Icon } from './icons';
import { ProductImage } from './product-image';
import { useData, useSession } from './session';
import { Badge, ErrorBox, Loading, Modal } from './ui';
import { azn } from '@/lib/i18n';

/**
 * Same model as the API optimiser (apps/api/src/ai/optimizer.ts → evaluatePrices):
 * demand at a price = forecast × (price / full price) ^ elasticity; unsold stock is lost at cost.
 * The inputs (forecast, elasticity, cost) come from GET /ai/simulate/:batchId, so the numbers match the AI.
 */
export function evalAt(
  o: { price: number; cost: number; stock: number; demand: number; elasticity: number },
  pct: number,
) {
  const price = Math.max(0, Math.round((o.price * (1 - pct / 100)) / 5) * 5);
  const demand = o.demand * Math.pow(Math.max(0.01, price / o.price), o.elasticity);
  const sold = Math.min(o.stock, demand);
  const unsold = o.stock - sold;
  return {
    pct,
    price,
    sold: Math.round(sold * 10) / 10,
    unsold: Math.round(unsold * 10) / 10,
    revenue: Math.round(sold * price),
    profit: Math.round(sold * (price - o.cost) - unsold * o.cost),
    waste: Math.round(unsold * o.cost),
  };
}

export function Simulator({ batchId, initialPct }: { batchId: string; initialPct?: number }) {
  const { t, href } = useSession();
  const { data: a, error, loading, reload } = useData<any>(`/ai/simulate/${batchId}`, [batchId]);
  const [pct, setPct] = useState<number | null>(initialPct ?? null);
  useEffect(() => {
    if (a && pct === null) setPct(a.discountPct || 10);
  }, [a, pct]);
  const model = useMemo(() => {
    if (!a) return null;
    const ex = a.explanation ?? {};
    return {
      price: Number(a.price),
      cost: Number(a.cost),
      stock: Number(a.stock),
      demand: Number(ex.forecast?.demandForBatch ?? a.expected?.units ?? 0),
      elasticity: Number(ex.elasticity?.value ?? -2),
      max: Math.max(10, Math.min(90, Number(ex.categoryMaxPct ?? 50))),
    };
  }, [a]);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading || !a || !model || pct === null) return <Loading />;
  const base = evalAt(model, 0);
  const cur = evalAt(model, pct);
  const curve = Array.from({ length: model.max + 1 }, (_, i) => evalAt(model, i));
  const best = curve.reduce((x, y) => (y.profit > x.profit ? y : x));
  const diff = cur.profit - base.profit;
  return (
    <div className="sim">
      <div className="stack">
        <div className="row" style={{ flexWrap: 'nowrap', gap: 14 }}>
          <ProductImage name={a.product} url={a.imageUrl} size="lg" />
          <div style={{ minWidth: 0 }}>
            <h2>{a.product.replace(/^DEMO\s+/, '')}</h2>
            <div className="small muted">
              {a.lot} · {t('dash.stockShort')}: {a.stock} · {t('dash.lastDate')}:{' '}
              {t('dash.daysN', { n: a.daysLeft })}
            </div>
            <div className="small muted">
              {t('p.selling')}: <b>{azn(model.price)}</b> · {t('p.cost')}: {azn(model.cost)}
            </div>
            {a.discountPct > 0 && (
              <button
                className="btn sm"
                style={{ marginTop: 8 }}
                onClick={() => setPct(a.discountPct)}
              >
                <Icon name="brain" size={14} /> {t('sim.best')}: −{a.discountPct}%
              </button>
            )}
          </div>
        </div>
        <div className="card" style={{ boxShadow: 'none' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="muted">{t('sim.discount')}</span>
            <span className="muted">
              {t('sim.newPrice')}:{' '}
              <b style={{ color: 'var(--text)', fontSize: 16 }}>{azn(cur.price)}</b>
            </span>
          </div>
          <div className="pctbig">{pct}%</div>
          <input
            type="range"
            min={0}
            max={model.max}
            value={pct}
            onChange={(e) => setPct(Number(e.target.value))}
            aria-label={t('sim.discount')}
          />
          <div className="row small faint" style={{ justifyContent: 'space-between' }}>
            <span>0%</span>
            <span>{model.max}%</span>
          </div>
          {cur.price < model.cost && (
            <div className="notice warn small" style={{ marginTop: 8 }}>
              {t('sim.belowCost')}
            </div>
          )}
        </div>
        <div className="cmp">
          <div>
            <div className="small muted">{t('sim.noDiscount')}</div>
            <div className="small">
              {t('sim.sold')}: <b>{base.sold}</b> · {t('sim.unsold')}: <b>{base.unsold}</b>
            </div>
            <div className="small">
              {t('sim.revenue')}: <b>{azn(base.revenue)}</b>
            </div>
            <div className="small">
              {t('sim.waste')}: <b className="down">{azn(base.waste)}</b>
            </div>
            <div className="v">{azn(base.profit)}</div>
            <div className="small faint">{t('sim.profit')}</div>
          </div>
          <div style={{ outline: '2px solid color-mix(in srgb, var(--gold) 60%, transparent)' }}>
            <div className="small muted">
              {t('sim.withDiscount')} (−{pct}%)
            </div>
            <div className="small">
              {t('sim.sold')}: <b>{cur.sold}</b> · {t('sim.unsold')}: <b>{cur.unsold}</b>
            </div>
            <div className="small">
              {t('sim.revenue')}: <b>{azn(cur.revenue)}</b>
            </div>
            <div className="small">
              {t('sim.waste')}: <b className="down">{azn(cur.waste)}</b>
            </div>
            <div className="v">{azn(cur.profit)}</div>
            <div className="small faint">{t('sim.profit')}</div>
          </div>
        </div>
        <div
          className={`notice ${diff >= 0 ? 'ok' : 'bad'}`}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <span>{t('sim.diff')}</span>
          <b style={{ fontSize: 20 }}>
            {diff >= 0 ? '+' : '−'}
            {azn(Math.abs(diff))}
          </b>
        </div>
      </div>
      <div className="stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3>{t('sim.curve')}</h3>
          <button className="btn sm" onClick={() => setPct(best.pct)}>
            {t('sim.bestCurve')}: −{best.pct}% → {azn(best.profit)}
          </button>
        </div>
        <AreaChart
          height={250}
          series={[
            { label: t('sim.profit'), values: curve.map((c) => c.profit / 100) },
            {
              label: t('sim.revenue'),
              values: curve.map((c) => c.revenue / 100),
              color: 'var(--c2)',
              ghost: true,
            },
          ]}
          labels={curve.map((c) => `${c.pct}%`)}
          format={(n) => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : n.toFixed(0))}
          tip={(i) => (
            <>
              <div className="muted">
                −{curve[i]!.pct}% · {azn(curve[i]!.price)}
              </div>
              <b>
                {t('sim.profit')}: {azn(curve[i]!.profit)}
              </b>
              <div>
                {t('sim.sold')}: {curve[i]!.sold}
              </div>
            </>
          )}
        />
        <div className="legend-inline">
          <span>
            <i style={{ background: 'var(--c1)' }} />
            {t('sim.profit')}
          </span>
          <span>
            <i style={{ background: 'var(--c2)' }} />
            {t('sim.revenue')}
          </span>
        </div>
        <div className="small faint">
          {t('sim.assume', { d: model.demand.toFixed(1), e: model.elasticity.toFixed(2) })}
        </div>
        <div className="row">
          <Badge kind={a.confidence === 'high' ? 'ok' : a.confidence === 'medium' ? 'warn' : ''}>
            AI: {a.confidence}
          </Badge>
          <a className="btn sm" href={href('/discounts')}>
            {t('sim.toDiscounts')} →
          </a>
        </div>
      </div>
    </div>
  );
}

export function SimulatorModal({
  batchId,
  initialPct,
  onClose,
}: {
  batchId: string;
  initialPct?: number;
  onClose: () => void;
}) {
  const { t } = useSession();
  return (
    <Modal title={t('sim.title')} onClose={onClose} wide>
      <Simulator batchId={batchId} initialPct={initialPct} />
    </Modal>
  );
}
