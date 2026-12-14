'use client';
/**
 * Discount journal: the shop flyer built from the AI discount proposals. Pages are drawn in container-query
 * units (cqw), so one design serves the on-screen flip book and the A4 sheets of the PDF print, and it
 * wears the colors of the admin theme (CSS variables).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, Logo } from './icons';
import { CoverArt, coverBackground, PortraitHero, type CoverHero, type CoverKey } from './journal-covers';
import { PhotoOrArt } from './product-image';
import { useSession } from './session';

export interface JItem {
  id: string;
  variant_id: string;
  full_name: string;
  group_name?: string | null;
  image_url?: string | null;
  current_price: number | string;
  proposed_price: number | string;
  discount_pct: number;
  days_left: number;
  status: string;
}

export interface JMeta {
  store: string;
  date: string;
  count: number;
  holiday?: string | null;
  cover?: CoverKey;
  hero?: CoverHero | null;
  hue?: number;
  photo?: string | null;
  /** Title and sub-title written for a special day (replace the design's own). */
  title?: string | null;
  sub?: string | null;
}

export const PER_PAGE = 9;
const PW = 420; // page size on screen (A4 ratio)
const PH = 594;

export type JPageData =
  | { kind: 'cover' }
  | { kind: 'items'; items: JItem[]; no: number }
  | { kind: 'blank' }
  | { kind: 'back' };

export function buildPages(items: JItem[]): JPageData[] {
  const pages: JPageData[] = [{ kind: 'cover' }];
  for (let i = 0; i < items.length; i += PER_PAGE) pages.push({ kind: 'items', items: items.slice(i, i + PER_PAGE), no: pages.length + 1 });
  // A book has an even number of pages: pad before the back cover.
  if ((pages.length + 1) % 2) pages.push({ kind: 'blank' });
  pages.push({ kind: 'back' });
  return pages;
}

const clean = (s: string) => s.replace(/^DEMO\s+/, '');
const money = (q: number | string) => {
  const [w, c] = (Number(q) / 100).toFixed(2).split('.');
  return { w: w!, c: c! };
};

function Price({ v }: { v: number | string }) {
  const { w, c } = money(v);
  return (
    <>
      <b>{w}</b>
      <sup>{c}</sup>
      <small>AZN</small>
    </>
  );
}

function Head({ meta, title }: { meta: JMeta; title: string }) {
  return (
    <div className="jhead">
      <div className="jhl">
        <Logo className="jlogo xl" size={64} />
        <div>
          <div className="jbrand">Market AI</div>
          <div className="jtitle">{title}</div>
        </div>
      </div>
      <div className="jdate">{meta.date}</div>
    </div>
  );
}

export function JPage({ data, meta }: { data: JPageData; meta: JMeta }) {
  const { t } = useSession();
  if (data.kind === 'blank') return <div className="jpage jblank" />;
  const kind: CoverKey = meta.cover ?? 'classic';
  const own = ['newyear', 'novruz', 'women', 'eid', 'valentine', 'neft', 'children', 'teacher', 'national'].includes(kind); // these designs have their own title
  if (data.kind === 'cover')
    return (
      <div className={`jpage jcover cv-${kind}`} style={{ background: coverBackground(kind, meta.hue, meta.photo) }}>
        <CoverArt kind={kind} hue={meta.hue} />
        <div className="jbrand big">
          <Logo className="jlogo" size={64} /> Market AI
        </div>
        <div className="jbig">{meta.title ?? (own ? t(`j.cv.${kind}.title` as any) : t('j.coverTitle'))}</div>
        <div className="jcoversub">{meta.sub ?? (own ? t(`j.cv.${kind}.sub` as any) : t('j.coverSub'))}</div>
        <div className="jchips">
          <span>{meta.date}</span>
          <span>{t('j.products', { n: meta.count })}</span>
          {meta.holiday && <span>🎉 {meta.holiday}</span>}
        </div>
        {kind === 'portrait' && meta.hero && <PortraitHero hero={meta.hero} />}
        <div className="jstore">{meta.store}</div>
      </div>
    );
  if (data.kind === 'back')
    return (
      <div className={`jpage jcover jbackcover cv-${kind}`} style={{ background: coverBackground(kind, meta.hue, meta.photo) }}>
        <CoverArt kind={kind} hue={meta.hue} />
        <div className="jbrand big">
          <Logo className="jlogo" size={64} /> Market AI
        </div>
        <div className="jcoversub" style={{ marginTop: '6cqw' }}>{t('j.note')}</div>
        <div className="jstore">{meta.store}</div>
      </div>
    );
  return (
    <div className="jpage">
      <Head meta={meta} title={t('j.coverTitle')} />
      <div className="jribbon">{meta.holiday ? t('j.ribbonHoliday', { name: meta.holiday }) : t('j.ribbon')}</div>
      <div className="jgrid">
        {data.items.map((it) => (
          <div className="jcard" key={it.id}>
            <div className="jbadge">
              <span>
                −{Math.round(it.discount_pct)}%
                <small>{t('j.discountWord')}</small>
              </span>
            </div>
            <div className="jold">{(Number(it.current_price) / 100).toFixed(2)}</div>
            <div className="jimg">
              <PhotoOrArt name={it.full_name} url={it.image_url} size={64} wrapArt />
            </div>
            <div className="jname">{clean(it.full_name)}</div>
            <div className="jprice">
              <Price v={it.proposed_price} />
            </div>
          </div>
        ))}
      </div>
      <div className="jfoot">
        <span>{t('j.note')}</span>
        <b>{data.no}</b>
      </div>
    </div>
  );
}

