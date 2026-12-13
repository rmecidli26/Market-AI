'use client';
import { useEffect, useState } from 'react';
import { AreaChart } from '@/components/charts';
import { Icon } from '@/components/icons';
import { OffersTable } from '@/components/offers-table';
import { ProductImage } from '@/components/product-image';
import { useData, useSession } from '@/components/session';
import { BranchSelect, Card, Empty, ErrorBox, Loading, NoAccess, PageHead } from '@/components/ui';
import { azn, formatDate } from '@/lib/i18n';

const WEEKDAYS: Record<string, string[]> = {
  az: ['Bazar ertəsi', 'Çərşənbə axşamı', 'Çərşənbə', 'Cümə axşamı', 'Cümə', 'Şənbə', 'Bazar'],
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  ru: ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'],
};
const whole = (q: number | string) => `${Math.round(Number(q) / 100).toLocaleString('en-US')} AZN`;
const pct = (now: number, prev: number) => (prev > 0 ? ((now - prev) / prev) * 100 : null);

function Stat({ icon, label, value, note, delta }: { icon: string; label: string; value: string; note?: string; delta?: number | null }) {
  return (
    <div className="card kpi" style={{ padding: '14px 16px' }}>
      <div className="ico">
        <Icon name={icon} size={21} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="label">{label}</div>
        <div className="value" style={{ fontSize: 20 }}>
          {value}
        </div>
        {delta !== undefined && delta !== null && (
          <div className={`delta ${delta >= 0 ? 'up' : 'down'}`}>
            {delta >= 0 ? '▲ +' : '▼ '}
            {delta.toFixed(1)}%
          </div>
        )}
        {note && <div className="small faint">{note}</div>}
      </div>
    </div>
  );
}

