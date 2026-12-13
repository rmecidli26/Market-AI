'use client';
/**
 * Cover designs of the discount journal. "auto" picks one from today's date (and the holiday the AI engine
 * knows about); a manager can also choose any design by hand. All art is drawn here as inline SVG in a
 * 100 × 141 box (the A4 ratio), so it scales with the page and prints/exports the same everywhere.
 */
import { useId, type JSX } from 'react';
import { ProductArt } from './product-image';

export type CoverKey = 'classic' | 'newyear' | 'novruz' | 'women' | 'eid' | 'nature' | 'portrait' | 'valentine' | 'celebration' | 'photo' | 'neft' | 'children' | 'teacher' | 'national';
export type CoverChoice = CoverKey | 'auto';

export const COVER_KEYS: CoverKey[] = ['classic', 'newyear', 'valentine', 'women', 'novruz', 'eid', 'neft', 'children', 'teacher', 'national', 'nature', 'celebration', 'portrait'];
/** Designs that can be saved with a special day (they need no product or photo). */
export const EVENT_THEMES: CoverKey[] = ['classic', 'newyear', 'valentine', 'women', 'novruz', 'eid', 'neft', 'children', 'teacher', 'national', 'nature', 'celebration'];

/** Swatch shown on the picker button. */
export const COVER_SWATCH: Record<CoverKey, string> = {
  classic: 'linear-gradient(150deg,var(--sb1),var(--primary) 55%,var(--c1))',
  newyear: 'linear-gradient(160deg,#0a1d3f,#1b4a8f)',
  novruz: 'linear-gradient(160deg,#0f5a3a,#f2c230)',
  women: 'linear-gradient(160deg,#8e2a6b,#f08aa8)',
  eid: 'linear-gradient(160deg,#121a4a,#3a3f9a)',
  nature: 'linear-gradient(160deg,#134e2a,#7cc26a)',
  portrait: 'linear-gradient(160deg,var(--primary),var(--gold))',
  valentine: 'linear-gradient(160deg,#5a0b26,#e0486f)',
  celebration: 'linear-gradient(160deg,#3a1d6e,#e0603a)',
  photo: 'linear-gradient(160deg,#222,#777)',
  neft: 'linear-gradient(160deg,#06223f,#1385a8)',
  children: 'linear-gradient(160deg,#2b8fe6,#ffe27a)',
  teacher: 'linear-gradient(160deg,#12372c,#2c7a5f)',
  national: 'linear-gradient(180deg,#0092bc 0 33%,#e4002b 33% 66%,#3f9c35 66%)',
};

/** Which design fits a date: holidays first (with the AI engine's holiday name if it has one), then the calendar. */
export function autoCover(today: Date, holidayName?: string | null): CoverKey {
  const h = (holidayName ?? '').toLowerCase();
  if (h.includes('yeni il')) return 'newyear';
  if (h.includes('novruz')) return 'novruz';
  if (h.includes('8 mart')) return 'women';
  if (h.includes('ramazan') || h.includes('qurban')) return 'eid';
  const m = today.getMonth() + 1;
  const d = today.getDate();
  const md = m * 100 + d;
  if (md >= 1201 || md <= 105) return 'newyear'; // December 1 .. January 5
  if (md >= 205 && md <= 214) return 'valentine';
  if ((md >= 521 && md <= 528) || (md >= 609 && md <= 615) || (md >= 1103 && md <= 1109)) return 'national'; // May 28, June 15, Flag Day (Nov 9)
  if (md >= 529 && md <= 601) return 'children';
  if (md >= 914 && md <= 920) return 'neft';
  if (md >= 928 && md <= 1005) return 'teacher';
  if (md >= 215 && md <= 308) return 'women';
  if (md >= 309 && md <= 326) return 'novruz';
  return 'nature';
}

/**
 * The cover "designer": picks the design that fits a special day from its name (any language the shop uses).
 * Names it does not know get a festive confetti design whose colors come from the name itself.
 */
export function designCover(name: string): { cover: CoverKey; hue: number } {
  const n = name.toLocaleLowerCase('az');
  const hue = [...n].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  const is = (re: RegExp) => re.test(n);
  if (is(/yeni\s*il|new\s*year|новый\s*год|новогод/)) return { cover: 'newyear', hue };
  if (is(/sevgili|valentin|14\s*fevral|14\s*feb|влюблён|влюблен|валентин/)) return { cover: 'valentine', hue };
  if (is(/8\s*mart|qadın|qadin|analar|ana\s*gün|ana\s*gun|women|mother|8\s*марта|женск|мам/)) return { cover: 'women', hue };
  if (is(/novruz|nowruz|newruz|новруз/)) return { cover: 'novruz', hue };
  if (is(/ramazan|qurban|\beid\b|рамазан|курбан/)) return { cover: 'eid', hue };
  if (is(/neft|oil|нефт/)) return { cover: 'neft', hue };
  if (is(/uşaq|usaq|children|kids|дет/)) return { cover: 'children', hue };
  if (is(/müəllim|muellim|teacher|учител/)) return { cover: 'teacher', hue };
  if (is(/müstəqillik|mustaqillik|bayraq|respublika|independence|flag|независим|флаг|республик/)) return { cover: 'national', hue };
  if (is(/təbiət|tebiet|payız|payiz|meyvə|meyve|tərəvəz|terevez|fresh|eko|nature|природ|осен/)) return { cover: 'nature', hue };
  return { cover: 'celebration', hue };
}

