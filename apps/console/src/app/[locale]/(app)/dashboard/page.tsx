'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { AreaChart, Donut, Sparkline } from '@/components/charts';
import { Icon, Logo } from '@/components/icons';
import { ProductImage } from '@/components/product-image';
import { useData, useSession } from '@/components/session';
import { SimulatorModal } from '@/components/simulator';
import { BranchSelect, ErrorBox, Loading, NoAccess, toast } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { azn, formatDate } from '@/lib/i18n';

/** qapik → "248,750" (whole manat, like the mockups) */
const whole = (q: number | string) => Math.round(Number(q) / 100).toLocaleString('en-US');
const pctChange = (now: number, prev: number) => (prev > 0 ? ((now - prev) / prev) * 100 : null);
const clean = (s: string) => s.replace(/^DEMO\s+/, '');
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

function Delta({ v, invert }: { v: number | null; invert?: boolean }) {
  if (v === null || !Number.isFinite(v))
    return (
      <span className="kdelta" style={{ opacity: 0.6 }}>
        —
      </span>
    );
  const good = invert ? v <= 0 : v >= 0;
  return (
    <span className={`kdelta ${good ? '' : 'down'}`}>
      {v >= 0 ? '▲' : '▼'} {v >= 0 ? '+' : ''}
      {v.toFixed(1)}%
    </span>
  );
}

function KTile({
  dark,
  icon,
  label,
  value,
  unit,
  delta,
  spark,
  bars,
}: {
  dark?: boolean;
  icon: string;
  label: string;
  value: string;
  unit?: string;
  delta: number | null;
  spark: number[];
  bars?: boolean;
}) {
  return (
    <div className={`ktile ${dark ? 'dark' : 'light'}`}>
      <div className="kico">
        <Icon name={icon} size={28} strokeWidth={2} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="klabel">{label}</div>
        <div className="kval">
          {value} {unit && <small>{unit}</small>}
        </div>
        <Delta v={delta} />
      </div>
      <Sparkline
        className={`spark ${bars ? 'bars' : ''}`}
        values={spark}
        color={dark ? 'var(--gold)' : 'color-mix(in srgb, var(--gold) 70%, var(--primary))'}
        bars={bars}
      />
    </div>
  );
}