export default function Analytics() {
  const { t, can, href, locale } = useSession();
  // ?q=cola opens the page already filtered (links from products and the top search).
  const [input, setInput] = useState('');
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const q = sp.get('q');
    if (q) setInput(q);
    // ?branch=<id> opens the page for that branch (the Branches page links here).
    const br = sp.get('branch');
    if (br) setBranch(br);
  }, []);
  const [term, setTerm] = useState('');
  const [branch, setBranch] = useState('');
  const [days, setDays] = useState(90);
  const [metric, setMetric] = useState<'units' | 'revenue' | 'profit'>('units');
  const [all, setAll] = useState(false);
  const branches = useData<any[]>('/branches');
  const meta = useData<any>('/catalog/meta');
  // Search as you type (short pause), so the page reacts without a button.
  useEffect(() => {
    const id = setTimeout(() => setTerm(input.trim()), 350);
    return () => clearTimeout(id);
  }, [input]);
  const qs = new URLSearchParams({ days: String(days), ...(term && { q: term }), ...(branch && { branchId: branch }) });
  const { data, error, loading, reload } = useData<any>(can('report.view') ? `/analytics/products?${qs}` : null, [term, branch, days]);
  if (!can('report.view')) return <NoAccess />;

  const tot = data?.totals;
  const maxVariant = Math.max(1, ...(data?.variants ?? []).map((v: any) => Number(v.revenue)));
  const maxBranch = Math.max(1, ...(data?.byBranch ?? []).map((b: any) => Number(b.revenue)));
  const maxDow = Math.max(1, ...(data?.byWeekday ?? []).map((d: any) => d.avgUnits));
  const rowsDesc = data ? [...data.daily].reverse() : [];
  const groups: any[] = meta.data?.groups ?? [];
  // Daily shelf price of the (up to 4) best-selling matched products, from the price history.
  const dayLabels: string[] = data ? data.daily.map((d: any) => formatDate(d.day).slice(0, 5)) : [];
  const priceSeries: { name: string; values: number[] }[] =
    data?.prices?.length && data.variants.length <= 12
      ? data.variants.slice(0, 4).map((v: any) => {
          const hist = data.prices.filter((p: any) => p.variant_id === v.id);
          return {
            name: v.full_name.replace(/^DEMO\s+/, ''),
            values: data.daily.map((d: any) => {
              const end = new Date(d.day).getTime() + 86_400_000 - 1;
              const h = [...hist].reverse().find((p: any) => new Date(p.valid_from).getTime() <= end);
              return Number(h?.price ?? hist[0]?.price ?? v.selling_price) / 100;
            }),
          };
        })
      : [];

  return (
    <>
      <PageHead title={t('an2.title')} sub={t('an2.sub')}>
        <a className="btn" href="/api/v1/import/export/batches.xlsx">
          <Icon name="download" size={16} /> {t('an.export')}
        </a>
      </PageHead>

      <Card>
        <div className="row" style={{ flexWrap: 'nowrap', gap: 12 }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Icon name="search" size={19} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={t('an2.search')} style={{ paddingLeft: 44, fontSize: 15, padding: '12px 14px 12px 44px' }} />
          </div>
          <div className="tabs">
            {[30, 60, 90].map((n) => (
              <button key={n} className={days === n ? 'on' : ''} onClick={() => setDays(n)}>
                {t('dash.daysN', { n })}
              </button>
            ))}
          </div>
          <BranchSelect value={branch} onChange={setBranch} branches={branches.data ?? []} />
        </div>
        <div className="row" style={{ marginTop: 12, gap: 8 }}>
          <button className={`badge ${!term ? 'accent' : ''}`} style={{ cursor: 'pointer', padding: '5px 12px' }} onClick={() => setInput('')}>
            {t('an2.all')}
          </button>
          {groups.slice(0, 12).map((g) => (
            <button key={g.id} className={`badge ${term.toLowerCase() === String(g.name).toLowerCase() ? 'accent' : ''}`} style={{ cursor: 'pointer', padding: '5px 12px' }} onClick={() => setInput(g.name)}>
              {g.name}
            </button>
          ))}
        </div>
      </Card>

      <div style={{ height: 18 }} />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && data.variants.length === 0 && <Empty>{t('an2.none')}</Empty>}
      {data && data.variants.length > 0 && (
        <div className="grid" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .2s' }}>
          <div className="grid g3">
            <Stat icon="cart" label={t('an2.unitsSold')} value={`${tot.units.toLocaleString('en-US')} ${t('dash.units')}`} delta={pct(tot.units, data.prev.units)} note={`${t('an2.perDay')}: ${(tot.units / data.days).toFixed(1)}`} />
            <Stat icon="wallet" label={t('an2.revenue')} value={whole(tot.revenue)} delta={pct(tot.revenue, Number(data.prev.revenue))} note={`${t('an2.discount')}: ${whole(tot.discount)}`} />
            <Stat
              icon="trend"
              label={t('an2.profit')}
              value={whole(tot.profit)}
              delta={pct(tot.profit, Number(data.prev.profit))}
              note={`${tot.revenue > 0 ? ((tot.profit / tot.revenue) * 100).toFixed(1) : '0'}% ${t('an2.margin')}`}
            />
            <Stat icon="cube" label={t('an2.stock')} value={`${tot.stock.toLocaleString('en-US')} ${t('dash.units')}`} note={`${data.variants.length} ${t('an2.byVariant').toLowerCase()}`} />
            <Stat icon="discount" label={t('an2.offers')} value={azn(data.offers.profit)} note={t('an2.offersNote', { n: data.offers.count })} />
            <Stat icon="calendar" label={t('an2.perDay')} value={whole(tot.revenue / data.days)} note={`${tot.activeDays}/${data.days} ${t('c.days')}`} />
          </div>

          <Card
            title={
              <>
                <Icon name="chart" size={19} /> {t('an2.daily')}
              </>
            }
            sub={data.term ? `«${data.term}»` : t('an2.all')}
            actions={
              <div className="tabs">
                {(['units', 'revenue', 'profit'] as const).map((m) => (
                  <button key={m} className={metric === m ? 'on' : ''} onClick={() => setMetric(m)}>
                    {t(m === 'units' ? 'an2.units' : m === 'revenue' ? 'an2.revenue' : 'an2.profit')}
                  </button>
                ))}
              </div>
            }
          >
            <AreaChart
              height={260}
              series={[{ label: '', values: data.daily.map((d: any) => (metric === 'units' ? d.units : Number(d[metric]) / 100)) }]}
              labels={data.daily.map((d: any) => formatDate(d.day).slice(0, 5))}
              format={(n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : n.toFixed(0))}
              tip={(i) => {
                const d = data.daily[i];
                return (
                  <>
                    <div className="muted">
                      {formatDate(d.day)} · {WEEKDAYS[locale]?.[d.dow - 1]}
                    </div>
                    <b>
                      {d.units} {t('dash.units')}
                    </b>
                    <div>
                      {t('an2.revenue')}: {azn(d.revenue)}
                    </div>
                    <div>
                      {t('an2.profit')}: {azn(d.profit)}
                    </div>
                  </>
                );
              }}
            />
            <div className="chart-note">{t('an2.noteDaily')}</div>
          </Card>

          {priceSeries.length > 0 && (
            <Card
              title={
                <>
                  <Icon name="discount" size={19} /> {t('an2.priceHistory')}
                </>
              }
              sub={t('an2.priceNote')}
            >
              <AreaChart
                height={220}
                stepped
                series={priceSeries.map((p, i) => ({ label: p.name, values: p.values, color: `var(--c${(i % 4) + 1})` }))}
                labels={dayLabels}
                format={(n) => n.toFixed(2)}
                tip={(i) => (
                  <>
                    <div className="muted">{dayLabels[i]}</div>
                    {priceSeries.map((p) => (
                      <div key={p.name}>
                        {p.name}: <b>{p.values[i]!.toFixed(2)} AZN</b>
                      </div>
                    ))}
                  </>
                )}
              />
              <div className="row" style={{ gap: 14, marginTop: 8 }}>
                {priceSeries.map((p, i) => (
                  <span key={p.name} className="small">
                    <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: `var(--c${(i % 4) + 1})`, marginRight: 6 }} />
                    {p.name}
                  </span>
                ))}
              </div>
            </Card>
          )}

          <div className="grid g-main">
            <Card title={t('an2.byVariant')}>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('c.product')}</th>
                      <th className="right">{t('an2.price')}</th>
                      <th className="right">{t('an2.units')}</th>
                      <th className="right">{t('an2.revenue')}</th>
                      <th className="right">{t('an2.profit')}</th>
                      <th className="right">{t('an2.stock')}</th>
                      <th style={{ width: 120 }}>{t('an2.share')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.variants.map((v: any) => (
                      <tr key={v.id} className="click" onClick={() => (window.location.href = href(`/products/${v.id}`))}>
                        <td>
                          <div className="row" style={{ flexWrap: 'nowrap', gap: 10, minWidth: 230 }}>
                            <ProductImage name={v.full_name} url={v.image_url} />
                            <div>
                              <b>{v.full_name.replace(/^DEMO\s+/, '')}</b>
                              <div className="small faint">{v.group_name}</div>
                            </div>
                          </div>
                        </td>
                        <td className="right nowrap">
                          <PriceChange then={Number(v.price_then)} now={Number(v.selling_price)} label={t('an2.priceThen', { n: data.days })} />
                        </td>
                        <td className="right">{v.units.toLocaleString('en-US')}</td>
                        <td className="right">{azn(v.revenue)}</td>
                        <td className="right up">{azn(v.profit)}</td>
                        <td className="right">{v.stock}</td>
                        <td title={t('an2.shareHint')}>
                          <div className="small right nowrap">
                            {tot.revenue ? ((Number(v.revenue) / tot.revenue) * 100).toFixed(1) : '0.0'}%
                          </div>
                          <div className="bar">
                            <span style={{ width: `${(Number(v.revenue) / maxVariant) * 100}%` }} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <div className="grid" style={{ position: 'sticky', top: 16, alignSelf: 'start' }}>
              <Card title={t('an2.byBranch')}>
                <div className="stack">
                  {data.byBranch.map((b: any) => (
                    <div key={b.id}>
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <b className="small">{String(b.name).replace(/^DEMO\s+/, '')}</b>
                        <span className="small">
                          {b.units} {t('dash.units')} · <b>{whole(b.revenue)}</b>
                        </span>
                      </div>
                      <div className="bar" style={{ marginTop: 5 }}>
                        <span style={{ width: `${(Number(b.revenue) / maxBranch) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
              <Card title={t('an2.byWeekday')}>
                <div className="stack" style={{ gap: 7 }}>
                  {data.byWeekday.map((d: any) => (
                    <div key={d.dow} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 44px', gap: 10, alignItems: 'center' }}>
                      <span className="small muted">{WEEKDAYS[locale]?.[d.dow - 1]}</span>
                      <div className="bar gold">
                        <span style={{ width: `${(d.avgUnits / maxDow) * 100}%` }} />
                      </div>
                      <b className="small right">{d.avgUnits.toFixed(0)}</b>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          </div>

          {data.offers.items?.length > 0 && (
            <Card
              title={
                <>
                  <Icon name="discount" size={19} /> {t('a2.offersTitle')}
                </>
              }
              actions={
                <a className="btn sm" href={href('/discounts')}>
                  {t('nav.discounts')} <Icon name="arrow" size={14} />
                </a>
              }
            >
              <OffersTable rows={data.offers.items} showStatus />
            </Card>
          )}

          <Card title={t('an2.table')} sub={t('an2.profitNote')}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('an2.date')}</th>
                    <th>{t('an2.weekday')}</th>
                    <th className="right">{t('an2.units')}</th>
                    <th className="right">{t('an2.revenue')}</th>
                    <th className="right">{t('an2.discount')}</th>
                    <th className="right">{t('an2.profit')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(all ? rowsDesc : rowsDesc.slice(0, 14)).map((d: any) => (
                    <tr key={d.day}>
                      <td>{formatDate(d.day)}</td>
                      <td className="muted">{WEEKDAYS[locale]?.[d.dow - 1]}</td>
                      <td className="right">
                        <b>{d.units}</b>
                      </td>
                      <td className="right">{azn(d.revenue)}</td>
                      <td className="right muted">{Number(d.discount) ? azn(d.discount) : '—'}</td>
                      <td className="right up">{azn(d.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!all && rowsDesc.length > 14 && (
              <div className="row" style={{ justifyContent: 'center', marginTop: 10 }}>
                <button className="btn sm" onClick={() => setAll(true)}>
                  {t('an2.showAll')} ({rowsDesc.length})
                </button>
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

function PriceChange({ then, now, label }: { then: number; now: number; label: string }) {
  const d = then > 0 ? ((now - then) / then) * 100 : 0;
  return (
    <span title={`${label}: ${azn(then)} → ${azn(now)}`}>
      <b>{azn(now)}</b>
      {Math.abs(d) >= 0.5 && (
        <span className={`small ${d > 0 ? 'down' : 'up'}`} style={{ marginLeft: 6 }}>
          {d > 0 ? '▲' : '▼'} {Math.abs(d).toFixed(0)}%
        </span>
      )}
      {Math.abs(d) >= 0.5 && (
        <div className="small faint nowrap">
          {label}: {azn(then)}
        </div>
      )}
    </span>
  );
}