/** Small deterministic "random" so the same page always draws the same snow, stars and petals. */
function rng(seed: number) {
  let s = (Math.imul(seed + 1, 2654435761) >>> 0) % 4294967296;
  for (let i = 0; i < 4; i++) s = (s * 1664525 + 1013904223) % 4294967296; // sequential seeds start correlated
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const star4 = (x: number, y: number, r: number) =>
  `M${x} ${y - r}L${x + r * 0.28} ${y - r * 0.28}L${x + r} ${y}L${x + r * 0.28} ${y + r * 0.28}L${x} ${y + r}L${x - r * 0.28} ${y + r * 0.28}L${x - r} ${y}L${x - r * 0.28} ${y - r * 0.28}Z`;

function Snow({ n, seed, fill = '#fff' }: { n: number; seed: number; fill?: string }) {
  const r = rng(seed);
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <circle key={i} cx={r() * 100} cy={r() * 141} r={0.3 + r() * 0.9} fill={fill} opacity={0.35 + r() * 0.55} />
      ))}
    </>
  );
}

function Sparkles({ n, seed, fill }: { n: number; seed: number; fill: string }) {
  const r = rng(seed);
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <path key={i} d={star4(r() * 100, r() * 90, 0.8 + r() * 1.8)} fill={fill} opacity={0.5 + r() * 0.5} />
      ))}
    </>
  );
}

function Flower({ x, y, r, petal, heart, n = 5 }: { x: number; y: number; r: number; petal: string; heart: string; n?: number }) {
  return (
    <g>
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        return <circle key={i} cx={x + Math.cos(a) * r * 0.62} cy={y + Math.sin(a) * r * 0.62} r={r * 0.46} fill={petal} />;
      })}
      <circle cx={x} cy={y} r={r * 0.3} fill={heart} />
    </g>
  );
}

function Leaf({ x, y, len, rot, fill, vein }: { x: number; y: number; len: number; rot: number; fill: string; vein: string }) {
  const w = len * 0.34;
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <path d={`M0 0C${w} ${-len * 0.3} ${w} ${-len * 0.75} 0 ${-len}C${-w} ${-len * 0.75} ${-w} ${-len * 0.3} 0 0Z`} fill={fill} />
      <path d={`M0 0L0 ${-len * 0.92}`} stroke={vein} strokeWidth={0.35} opacity={0.5} />
    </g>
  );
}

function Tulip({ x, y, h, petal, stem = '#2e9b4e' }: { x: number; y: number; h: number; petal: string; stem?: string }) {
  return (
    <g>
      <path d={`M${x} ${y}L${x} ${y - h}`} stroke={stem} strokeWidth={1.1} strokeLinecap="round" />
      <path d={`M${x} ${y - h * 0.35}C${x + 5} ${y - h * 0.5} ${x + 7} ${y - h * 0.2} ${x + 9} ${y - h * 0.1}C${x + 5} ${y - h * 0.3} ${x + 3} ${y - h * 0.3} ${x} ${y - h * 0.35}Z`} fill={stem} />
      <path d={`M${x - 3.4} ${y - h}C${x - 4.2} ${y - h - 4.5} ${x - 2} ${y - h - 6} ${x} ${y - h - 6.5}C${x + 2} ${y - h - 6} ${x + 4.2} ${y - h - 4.5} ${x + 3.4} ${y - h}C${x + 1.8} ${y - h + 1.6} ${x - 1.8} ${y - h + 1.6} ${x - 3.4} ${y - h}Z`} fill={petal} />
      <path d={`M${x - 1.1} ${y - h - 5.6}L${x} ${y - h - 6.5}L${x + 1.1} ${y - h - 5.6}L${x} ${y - h - 1}Z`} fill="#fff" opacity={0.25} />
    </g>
  );
}

function Gift({ x, y, w, h, box, ribbon }: { x: number; y: number; w: number; h: number; box: string; ribbon: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={0.8} fill={box} />
      <rect x={x + w / 2 - 1} y={y} width={2} height={h} fill={ribbon} />
      <rect x={x} y={y + h * 0.3} width={w} height={1.8} fill={ribbon} opacity={0.9} />
      <path d={`M${x + w / 2} ${y}C${x + w / 2 - 6} ${y - 6} ${x + w / 2 - 7} ${y - 1} ${x + w / 2} ${y}C${x + w / 2 + 7} ${y - 1} ${x + w / 2 + 6} ${y - 6} ${x + w / 2} ${y}Z`} fill={ribbon} />
    </g>
  );
}