function Panel({
  icon,
  title,
  action,
  children,
  className = '',
  style,
}: {
  icon: string;
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <section className={`card ${className}`} style={style}>
      <div className="card-head">
        <h2>
          <Icon name={icon} size={20} strokeWidth={2.2} /> {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const expiryPill = (d: number) =>
  d <= 2 ? 'red' : d <= 3 ? 'orange' : d <= 5 ? 'yellow' : 'green';

export default function Dashboard() {
  const { t, can, href, me } = useSession();
  const [branch, setBranch] = useState('');
  useEffect(() => {
    const br = new URLSearchParams(window.location.search).get('branch');
    if (br) setBranch(br);
  }, []);
  const [days, setDays] = useState(30);
  const [rec, setRec] = useState(0);
  const [sim, setSim] = useState<{ batchId: string; pct?: number } | null>(null);
  const [running, setRunning] = useState(false);
  const branches = useData<any[]>('/branches');
  const { data, error, loading, reload } = useData<any>(
    can('inventory.view')
      ? `/dashboard/summary?days=${days}${branch ? `&branchId=${branch}` : ''}`
      : null,
    [branch, days],
  );
  if (!can('inventory.view')) return <NoAccess />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;

  const k = data.kpi;
  const rev = data.series.map((s: any) => Number(s.revenue) / 100);
  const revPrev = data.seriesPrev.map((s: any) => Number(s.revenue) / 100);
  const units = data.series.map((s: any) => s.units);
  // daily covers the previous period and the current one (2 × days); the second half is the current period.
  const half = Math.floor(data.daily.length / 2);
  const nowDays = data.daily.slice(half);
  // Older API without these columns: fall back to the sales line rather than drawing nothing.
  const stockLine = nowDays[0]?.stock_end !== undefined ? nowDays.map((d: any) => Number(d.stock_end)) : units;
  const offersLine = nowDays[0]?.proposals !== undefined ? nowDays.map((d: any) => Number(d.proposals)) : rev.slice(-12);
  const protectedLine = nowDays[0]?.protected !== undefined ? nowDays.map((d: any) => Number(d.protected)) : null;
  const profitNow = data.daily.slice(half).map((d: any) => Number(d.profit));
  const profitPrev = data.daily.slice(0, half).map((d: any) => Number(d.profit));
  const wasteNow = data.daily.slice(half).map((d: any) => Number(d.waste));
  const wastePrev = data.daily.slice(0, half).map((d: any) => Number(d.waste));
  const revDelta = pctChange(Number(k.revenue), Number(k.revenue_prev));
  const stockDelta = pctChange(data.stock.units, data.stock.units - data.stock.change);
  const offersDelta = pctChange(data.proposalsTrend.now, data.proposalsTrend.prev);
  const protectedDelta = pctChange(
    Number(data.discounts.protected_profit),
    Number(data.proposalsTrend.protected_prev),
  );
  const sellThrough =
    k.units + data.stock.units > 0 ? (k.units / (k.units + data.stock.units)) * 100 : 0;
  const profitGrowth = pctChange(sum(profitNow), sum(profitPrev));
  const lossDown =
    sum(wastePrev) > 0 ? ((sum(wastePrev) - sum(wasteNow)) / sum(wastePrev)) * 100 : 0;
  const catTotal = data.categories.reduce((a: number, c: any) => a + Number(c.revenue), 0);
  const cats = data.categories
    .slice(0, 3)
    .map((c: any) => ({ label: c.name, value: Number(c.revenue) }));
  if (data.categories.length > 3)
    cats.push({
      label: t('dash.other'),
      value: data.categories.slice(3).reduce((a: number, c: any) => a + Number(c.revenue), 0),
    });
  const maxBranch = Math.max(1, ...data.branches.map((b: any) => Number(b.revenue)));
  const recs: any[] = data.recommendations;
  const r = recs[Math.min(rec, recs.length - 1)];
  const sec = data.security;
  const runAi = async () => {
    setRunning(true);
    try {
      await api('/ai/run', { body: branch ? { branchId: branch } : {} });
      await reload();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setRunning(false);
    }
  };

  // An empty database (nothing sold, no stock, no offers) shows an honest empty state, never invented numbers.
  const dbEmpty =
    Number(k.revenue) === 0 &&
    Number(data.stock.units) === 0 &&
    data.top.length === 0 &&
    data.nearExpiry.length === 0 &&
    data.proposalsTrend.now === 0 &&
    data.proposalsTrend.open === 0;

  return (
    <div className="grid">
      {dbEmpty && (
        <div className="notice row" style={{ justifyContent: 'space-between', gap: 12 }}>
          <span>{t('dash.emptyDb')}</span>
          {can('catalog.edit') && (
            <a className="btn primary sm" href={href('/import')}>
              <Icon name="upload" size={14} /> {t('dash.emptyGo')}
            </a>
          )}
        </div>
      )}
      {me.scope !== 'branch' && (
        <div className="row" style={{ justifyContent: 'space-between', marginTop: -6 }}>
          <div className="muted">
            {me.branchName ?? me.companyName}
          </div>
          <BranchSelect value={branch} onChange={setBranch} branches={branches.data ?? []} />
        </div>
      )}

      <div className="grid g4">
        <KTile
          dark
          icon="cart"
          label={t('dash.totalSales')}
          value={whole(k.revenue)}
          unit="AZN"
          delta={revDelta}
          spark={rev}
        />
        <KTile
          icon="cube"
          label={t('dash.stock')}
          value={data.stock.units.toLocaleString('en-US')}
          unit={t('dash.units')}
          delta={stockDelta}
          spark={stockLine}
          bars
        />
        <KTile
          dark
          icon="discount"
          label={t('dash.offers')}
          value={String(data.proposalsTrend.now)}
          delta={offersDelta}
          spark={offersLine}
        />
        <KTile
          icon="shieldcheck"
          label={t('dash.protected')}
          value={whole(data.discounts.protected_profit)}
          unit="AZN"
          delta={protectedDelta}
          spark={protectedLine ?? profitNow}
          bars
        />
      </div>
      <div className="chart-note" style={{ marginTop: -6 }}>{t('dash.noteKpi')}</div>

      <div className="grid g-dash1">
        <Panel
          icon="chart"
          title={t('dash.salesTrend')}
          action={
            <div className="tabs">
              {[7, 30, 90].map((n) => (
                <button key={n} className={days === n ? 'on' : ''} onClick={() => setDays(n)}>
                  {t('dash.daysN', { n })}
                </button>
              ))}
            </div>
          }
        >
          <div className="legend-inline">
            <span>
              <i style={{ background: 'var(--c1)' }} />
              {t('dash.current')}
            </span>
            <span>
              <i style={{ background: 'var(--c2)' }} />
              {t('dash.previous')}
            </span>
          </div>
          <AreaChart
            height={240}
            series={[
              { label: t('dash.current'), values: rev },
              { label: t('dash.previous'), values: revPrev, color: 'var(--c2)' },
            ]}
            labels={data.series.map((s: any) =>
              new Date(s.day + 'T00:00:00').toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
              }),
            )}
            format={(n) => (n >= 1000 ? `${Math.round(n / 1000)}K` : `${Math.round(n)}`)}
            tip={(i) => (
              <>
                <div className="muted">{formatDate(data.series[i].day)}</div>
                <b>
                  <i
                    style={{
                      display: 'inline-block',
                      width: 8,
                      height: 8,
                      borderRadius: 9,
                      marginRight: 6,
                      background: 'var(--c1)',
                    }}
                  />
                  {whole(data.series[i].revenue)} AZN
                </b>
                {data.seriesPrev[i] && (
                  <span className="muted">
                    {t('dash.previous')}: {whole(data.seriesPrev[i].revenue)} AZN
                  </span>
                )}
              </>
            )}
          />
          <div className="chart-note">{t('dash.noteRevenue')}</div>
        </Panel>

        <Panel icon="cart" title={t('dash.byGroup')}>
          <div style={{ display: 'grid', placeItems: 'center', minHeight: 230 }}>
            <Donut
              parts={cats}
              size={150}
              center={
                <span>
                  {whole(catTotal)}
                  <br />
                  AZN
                </span>
              }
            />
          </div>
          <div className="chart-note">{t('dash.noteDonut')}</div>
        </Panel>

        <Panel
          icon="clock"
          title={t('dash.nearExpiry')}
          action={
            <a className="seeall" href={href('/expiry')}>
              {t('dash.seeAll')} <Icon name="arrow" size={14} />
            </a>
          }
        >
          {data.nearExpiry.length === 0 ? (
            <div className="empty">{t('dash.noExpiry')}</div>
          ) : (
            <div className="plist">
              {data.nearExpiry.slice(0, 4).map((b: any) => (
                <div key={b.id}>
                  <ProductImage name={b.full_name} url={b.image_url} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="pname">
                      <a href={href(`/products/${b.variant_id}`)} style={{ color: 'inherit' }}>
                        {clean(b.full_name)}
                      </a>
                    </div>
                    <div className="psub">
                      Batch: {b.lot_number} · {b.quantity_on_hand} {t('dash.units')}
                    </div>
                  </div>
                  <span className={`pill ${expiryPill(b.days_left)}`}>
                    {t('dash.daysN', { n: b.days_left })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid g-dash2">
        <Panel
          icon="pin"
          title={t('dash.branchPerf')}
          action={
            <a className="seeall" href={href('/branches')}>
              {t('dash.seeAll')} <Icon name="arrow" size={14} />
            </a>
          }
        >
          <div className="stack" style={{ gap: 4 }}>
            {data.branches.slice(0, 4).map((b: any, i: number) => {
              const d = pctChange(Number(b.revenue), Number(b.revenue_prev));
              return (
                <div key={b.id} className="branchrow">
                  <Icon name="bank" size={22} />
                  <b style={{ fontSize: 13.5 }}>{b.name}</b>
                  <b style={{ fontSize: 13.5 }}>{whole(b.revenue)} AZN</b>
                  <span
                    className={`small right ${d !== null && d < 0 ? 'down' : 'up'}`}
                    style={{ fontWeight: 700, gridRow: 'span 2' }}
                  >
                    {d === null ? '—' : `${d >= 0 ? '▲ +' : '▼ '}${d.toFixed(1)}%`}
                  </span>
                  <div className={`bar ${i === 0 ? 'gold' : ''}`}>
                    <span style={{ width: `${(Number(b.revenue) / maxBranch) * 100}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <div className="hero">
          <svg className="waves" viewBox="0 0 600 220" preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id="hw" x1="0" x2="1">
                <stop offset="0" stopColor="var(--gold)" stopOpacity="0" />
                <stop offset=".6" stopColor="var(--gold)" stopOpacity=".9" />
                <stop offset="1" stopColor="var(--gold)" stopOpacity=".2" />
              </linearGradient>
            </defs>
            <path
              d="M120 230 C 300 200, 380 120, 620 10"
              stroke="url(#hw)"
              strokeWidth="2"
              fill="none"
            />
            <path
              d="M160 230 C 330 210, 420 140, 620 50"
              stroke="url(#hw)"
              strokeWidth="1.2"
              fill="none"
              opacity=".7"
            />
            <path
              d="M200 230 C 360 220, 450 170, 620 90"
              stroke="url(#hw)"
              strokeWidth=".8"
              fill="none"
              opacity=".5"
            />
            <path d="M380 0 C 470 60, 540 40, 620 0 Z" fill="var(--gold)" opacity=".08" />
          </svg>
          <div style={{ position: 'relative', flex: 'none' }}>
            <Logo size={130} />
          </div>
          <div style={{ position: 'relative', minWidth: 0 }}>
            <h3>
              Market <b>AI</b>
            </h3>
            <p style={{ whiteSpace: 'pre-line' }}>{t('dash.heroSub').replace(', ', ',\n')}</p>
            <a
              className="btn gold sm"
              href={href(can('discount.view') ? '/simulator' : '/analytics')}
            >
              {t('dash.more')} <Icon name="arrow" size={14} />
            </a>
          </div>
          <Basket />
        </div>

        <Panel
          icon="star"
          title={t('dash.ai')}
          action={
            <a className="seeall" href={href('/discounts')}>
              {t('dash.seeAll')} <Icon name="arrow" size={14} />
            </a>
          }
        >
          {!r ? (
            <div className="empty stack" style={{ alignItems: 'center' }}>
              {t('dash.noRec')}
              {can('discount.view') && (
                <button className="btn primary sm" onClick={runAi} disabled={running}>
                  <Icon name="brain" size={15} /> {t('dash.runAi')}
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="airec">
                <ProductImage name={r.full_name} url={r.image_url} size="lg" />
                <div style={{ minWidth: 0 }}>
                  <div className="pname" style={{ fontWeight: 700, fontSize: 15 }}>
                    {clean(r.full_name)}
                  </div>
                  <div className="small muted">
                    {t('dash.stockShort')}: {r.quantity_on_hand} &nbsp;|&nbsp; {t('dash.lastDate')}:{' '}
                    {t('dash.daysN', { n: r.days_left })}
                  </div>
                  <div className="offer" style={{ marginTop: 10 }}>
                    <div className="small">{t('dash.offered')}</div>
                    <div className="pct">{Math.round(r.discount_pct)}%</div>
                  </div>
                  <div className="small" style={{ marginTop: 8 }}>
                    {t('dash.extraProfit')}:{' '}
                    <b className="up">
                      +{azn(Number(r.expected_profit) - Number(r.baseline_profit))}
                    </b>
                  </div>
                </div>
                <GrowthBars />
              </div>
              <div className="row" style={{ justifyContent: 'space-between', marginTop: 12 }}>
                <button
                  className="btn sm primary"
                  onClick={() => setSim({ batchId: r.batch_id, pct: Math.round(r.discount_pct) })}
                >
                  <Icon name="sim" size={15} /> {t('dash.simulate')}
                </button>
                {recs.length > 1 && (
                  <div className="row" style={{ gap: 6 }}>
                    <button
                      className="iconbtn"
                      style={{ width: 30, height: 30 }}
                      onClick={() => setRec((rec - 1 + recs.length) % recs.length)}
                      aria-label="previous"
                    >
                      <Icon name="chevron" size={14} style={{ transform: 'rotate(180deg)' }} />
                    </button>
                    <span className="small muted">
                      {rec + 1}/{recs.length}
                    </span>
                    <button
                      className="iconbtn"
                      style={{ width: 30, height: 30 }}
                      onClick={() => setRec((rec + 1) % recs.length)}
                      aria-label="next"
                    >
                      <Icon name="chevron" size={14} />
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </Panel>
      </div>

      <div className="grid g-dash3">
        <Panel icon="pie" title={t('dash.overall')}>
          <div className="grid g4" style={{ gap: 0 }}>
            <Metric
              value={revDelta}
              label={t('dash.salesGrowth')}
              icon="trend"
              spark={rev}
              color="var(--ok)"
            />
            <Metric
              value={sellThrough}
              label={t('dash.stockOpt')}
              icon="cube"
              spark={units}
              color="#3b82f6"
              plain
              title={t('dash.stockOptHint')}
            />
            <Metric
              value={profitGrowth}
              label={t('dash.profitGrowth')}
              icon="chart"
              spark={profitNow}
              color="var(--gold)"
            />
            <Metric
              value={lossDown}
              label={t('dash.lossDown')}
              icon="leaf"
              spark={wasteNow.map((w: number) => -w)}
              color="#8b5cf6"
            />
          </div>
        </Panel>

        <Panel
          icon="shield"
          title={t('dash.security')}
          action={
            can('security.view') ? (
              <a className="seeall" href={href('/security')}>
                {t('dash.last24')} <Icon name="arrow" size={14} />
              </a>
            ) : (
              <span className="small muted">{t('dash.last24')}</span>
            )
          }
        >
          <div className="secrow">
            <span style={{ color: 'var(--ok)' }}>
              <Icon name="ok" size={22} strokeWidth={2.2} />
            </span>
            <span>{t('dash.logins')}</span>
            <b>{sec.logins}</b>
            <Delta v={pctChange(sec.logins, sec.logins_prev)} />
          </div>
          <div className="secrow">
            <span style={{ color: 'var(--warn)' }}>
              <Icon name="warnTri" size={22} strokeWidth={2.2} />
            </span>
            <span>{t('dash.suspicious')}</span>
            <b>{sec.suspicious}</b>
            <Delta v={pctChange(sec.suspicious, sec.suspicious_prev)} invert />
          </div>
          <div className="secrow">
            <span style={{ color: 'var(--gold)' }}>
              <Icon name="clock" size={22} strokeWidth={2.2} />
            </span>
            <span>{t('dash.pendingOps')}</span>
            <b>{data.pending.total}</b>
            <a className="small right" href={href('/approvals')}>
              →
            </a>
          </div>
        </Panel>
      </div>

      <div className="small faint">{t('d.estimateNote')}</div>
      {sim && (
        <SimulatorModal batchId={sim.batchId} initialPct={sim.pct} onClose={() => setSim(null)} />
      )}
    </div>
  );
}

function Metric({
  value,
  label,
  icon,
  spark,
  color,
  plain,
  title,
}: {
  value: number | null;
  label: string;
  icon: string;
  spark: number[];
  color: string;
  plain?: boolean;
  title?: string;
}) {
  return (
    <div className="metric" title={title}>
      <div className="mv">
        {value === null ? '—' : `${plain ? '' : value > 0 ? '+' : ''}${value.toFixed(1)}%`}
      </div>
      <div className="ml">
        <Icon name={icon} size={16} style={{ color }} /> {label}
      </div>
      <div style={{ height: 48, marginTop: 6 }}>
        <Sparkline values={spark} color={color} height={48} />
      </div>
    </div>
  );
}

function GrowthBars() {
  return (
    <svg viewBox="0 0 120 110" width="84" height="80" aria-hidden>
      {[28, 46, 64, 88].map((h, i) => (
        <rect
          key={i}
          x={10 + i * 26}
          y={105 - h}
          width={18}
          height={h}
          rx={2}
          fill={i === 3 ? 'var(--primary)' : 'var(--gold)'}
          opacity={0.55 + i * 0.12}
        />
      ))}
      <path
        d="M6 78 C 40 70, 70 50, 108 12"
        stroke="var(--gold)"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M96 10 L110 10 L106 24"
        stroke="var(--gold)"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Shopping basket with groceries for the hero banner (drawn, no photo). */
function Basket() {
  return (
    <svg className="basket" viewBox="0 0 180 150" aria-hidden>
      <circle cx="62" cy="58" r="16" fill="#e53935" />
      <circle cx="90" cy="48" r="18" fill="#7cb342" />
      <path d="M104 24 q14 -18 30 -10 q-8 22 -28 30z" fill="#f4b400" />
      <circle cx="118" cy="58" r="15" fill="#fb8c00" />
      <ellipse cx="78" cy="40" rx="7" ry="22" transform="rotate(-25 78 40)" fill="#d7a35a" />
      <circle cx="140" cy="66" r="11" fill="#8e24aa" />
      <path
        d="M30 70 h130 l-14 58 a8 8 0 0 1 -8 6 H52 a8 8 0 0 1 -8 -6z"
        fill="color-mix(in srgb, var(--gold) 85%, #000)"
      />
      <path d="M30 70 h130" stroke="var(--gold)" strokeWidth="6" strokeLinecap="round" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <path
          key={i}
          d={`M${52 + i * 17} 80 v42`}
          stroke="rgba(0,0,0,.25)"
          strokeWidth="4"
          strokeLinecap="round"
        />
      ))}
      <path d="M20 66 l12 4" stroke="var(--gold)" strokeWidth="5" strokeLinecap="round" />
      <circle cx="62" cy="142" r="7" fill="#222" stroke="var(--gold)" strokeWidth="3" />
      <circle cx="132" cy="142" r="7" fill="#222" stroke="var(--gold)" strokeWidth="3" />
    </svg>
  );
}