/** The on-screen flip book: leaves turn like pages, cover first, back cover last. */
export function Book({ pages, meta }: { pages: JPageData[]; meta: JMeta }) {
  const { t } = useSession();
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [turned, setTurned] = useState(0);
  const leaves = pages.length / 2;

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const fit = () => setScale(Math.max(0.35, Math.min(1.35, (el.clientWidth - 16) / (2 * PW))));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const flip = useCallback((d: number) => setTurned((x) => Math.max(0, Math.min(leaves, x + d))), [leaves]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowRight') flip(1);
      if (e.key === 'ArrowLeft') flip(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flip]);

  // Closed book shows only the cover (centered); open spreads are centered; the last turn centers the back cover.
  const shift = turned === 0 ? (-PW * scale) / 2 : turned === leaves ? (PW * scale) / 2 : 0;
  const left = turned === 0 ? '' : String(turned * 2);
  const right = turned === leaves ? '' : String(turned * 2 + 1);
  return (
    <div>
      <div className="jbook-wrap" ref={wrap} style={{ height: PH * scale + 28 }}>
        <div className="jbook-pos" style={{ width: 2 * PW * scale, height: PH * scale, transform: `translateX(${shift}px)` }}>
          <div className="jbook" style={{ width: 2 * PW, height: PH, transform: `scale(${scale})`, ['--jw' as string]: `${PW}px`, ['--jh' as string]: `${PH}px` }}>
            {Array.from({ length: leaves }, (_, k) => {
              const flipped = k < turned;
              return (
                <div
                  key={k}
                  className={`jleaf ${flipped ? 'flipped' : ''}`}
                  style={{ zIndex: flipped ? 100 + k : leaves - k }}
                  onClick={() => (flipped ? k === turned - 1 && flip(-1) : k === turned && flip(1))}
                >
                  <div className="jface front">
                    <JPage data={pages[2 * k]!} meta={meta} />
                  </div>
                  <div className="jface back">
                    <JPage data={pages[2 * k + 1]!} meta={meta} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="row" style={{ justifyContent: 'center', gap: 12 }}>
        <button className="btn sm" disabled={turned === 0} onClick={() => flip(-1)}>
          <span style={{ display: 'inline-block', transform: 'rotate(180deg)' }}><Icon name="arrow" size={14} /></span> {t('j.prev')}
        </button>
        <span className="small muted">{t('j.pageOf', { p: [left, right].filter(Boolean).join('–'), n: pages.length })}</span>
        <button className="btn sm" disabled={turned === leaves} onClick={() => flip(1)}>
          {t('j.next')} <Icon name="arrow" size={14} />
        </button>
      </div>
    </div>
  );
}

/** Off-screen copy of every page as an A4 sheet; only this is visible when printing ("Save as PDF"). */
export function PrintSheets({ pages, meta }: { pages: JPageData[]; meta: JMeta }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const el = document.createElement('div');
    el.className = 'journal-print-root';
    document.body.appendChild(el);
    setHost(el);
    return () => {
      document.body.removeChild(el);
    };
  }, []);
  if (!host) return null;
  return createPortal(
    pages
      .filter((p) => p.kind !== 'blank')
      .map((p, i) => (
        <div className="jsheet" key={i}>
          <JPage data={p} meta={meta} />
        </div>
      )),
    host,
  );
}