function Lantern({ x, y, s, glow }: { x: number; y: number; s: number; glow: string }) {
  return (
    <g>
      <path d={`M${x} 0L${x} ${y}`} stroke="#d9b45a" strokeWidth={0.4} />
      <path d={`M${x - 2 * s} ${y}L${x + 2 * s} ${y}L${x + 1.4 * s} ${y + 2 * s}L${x - 1.4 * s} ${y + 2 * s}Z`} fill="#d9b45a" />
      <path d={`M${x - 3.4 * s} ${y + 2 * s}C${x - 5 * s} ${y + 7 * s} ${x - 3 * s} ${y + 11 * s} ${x} ${y + 13 * s}C${x + 3 * s} ${y + 11 * s} ${x + 5 * s} ${y + 7 * s} ${x + 3.4 * s} ${y + 2 * s}Z`} fill={glow} opacity={0.92} />
      <path d={`M${x - 1.4 * s} ${y + 13 * s}L${x + 1.4 * s} ${y + 13 * s}L${x} ${y + 15.5 * s}Z`} fill="#d9b45a" />
    </g>
  );
}

function Heart({ x, y, s, fill, rot = 0, shine = true }: { x: number; y: number; s: number; fill: string; rot?: number; shine?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
      <path d="M0 4C-7 -1 -6 -7 -2.6 -7C-1 -7 0 -6 0 -5C0 -6 1 -7 2.6 -7C6 -7 7 -1 0 4Z" fill={fill} />
      {shine && <ellipse cx={-2.6} cy={-4.4} rx={1.5} ry={0.8} transform="rotate(-30 -2.6 -4.4)" fill="#fff" opacity={0.45} />}
    </g>
  );
}

function Rose({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g>
      <path d={`M${x} ${y + r}Q${x + 3} ${y + r * 3} ${x - 1} ${y + r * 5}`} stroke="#1f7a3d" strokeWidth={1} fill="none" />
      <Leaf x={x - 0.5} y={y + r * 3.4} len={r * 1.8} rot={55} fill="#2a8f4a" vein="#fff" />
      <circle cx={x} cy={y} r={r} fill="#a50d33" />
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2 + 0.4;
        return <circle key={i} cx={x + Math.cos(a) * r * 0.5} cy={y + Math.sin(a) * r * 0.5} r={r * 0.55} fill={i % 2 ? '#d41b4c' : '#e8365f'} />;
      })}
      <circle cx={x} cy={y} r={r * 0.5} fill="#b50f3a" />
      <path d={`M${x - r * 0.3} ${y} a${r * 0.3} ${r * 0.3} 0 1 1 ${r * 0.6} 0 a${r * 0.16} ${r * 0.16} 0 1 1 ${-r * 0.3} 0`} stroke="#7a0a26" strokeWidth={0.45} fill="none" />
      <ellipse cx={x - r * 0.35} cy={y - r * 0.4} rx={r * 0.3} ry={r * 0.14} transform={`rotate(-35 ${x - r * 0.35} ${y - r * 0.4})`} fill="#fff" opacity={0.25} />
    </g>
  );
}

