'use client';
import { use, useEffect, useState } from 'react';
import { Logo } from '@/components/icons';
import { azn, formatDate, isLocale, LOCALES, translate, type Locale, type TKey } from '@/lib/i18n';

/** Public customer page: only approved, live discounts on sellable (never expired) batches. */
export default function Deals({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = use(params);
  const locale: Locale = isLocale(raw) ? raw : 'az';
  const t = (k: TKey) => translate(locale, k);
  const [store, setStore] = useState<string | null>(null);
  const [branch, setBranch] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setStore(
      new URLSearchParams(window.location.search).get('store') ??
        process.env.NEXT_PUBLIC_DEFAULT_STORE ??
        'DEMO',
    );
  }, []);
  useEffect(() => {
    if (!store) return;
    const p = new URLSearchParams({ ...(branch && { branch }), ...(q && { q }) });
    fetch(`/api/v1/public/stores/${encodeURIComponent(store)}/deals?${p}`)
      .then(async (r) => (r.ok ? setData(await r.json()) : setErr((await r.json()).message)))
      .catch((e) => setErr(String(e)));
  }, [store, branch, q]);
  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: '24px 20px 60px' }}>
      <header className="row" style={{ justifyContent: 'space-between', marginBottom: 28 }}>
        <div className="row" style={{ gap: 12 }}>
          <span style={{ color: 'var(--accent)' }}>
            <Logo size={36} />
          </span>
          <div>
            <h1>{data?.store?.name ?? 'Market AI'}</h1>
            {data?.store?.isDemo && <span className="badge demo">{t('c.demo')}</span>}
          </div>
        </div>
        <select
          value={locale}
          onChange={(e) =>
            (window.location.href = `/${e.target.value}/deals${window.location.search}`)
          }
          style={{ width: 'auto' }}
        >
          {LOCALES.map((l) => (
            <option key={l} value={l}>
              {l.toUpperCase()}
            </option>
          ))}
        </select>
      </header>
      <section className="card" style={{ marginBottom: 20, padding: 28 }}>
        <h1 style={{ fontSize: 32 }}>{t('cs.title')}</h1>
        <p className="muted" style={{ maxWidth: 640 }}>
          {t('cs.sub')}
        </p>
        <div className="row" style={{ marginTop: 14 }}>
          <select
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            style={{ width: 'auto', minWidth: 220 }}
          >
            <option value="">{t('cs.allStores')}</option>
            {data?.branches.map((b: any) => (
              <option key={b.code} value={b.code}>
                {b.name} {b.address ? `· ${b.address}` : ''}
              </option>
            ))}
          </select>
          <input
            placeholder={t('c.search')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ maxWidth: 320 }}
          />
        </div>
      </section>
      {err && <div className="notice bad">{err}</div>}
      {data && data.deals.length === 0 && <div className="empty">{t('cs.none')}</div>}
      <div className="grid g4">
        {data?.deals.map((d: any) => (
          <article key={d.id} className="card deal">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="pct">−{Math.round(d.discount_pct)}%</span>
              <span className="badge">{d.branch_name}</span>
            </div>
            <b>{d.full_name}</b>
            <div className="small muted">
              {d.group_name} {d.category ? `· ${d.category}` : ''}
            </div>
            <div className="row" style={{ alignItems: 'baseline' }}>
              <span className="new">{azn(d.proposed_price)}</span>
              <span className="old">{azn(d.current_price)}</span>
            </div>
            <div className="small">
              {t('cs.until')}: <b>{formatDate(d.expires_on)}</b> · {t('cs.left')}: {d.available}
            </div>
          </article>
        ))}
      </div>
      <p className="small faint" style={{ marginTop: 24 }}>
        {t('cs.reserveNote')}
      </p>
    </div>
  );
}
