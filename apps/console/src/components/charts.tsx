'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/** Width of an element, kept up to date, so SVG charts draw at real pixels (text never stretches). */
function useWidth<T extends HTMLElement>(fallback = 600) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(
      ([e]) => e && setW(Math.max(120, Math.floor(e.contentRect.width))),
    );
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** A safe number: API values may arrive as strings (bigint) or be null; anything else becomes 0. */
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const clean = (values: readonly unknown[] | undefined) => (values ?? []).map(num);

/** An id usable inside url(#…): React's useId may contain ':' or '«»'. */
function useSvgId() {
  return useId().replace(/[^a-zA-Z0-9_-]/g, '');
}

/** 1, 2, 2.5 or 5 × 10^n: round steps for axis ticks. */
function niceStep(v: number): number {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

/** Averages a long daily series into `n` points, so small trend lines stay smooth. */
export function bucket(values: number[], n = 10): number[] {
  if (values.length <= n) return values;
  const size = values.length / n;
  return Array.from({ length: n }, (_, i) => {
    const part = values.slice(Math.floor(i * size), Math.floor((i + 1) * size));
    return part.reduce((a, b) => a + b, 0) / Math.max(1, part.length);
  });
}

function smooth(pts: (readonly [number, number])[]): string {
  return pts.reduce((d, [px, py], i) => {
    if (i === 0) return `M${px},${py}`;
    const [qx, qy] = pts[i - 1]!;
    const cx = (qx + px) / 2;
    return `${d} C${cx},${qy} ${cx},${py} ${px},${py}`;
  }, '');
}

export interface Series {
  label: string;
  values: number[];
  color?: string;
  /** dashed line without fill (comparison period) */
  ghost?: boolean;
}

/**
 * Smooth area chart with hover tooltip. Give either `values` (one series) or `series`.
 * The first series is filled; the others are drawn as lines.
 */
export function AreaChart({
  values,
  series,
  labels,
  height = 230,
  format = (n: number) => String(Math.round(n)),
  tip,
  stepped = false,
}: {
  /** draw steps instead of curves (prices change on a day and then stay) */
  stepped?: boolean;
  values?: number[];
  series?: Series[];
  labels?: string[];
  height?: number;
  format?: (n: number) => string;
  tip?: (i: number) => ReactNode;
}) {
  const id = useSvgId();
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const all: Series[] = (series ?? [{ label: '', values: values ?? [] }]).map((s) => ({ ...s, values: clean(s.values) }));
  const n = Math.max(0, ...all.map((s) => s.values.length));
  const h = height;
  const pad = { l: 44, r: 10, t: 14, b: 26 };
  const top = Math.max(0, ...all.flatMap((s) => s.values));
  const raw = top > 0 ? top : 3; // empty chart: 0..3 instead of repeated 1, 1, 0 ticks
  const lo = Math.min(0, ...all.flatMap((s) => s.values));
  const tickStep = niceStep((raw - lo) / 3);
  const max = Math.ceil(raw / tickStep) * tickStep;
  const min = Math.floor(lo / tickStep) * tickStep;
  const x = (i: number) => pad.l + (i * (w - pad.l - pad.r)) / Math.max(1, n - 1);
  const y = (v: number) => h - pad.b - ((v - min) / (max - min || 1)) * (h - pad.t - pad.b);
  const ticks: number[] = [];
  // Counted in whole steps, so 0.1 + 0.2 style rounding never adds an extra or odd-looking tick.
  for (let k = 0; min + k * tickStep <= max + tickStep / 2; k++) ticks.push(+(min + k * tickStep).toPrecision(12));
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 110))));
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - pad.l) / (w - pad.l - pad.r)) * (n - 1));
    setHover(i >= 0 && i < n ? i : null);
  };
  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}>
      <svg
        width={w}
        height={h}
        role="img"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        style={{ display: 'block' }}
      >
        <defs>
          <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop
              offset="0%"
              stopColor={all[0]?.color ?? 'color-mix(in srgb, var(--c1) 45%, var(--gold))'}
              stopOpacity="0.38"
            />
            <stop
              offset="100%"
              stopColor={all[0]?.color ?? 'color-mix(in srgb, var(--c1) 45%, var(--gold))'}
              stopOpacity="0.02"
            />
          </linearGradient>
        </defs>
        {ticks.map((tk) => (
          <g key={tk}>
            <line x1={pad.l} x2={w - pad.r} y1={y(tk)} y2={y(tk)} stroke="var(--grid)" />
            <text x={pad.l - 8} y={y(tk) + 4} fill="var(--muted)" fontSize="11" textAnchor="end">
              {format(tk)}
            </text>
          </g>
        ))}
        {labels?.map((l, i) =>
          i % step === 0 || (i === n - 1 && (n - 1) % step >= step / 2) ? (
            <g key={i}>
              <line x1={x(i)} x2={x(i)} y1={pad.t} y2={h - pad.b} stroke="var(--grid)" />
              <text
                x={x(i)}
                y={h - 7}
                fill="var(--muted)"
                fontSize="11"
                textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}
              >
                {l}
              </text>
            </g>
          ) : null,
        )}
        {[...all].reverse().map((s, ri) => {
          const si = all.length - 1 - ri;
          const color0 = s.color ?? (si === 0 ? 'var(--c1)' : 'var(--c2)');
          // A single day has no line to draw: show it as a dot.
          if (s.values.length === 1) return <circle key={s.label + si} cx={x(0)} cy={y(s.values[0]!)} r={4} fill={color0} />;
          if (s.values.length < 2) return null;
          const pts = s.values.map((v, i) => [x(i), y(v)] as const);
          const line = stepped ? pts.reduce((d, [px, py], i) => (i === 0 ? `M${px},${py}` : `${d} H${px} V${py}`), '') : smooth(pts);
          const color = s.color ?? (si === 0 ? 'var(--c1)' : 'var(--c2)');
          return (
            <g key={s.label + si}>
              {si === 0 && (
                <path
                  d={`${line} L${x(s.values.length - 1)},${y(Math.max(0, min))} L${x(0)},${y(Math.max(0, min))} Z`}
                  fill={`url(#g${id})`}
                />
              )}
              <path
                d={line}
                fill="none"
                stroke={color}
                strokeWidth={si === 0 ? 2.6 : 2}
                strokeDasharray={s.ghost ? '5 4' : undefined}
                strokeLinecap="round"
              />
            </g>
          );
        })}
        {hover !== null && (
          <g>
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={pad.t}
              y2={h - pad.b}
              stroke="var(--muted)"
              strokeDasharray="3 3"
            />
            {all.map((s, si) =>
              s.values[hover] !== undefined ? (
                <circle
                  key={si}
                  cx={x(hover)}
                  cy={y(s.values[hover]!)}
                  r={5}
                  fill={s.color ?? (si === 0 ? 'var(--c1)' : 'var(--c2)')}
                  stroke="var(--input)"
                  strokeWidth={2}
                />
              ) : null,
            )}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div
          className="chart-tip"
          style={{
            left: Math.min(w - 70, Math.max(70, x(hover))),
            top: y(Math.max(...all.map((s) => s.values[hover] ?? min))),
          }}
        >
          {tip ? (
            tip(hover)
          ) : (
            <>
              {labels?.[hover] && <div className="muted">{labels[hover]}</div>}
              {all.map((s, si) => s.values[hover] === undefined ? null : (
                <b key={si} style={{ fontSize: si ? 12 : 14 }}>
                  <i
                    style={{
                      display: 'inline-block',
                      width: 8,
                      height: 8,
                      borderRadius: 9,
                      marginRight: 6,
                      background: s.color ?? (si === 0 ? 'var(--c1)' : 'var(--c2)'),
                    }}
                  />
                  {format(s.values[hover] ?? 0)}
                </b>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

const PALETTE = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', '#f472b6', '#60a5fa'];

export function Donut({
  parts,
  size = 170,
  center,
}: {
  parts: { label: string; value: number }[];
  size?: number;
  center?: ReactNode;
}) {
  // Negative or broken values (e.g. a returns-heavy group) cannot be a slice of a ring.
  parts = parts.map((p) => ({ ...p, value: Math.max(0, num(p.value)) }));
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  const r = 52;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="row" style={{ gap: 22, flexWrap: 'nowrap', justifyContent: 'space-around' }}>
      <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
        <svg width={size} height={size} viewBox="0 0 140 140" role="img">
          <circle cx="70" cy="70" r={r} fill="none" stroke="var(--grid)" strokeWidth="22" />
          {parts.map((p, i) => {
            const len = (p.value / total) * c;
            if (len <= 0) return null;
            const el = (
              <circle
                key={i}
                cx="70"
                cy="70"
                r={r}
                fill="none"
                stroke={PALETTE[i % PALETTE.length]}
                strokeWidth="22"
                strokeDasharray={`${Math.max(0, len - (len > 2.4 ? 1.2 : 0))} ${c}`}
                strokeDashoffset={-acc}
                transform="rotate(-90 70 70)"
              />
            );
            acc += len;
            return el;
          })}
        </svg>
        {center && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              textAlign: 'center',
              fontWeight: 750,
              fontSize: 17,
              lineHeight: 1.2,
            }}
          >
            {center}
          </div>
        )}
      </div>
      <div className="chart-legend" style={{ minWidth: 0, flex: 1 }}>
        {parts.map((p, i) => (
          <div key={i}>
            <i style={{ background: PALETTE[i % PALETTE.length] }} />
            <span
              style={{
                flex: 1,
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {p.label}
            </span>
            <b>{Math.round((p.value / total) * 100)}%</b>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Small decorative trend line for KPI tiles and metric cards. */
export function Sparkline({
  values,
  color = 'var(--gold)',
  height = 46,
  width = 160,
  fill = true,
  bars = false,
  className,
  style,
}: {
  values: number[];
  color?: string;
  height?: number;
  width?: number;
  fill?: boolean;
  bars?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const id = useSvgId();
  const v0 = bucket(clean(values), bars ? 8 : 10);
  const v = v0.length > 1 ? v0 : v0.length === 1 ? [v0[0]!, v0[0]!] : [0, 0];
  // Bars start at zero (a bar's height is its amount); lines use the full height for the shape.
  const min = bars ? Math.min(0, ...v) : Math.min(...v);
  const max = Math.max(...v);
  const x = (i: number) => (i * width) / (v.length - 1);
  // A flat series (all equal) sits in the middle instead of on the floor.
  const y = (n: number) => (max === min ? height / 2 : height - 4 - ((n - min) / (max - min)) * (height - 10));
  if (bars) {
    const bw = width / v.length;
    return (
      <svg
        className={className}
        style={style}
        width="100%"
        height="100%"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        aria-hidden
      >
        {v.map((n, i) => (
          <rect
            key={i}
            x={i * bw + bw * 0.18}
            width={bw * 0.64}
            y={max === min ? height - 4 : y(n)}
            height={max === min ? 4 : height - y(n)}
            rx={2}
            fill={color}
            opacity={0.35 + (0.6 * i) / v.length}
          />
        ))}
      </svg>
    );
  }
  const line = smooth(v.map((n, i) => [x(i), y(n)] as const));
  return (
    <svg
      className={className}
      style={style}
      width="100%"
      height="100%"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={`s${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {fill && <path d={`${line} L${width},${height} L0,${height} Z`} fill={`url(#s${id})`} />}
      <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Bars({
  rows,
  format = (n: number) => String(n),
}: {
  rows: { label: string; value: number }[];
  format?: (n: number) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => num(r.value)));
  return (
    <div className="stack">
      {rows.map((r, i) => (
        <div
          key={i}
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(90px, 160px) 1fr auto',
            gap: 12,
            alignItems: 'center',
          }}
        >
          <span
            className="muted"
            style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {r.label}
          </span>
          <div className="bar">
            <span style={{ width: `${Math.max(0, Math.min(100, (num(r.value) / max) * 100))}%` }} />
          </div>
          <b className="small nowrap">{format(num(r.value))}</b>
        </div>
      ))}
    </div>
  );
}