function Scene({ kind, hue = 220 }: { kind: CoverKey; hue?: number }) {
  const uid = useId().replace(/:/g, '');
  if (kind === 'valentine')
    return (
      <>
        <defs>
          <radialGradient id={`${uid}h`} cx="35%" cy="30%" r="80%">
            <stop offset="0" stopColor="#ff9bb3" />
            <stop offset="0.5" stopColor="#e0264f" />
            <stop offset="1" stopColor="#8f0f2e" />
          </radialGradient>
        </defs>
        <Sparkles n={14} seed={13} fill="#ffd6e2" />
        {Array.from({ length: 16 }, (_, i) => {
          const r = rng(40 + i);
          return <Heart key={i} x={r() * 96 + 2} y={r() * 80 + 4} s={0.35 + r() * 0.7} fill="#ffb3c6" rot={(r() - 0.5) * 50} shine={false} />;
        }).map((h, i) => <g key={i} opacity={0.22 + (i % 4) * 0.08}>{h}</g>)}
        <Heart x={72} y={118} s={6} fill={`url(#${uid}h)`} rot={10} />
        <Heart x={52} y={128} s={3.6} fill={`url(#${uid}h)`} rot={-14} />
        <Heart x={90} y={98} s={3} fill={`url(#${uid}h)`} rot={18} />
        <Rose x={22} y={122} r={8.5} />
        <Rose x={36} y={130} r={6} />
        <path d="M0 141V134Q25 128 50 135T100 132V141Z" fill="#3a0719" opacity={0.55} />
      </>
    );
  if (kind === 'celebration') {
    const r = rng(hue + 3);
    const pal = ['#ffd23f', '#ff5d8f', '#4cc9f0', '#80ed99', '#ffffff', '#ff9f1c'];
    return (
      <>
        {Array.from({ length: 70 }, (_, i) => (
          <rect key={i} x={r() * 100} y={r() * 141} width={1 + r() * 1.6} height={0.6 + r() * 1.2} fill={pal[i % pal.length]} opacity={0.75} transform={`rotate(${r() * 180} ${r() * 100} ${r() * 141})`} />
        ))}
        {[[18, 112, 0], [34, 104, 60], [82, 108, 120]].map(([x, y, o], i) => {
          const col = `hsl(${(hue + (o as number)) % 360} 85% 58%)`;
          return (
            <g key={i}>
              <path d={`M${x} ${(y as number) + 10}Q${(x as number) + 3} ${(y as number) + 24} ${x} ${(y as number) + 34}`} stroke="#fff" strokeWidth={0.35} fill="none" opacity={0.7} />
              <ellipse cx={x as number} cy={y as number} rx={8} ry={10} fill={col} />
              <ellipse cx={(x as number) - 2.6} cy={(y as number) - 3.6} rx={1.8} ry={3} transform={`rotate(25 ${(x as number) - 2.6} ${(y as number) - 3.6})`} fill="#fff" opacity={0.35} />
              <path d={`M${(x as number) - 1.2} ${(y as number) + 10}L${x} ${(y as number) + 11.6}L${(x as number) + 1.2} ${(y as number) + 10}Z`} fill={col} />
            </g>
          );
        })}
        <path d="M0 6Q25 22 50 6T100 8" stroke="#ffd23f" strokeWidth={1} fill="none" />
        <path d="M0 12Q25 28 50 12T100 14" stroke="#ff5d8f" strokeWidth={1} fill="none" />
        <Sparkles n={12} seed={hue + 9} fill="#fff3b0" />
      </>
    );
  }
  if (kind === 'neft') {
    const braces = [70, 82, 94, 106, 118];
    const xl = (y: number) => 76 - ((y - 62) / 62) * 8; // left leg x at height y
    const xr = (y: number) => 84 + ((y - 62) / 62) * 8;
    return (
      <>
        <defs>
          <linearGradient id={`${uid}sea`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0d6aa0" />
            <stop offset="1" stopColor="#052a47" />
          </linearGradient>
          <radialGradient id={`${uid}sun`}>
            <stop offset="0" stopColor="#ffd37a" />
            <stop offset="1" stopColor="#ff8a3c" stopOpacity={0} />
          </radialGradient>
        </defs>
        <Sparkles n={10} seed={31} fill="#cfe9ff" />
        <circle cx={38} cy={100} r={30} fill={`url(#${uid}sun)`} opacity={0.8} />
        <circle cx={38} cy={100} r={11} fill="#ffb347" />
        <rect x={0} y={100} width={100} height={41} fill={`url(#${uid}sea)`} />
        <ellipse cx={38} cy={105} rx={9} ry={1} fill="#ffd37a" opacity={0.7} />
        <ellipse cx={38} cy={110} rx={6} ry={0.9} fill="#ffd37a" opacity={0.5} />
        <ellipse cx={38} cy={116} rx={3.5} ry={0.8} fill="#ffd37a" opacity={0.35} />
        {/* platform and derrick */}
        <g stroke="#10151f" strokeWidth={1.1} fill="none" strokeLinecap="round">
          <path d="M70 134V124M94 134V124M82 134V124" />
          <path d={`M${xl(124)} 124L76 62L84 62L${xr(124)} 124`} />
          {braces.map((y) => (
            <g key={y}>
              <path d={`M${xl(y)} ${y}H${xr(y)}`} />
              <path d={`M${xl(y)} ${y}L${xr(y + 12)} ${y + 12}M${xr(y)} ${y}L${xl(y + 12)} ${y + 12}`} strokeWidth={0.7} />
            </g>
          ))}
        </g>
        <rect x={74.5} y={58} width={11} height={4.4} rx={0.8} fill="#10151f" />
        <rect x={60} y={121} width={40} height={4} rx={0.8} fill="#1b2230" />
        <rect x={64} y={114} width={10} height={7} fill="#c8482b" />
        <rect x={64} y={114} width={10} height={1.6} fill="#e8a13a" />
        {/* flare */}
        <path d="M66 122L52 108" stroke="#10151f" strokeWidth={1} />
        <path d="M52 108C48 103 51 99 52 95C54 99 57 100 55 105C54 107 53 108 52 108Z" fill="#ff7a1a" />
        <path d="M52 107C50 104 51.6 101.5 52 99.5C53 102 54.4 103 53.4 105.4Z" fill="#ffd23f" />
        <path d="M0 112Q12 108 25 112T50 112T75 112T100 112V141H0Z" fill="#0a5a86" opacity={0.55} />
        <path d="M0 124Q14 120 28 124T56 124T84 124T100 124V141H0Z" fill="#08456b" opacity={0.7} />
        <path d="M0 134Q16 130 32 134T64 134T100 134V141H0Z" fill="#052a47" opacity={0.85} />
      </>
    );
  }
  if (kind === 'children') {
    const rainbow = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#6366f1', '#a855f7'];
    return (
      <>
        {[[84, 12, 1], [22, 92, 0.9], [74, 86, 0.8]].map(([x, y, k], i) => (
          <g key={i} fill="#fff" opacity={0.92} transform={`translate(${x} ${y}) scale(${k})`}>
            <ellipse cx={0} cy={0} rx={10} ry={4} />
            <circle cx={-4} cy={-3} r={4.5} />
            <circle cx={3} cy={-4} r={5.5} />
          </g>
        ))}
        <Sparkles n={10} seed={51} fill="#fff6c2" />
        {rainbow.map((c, i) => (
          <path key={c} d={`M${100 - (62 - i * 4.6)} 141A${62 - i * 4.6} ${62 - i * 4.6} 0 0 1 ${100 + (62 - i * 4.6)} 141`} stroke={c} strokeWidth={4.6} fill="none" opacity={0.95} />
        ))}
        {[[16, 108, 0], [30, 118, 130], [44, 106, 250]].map(([x, y, o], i) => {
          const col = ['#ef4444', '#facc15', '#3b82f6'][i]!;
          return (
            <g key={i}>
              <path d={`M${x} ${(y as number) + 9}Q${(x as number) + 3} ${(y as number) + 20} ${x} ${(y as number) + 30}`} stroke="#fff" strokeWidth={0.4} fill="none" />
              <ellipse cx={x as number} cy={y as number} rx={7} ry={9} fill={col} />
              <ellipse cx={(x as number) - 2.4} cy={(y as number) - 3.2} rx={1.6} ry={2.6} transform={`rotate(25 ${(x as number) - 2.4} ${(y as number) - 3.2})`} fill="#fff" opacity={0.4} />
              <path d={`M${(x as number) - 1.2} ${(y as number) + 9}L${x} ${(y as number) + 10.6}L${(x as number) + 1.2} ${(y as number) + 9}Z`} fill={col} />
            </g>
          );
        })}
      </>
    );
  }
  if (kind === 'teacher')
    return (
      <>
        <rect x={1.5} y={1.5} width={97} height={138} rx={2} fill="none" stroke="#8b5a2b" strokeWidth={3} />
        <g fill="#fff" opacity={0.75} fontFamily="'Segoe Script','Comic Sans MS',cursive" fontSize={6}>
          <text x={10} y={96}>2 + 2 = 4</text>
          <text x={62} y={90}>A B C</text>
          <text x={14} y={108} fontSize={5}>E = mc²</text>
        </g>
        <Sparkles n={8} seed={61} fill="#fff" />
        {/* books */}
        <rect x={56} y={128} width={36} height={8} rx={0.8} fill="#d94f4f" />
        <rect x={56} y={134} width={36} height={1.6} fill="#fff" opacity={0.7} />
        <rect x={60} y={120} width={30} height={8} rx={0.8} fill="#4f8fd9" />
        <rect x={60} y={126} width={30} height={1.6} fill="#fff" opacity={0.7} />
        <rect x={58} y={112} width={27} height={8} rx={0.8} fill="#e8b84a" />
        <rect x={58} y={118} width={27} height={1.6} fill="#fff" opacity={0.7} />
        {/* apple */}
        <circle cx={70} cy={106} r={5.4} fill="#e04a3a" />
        <ellipse cx={68.2} cy={103.8} rx={1.4} ry={0.8} fill="#fff" opacity={0.4} />
        <path d="M70 100.8Q70 98 72 96.6" stroke="#5b3a1a" strokeWidth={0.7} fill="none" />
        <Leaf x={71} y={99} len={5} rot={50} fill="#4cae5c" vein="#fff" />
        {/* pencil */}
        <g transform="translate(14 128) rotate(-28)">
          <rect x={0} y={-2} width={36} height={4.4} fill="#f5c542" />
          <rect x={0} y={-2} width={36} height={1.3} fill="#fff" opacity={0.3} />
          <path d="M36 -2L44 0.2L36 2.4Z" fill="#f2d7b0" />
          <path d="M41 -0.6L44 0.2L41 1Z" fill="#333" />
          <rect x={-4} y={-2} width={4} height={4.4} fill="#e8738a" />
        </g>
      </>
    );
  if (kind === 'national') {
    const pts = Array.from({ length: 16 }, (_, i) => {
      const a = (i * Math.PI) / 8 - Math.PI / 2;
      const rr = i % 2 ? 3.2 : 5.4;
      return `${(84 + 8 + Math.cos(a) * rr).toFixed(2)},${(70 + Math.sin(a) * rr).toFixed(2)}`;
    }).join(' ');
    return (
      <>
        <circle cx={84} cy={70} r={14} fill="#fff" />
        <circle cx={88.6} cy={70} r={11.6} fill="#e4002b" />
        <polygon points={pts} fill="#fff" transform="translate(0 0)" />
        <Sparkles n={14} seed={71} fill="#ffffff" />
        <circle cx={14} cy={122} r={20} fill="#fff" opacity={0.07} />
        <circle cx={92} cy={128} r={26} fill="#fff" opacity={0.07} />
      </>
    );
  }
  if (kind === 'newyear')
    return (
      <>
        <Snow n={70} seed={11} />
        <Sparkles n={16} seed={5} fill="#ffd36b" />
        {/* far hills of snow */}
        <ellipse cx={20} cy={146} rx={64} ry={17} fill="#dbe8ff" opacity={0.95} />
        <ellipse cx={92} cy={148} rx={58} ry={19} fill="#f4f8ff" />
        {/* fir tree */}
        <g transform="translate(0 -2)">
          <rect x={77.6} y={130} width={5.2} height={8} fill="#6b4524" />
          <defs>
            <linearGradient id={`${uid}t`} x1="0" x2="1">
              <stop offset="0" stopColor="#0d5e38" />
              <stop offset="0.45" stopColor="#2bb36a" />
              <stop offset="1" stopColor="#0d5e38" />
            </linearGradient>
          </defs>
          <ellipse cx={80} cy={139} rx={26} ry={3} fill="#9db6df" opacity={0.7} />
          <path d="M80 91L66 111H94Z" fill={`url(#${uid}t)`} />
          <path d="M80 100L62 123H98Z" fill={`url(#${uid}t)`} />
          <path d="M80 110L58 137H102Z" fill={`url(#${uid}t)`} />
          <path d="M80 91L66 111H73Z" fill="#fff" opacity={0.08} />
          <path d="M63 118q7 3 10 0M85 119q7 3 12 0M70 134q9 3 14 0" stroke="#fff" strokeWidth={1.1} opacity={0.65} fill="none" strokeLinecap="round" />
          <path d="M67 108Q80 114 93 108" stroke="#ffd36b" strokeWidth={0.7} fill="none" />
          <path d="M63 121Q80 129 97 121" stroke="#ffd36b" strokeWidth={0.7} fill="none" />
          <path d="M60 134Q80 143 100 134" stroke="#ffd36b" strokeWidth={0.7} fill="none" />
          <path d={star4(80, 88.5, 5.2)} fill="#ffd36b" />
          {[[72, 112, '#e23b3b'], [88, 113, '#ffd36b'], [68, 125, '#ffd36b'], [80, 124, '#e23b3b'], [92, 126, '#4aa3ff'], [74, 136, '#4aa3ff'], [88, 137, '#e23b3b']].map(([x, y, c], i) => (
            <g key={i}>
              <circle cx={x as number} cy={y as number} r={1.6} fill={c as string} />
              <circle cx={(x as number) - 0.5} cy={(y as number) - 0.5} r={0.45} fill="#fff" opacity={0.7} />
            </g>
          ))}
        </g>
        <Gift x={36} y={124} w={11} h={11} box="#d63a3a" ribbon="#ffd36b" />
        <Gift x={48} y={128} w={9} h={9} box="#3b82d6" ribbon="#fff" />
        <Gift x={57} y={121} w={8} h={8} box="#2fa66a" ribbon="#ffd36b" />
      </>
    );
  if (kind === 'novruz')
    return (
      <>
        {/* sun */}
        <g transform="translate(84 20) scale(.8)">
          {Array.from({ length: 16 }, (_, i) => (
            <path key={i} d="M0 -17L2 -23L-2 -23Z" fill="#ffd54a" opacity={0.85} transform={`rotate(${(i * 360) / 16})`} />
          ))}
          <circle r={13} fill="#ffcf3f" />
          <circle r={9.5} fill="#ffe27a" />
        </g>
        <path d="M0 118Q30 104 60 114T100 108V141H0Z" fill="#1f8a4c" />
        <path d="M0 128Q34 116 66 126T100 120V141H0Z" fill="#157a3f" />
        {/* semeni (green wheat) in a dish */}
        <g>
          {Array.from({ length: 34 }, (_, i) => {
            const x = 60 + (i % 17) * 1.6 + (i > 16 ? 0.8 : 0);
            return <path key={i} d={`M${x} 128Q${x + (i % 3) - 1} ${116 - (i % 5)} ${x + (i % 4) - 1.5} ${108 - (i % 6) * 1.2}`} stroke={i % 2 ? '#7fd45a' : '#a6e86e'} strokeWidth={0.9} fill="none" strokeLinecap="round" />;
          })}
          <path d="M57 127H90L87 138H60Z" fill="#c8602a" />
          <path d="M57 127H90" stroke="#ffd54a" strokeWidth={1.2} />
        </g>
        {/* tulips */}
        <Tulip x={14} y={136} h={18} petal="#e63b3b" />
        <Tulip x={26} y={138} h={14} petal="#ffb703" />
        <Tulip x={38} y={135} h={20} petal="#e63b8a" />
        {/* painted eggs */}
        {[[48, 134, '#e63b3b'], [51.5, 137, '#ffd54a'], [45, 138, '#4aa3ff']].map(([x, y, c], i) => (
          <g key={i}>
            <ellipse cx={x as number} cy={y as number} rx={2.6} ry={3.4} fill={c as string} />
            <path d={`M${(x as number) - 2.4} ${y}Q${x} ${(y as number) + 1.2} ${(x as number) + 2.4} ${y}`} stroke="#fff" strokeWidth={0.5} fill="none" />
          </g>
        ))}
        <Sparkles n={8} seed={3} fill="#fff6c2" />
      </>
    );
  if (kind === 'women')
    return (
      <>
        <Sparkles n={10} seed={7} fill="#ffe3ee" />
        {/* soft petals */}
        {[[86, 22, 18], [12, 44, 11], [94, 70, 9]].map(([x, y, r], i) => (
          <circle key={i} cx={x as number} cy={y as number} r={r as number} fill="#fff" opacity={0.08} />
        ))}
        {/* mimosa sprigs */}
        {[0, 1, 2].map((k) => {
          const r = rng(20 + k);
          const bx = 60 + k * 16;
          return (
            <g key={k}>
              <path d={`M${bx} 141Q${bx + 6} 118 ${bx - 4 + k * 4} ${100 - k * 3}`} stroke="#3b9a58" strokeWidth={0.9} fill="none" />
              {Array.from({ length: 26 }, (_, i) => (
                <circle key={i} cx={bx - 4 + k * 4 + (r() - 0.5) * 14} cy={100 - k * 3 + r() * 22} r={1 + r() * 1.5} fill="#ffd23f" opacity={0.95} />
              ))}
            </g>
          );
        })}
        {/* big flowers */}
        <Flower x={44} y={127} r={11} petal="#ffd1e0" heart="#ffcf33" />
        <Flower x={58} y={135} r={7} petal="#fff" heart="#ffb3cd" />
        <Flower x={34} y={137} r={6} petal="#ffa8c6" heart="#fff3b0" />
        <Leaf x={50} y={141} len={13} rot={-30} fill="#2f9a56" vein="#fff" />
        <Leaf x={38} y={141} len={11} rot={25} fill="#2f9a56" vein="#fff" />
      </>
    );
  if (kind === 'eid')
    return (
      <>
        <Sparkles n={22} seed={9} fill="#ffe08a" />
        {/* crescent and star */}
        <g transform="translate(86 24) scale(.78)">
          <circle r={14} fill="#ffd36b" />
          <circle cx={6} cy={-3} r={12} fill="#1c2466" />
          <path d={star4(10, 6, 3.6)} fill="#ffd36b" />
        </g>
        <Lantern x={56} y={6} s={0.9} glow="#ffb347" />
        <Lantern x={67} y={16} s={0.75} glow="#ffd36b" />
        {/* skyline */}
        <path d="M0 141V122H8V114Q12 106 16 114V122H26V126H34V108L36 100L38 108V126H48V118Q58 96 68 118V126H78V110L80 102L82 110V126H92V118Q96 112 100 118V141Z" fill="#0b1040" />
        <path d="M0 141V130H100V141Z" fill="#070a2c" />
        {[18, 38, 58, 80, 92].map((x, i) => (
          <rect key={i} x={x} y={132} width={1.6} height={2.4} fill="#ffd36b" opacity={0.85} />
        ))}
      </>
    );
  if (kind === 'nature')
    return (
      <>
        {/* leaves climbing from the lower right */}
        <Leaf x={86} y={146} len={52} rot={-8} fill="#2f8f4a" vein="#fff" />
        <Leaf x={92} y={146} len={42} rot={22} fill="#4cae5c" vein="#fff" />
        <Leaf x={74} y={146} len={34} rot={-38} fill="#256f3c" vein="#fff" />
        <Leaf x={100} y={120} len={28} rot={-60} fill="#6fc66c" vein="#fff" />
        <Leaf x={10} y={146} len={30} rot={18} fill="#2f8f4a" vein="#fff" />
        <Leaf x={-2} y={140} len={26} rot={50} fill="#4cae5c" vein="#fff" />
        {/* fruit */}
        <g>
          <circle cx={58} cy={133} r={7} fill="#e04a3a" />
          <circle cx={55.5} cy={130.5} r={2} fill="#fff" opacity={0.28} />
          <path d="M58 126Q58 123 60 121" stroke="#5b3a1a" strokeWidth={0.8} fill="none" />
          <Leaf x={60} y={123} len={6} rot={50} fill="#4cae5c" vein="#fff" />
          <circle cx={46} cy={136} r={5.6} fill="#ff9a1f" />
          <circle cx={44} cy={134} r={1.5} fill="#fff" opacity={0.3} />
          <circle cx={68} cy={137} r={4.6} fill="#ffd23f" />
        </g>
        {/* droplets */}
        {[[18, 20], [84, 34], [90, 14], [10, 88]].map(([x, y], i) => (
          <path key={i} d={`M${x} ${y! - 3}C${x! + 2.6} ${y! + 1} ${x! + 2} ${y! + 3.6} ${x} ${y! + 3.6}C${x! - 2} ${y! + 3.6} ${x! - 2.6} ${y! + 1} ${x} ${y! - 3}Z`} fill="#fff" opacity={0.28} />
        ))}
      </>
    );
  return null;
}

const BACKGROUND: Record<CoverKey, string | undefined> = {
  classic: undefined,
  newyear: 'linear-gradient(175deg,#08193a 0%,#0f2c63 55%,#1b4a8f 100%)',
  novruz: 'linear-gradient(175deg,#0d6b57 0%,#2fa36b 55%,#9ad66a 100%)',
  women: 'linear-gradient(170deg,#7a1f63 0%,#c33d7d 55%,#f08aa8 100%)',
  eid: 'linear-gradient(175deg,#0e1450 0%,#232a78 55%,#3a3f9a 100%)',
  nature: 'linear-gradient(165deg,#0f4a2a 0%,#1f7a43 55%,#6fbf62 100%)',
  portrait: undefined,
  valentine: 'linear-gradient(172deg,#3d0720 0%,#a8123d 55%,#f0587f 100%)',
  celebration: undefined,
  photo: undefined,
  neft: 'linear-gradient(175deg,#06223f 0%,#0b4a7a 52%,#1385a8 100%)',
  children: 'linear-gradient(175deg,#2b8fe6 0%,#6cc5f5 55%,#ffe27a 100%)',
  teacher: 'linear-gradient(175deg,#12372c 0%,#1d5a47 60%,#2c7a5f 100%)',
  national: 'linear-gradient(180deg,#0092bc 0%,#0092bc 33%,#e4002b 33%,#e4002b 66%,#3f9c35 66%,#3f9c35 100%)',
};

export const coverBackground = (k: CoverKey, hue = 220, photo?: string | null) =>
  k === 'celebration'
    ? `linear-gradient(172deg,hsl(${hue} 55% 12%) 0%,hsl(${hue} 60% 26%) 55%,hsl(${hue} 65% 40%) 100%)`
    : k === 'photo' && photo
      ? `linear-gradient(180deg,rgba(0,0,0,.30),rgba(0,0,0,.68)),url("${photo}") center/cover no-repeat`
      : BACKGROUND[k];

/** The art layer behind the cover text. Classic keeps the soft circles of the admin theme. */
export function CoverArt({ kind, hue }: { kind: CoverKey; hue?: number }) {
  if (kind === 'photo') return null;
  if (kind === 'classic' || kind === 'portrait')
    return (
      <>
        <div className="jorb o1" />
        <div className="jorb o2" />
        <div className="jorb o3" />
      </>
    );
  return (
    <svg className="jscene" viewBox="0 0 100 141" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <Scene kind={kind} hue={hue} />
    </svg>
  );
}

export interface CoverHero {
  full_name: string;
  image_url?: string | null;
  current_price: number | string;
  proposed_price: number | string;
  discount_pct: number;
}

const azn = (q: number | string) => (Number(q) / 100).toFixed(2);

/** "Portrait" cover: the product with the deepest discount, shown big in a frame. */
export function PortraitHero({ hero }: { hero: CoverHero }): JSX.Element {
  return (
    <div className="jhero">
      <div className="jhero-badge">−{Math.round(hero.discount_pct)}%</div>
      <div className="jhero-img">
        {hero.image_url ? <img src={hero.image_url} alt="" /> : <ProductArt name={hero.full_name} size={120} />}
      </div>
      <div className="jhero-name">{hero.full_name.replace(/^DEMO\s+/, '')}</div>
      <div className="jhero-prices">
        <s>{azn(hero.current_price)}</s>
        <b>{azn(hero.proposed_price)}</b>
        <small>AZN</small>
      </div>
    </div>
  );
}
