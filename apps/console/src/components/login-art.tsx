'use client';
/**
 * Picture next to the sign-in form. If the company puts its own photo at `public/login-hero.jpg` it is shown;
 * otherwise a drawn business scene (city skyline, analytics dashboard, growth chart) is shown.
 * No outside images are loaded.
 */
import { useId, useState } from 'react';

const GOLD = '#e0a85c';

function Building({ x, w, h, shade, lit }: { x: number; w: number; h: number; shade: string; lit: number }) {
  const rows = Math.floor((h - 14) / 16);
  const cols = Math.max(1, Math.floor((w - 8) / 12));
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const on = ((r * 7 + c * 13 + lit) % 5) < 2;
      cells.push(
        <rect
          key={`${r}-${c}`}
          x={x + 6 + c * 12}
          y={440 - h + 8 + r * 16}
          width={6}
          height={8}
          rx={1}
          fill={on ? GOLD : '#fff'}
          opacity={on ? 0.85 : 0.1}
        />,
      );
    }
  }
  return (
    <g>
      <rect x={x} y={440 - h} width={w} height={h} fill={shade} />
      {cells}
    </g>
  );
}

export function LoginArt({ alt }: { alt: string }) {
  const id = useId().replace(/:/g, '');
  const [photo, setPhoto] = useState(false);
  const bars = [38, 52, 44, 68, 60, 84, 96];
  const pts = [
    [0, 74],
    [1, 62],
    [2, 66],
    [3, 48],
    [4, 52],
    [5, 30],
    [6, 14],
  ];
  const bx = (i: number) => 22 + i * 40;
  const line = pts.map(([i, y], k) => `${k ? 'L' : 'M'}${bx(i) + 11} ${y + 168}`).join(' ');
  return (
    <div className="login-art">
      {/* The company's own photo, if it was added; hidden (and not shown as broken) when the file is missing. */}
      <img src="/login-hero.jpg" alt={alt} hidden={!photo} onLoad={() => setPhoto(true)} onError={() => setPhoto(false)} />
      {!photo && (
        <svg viewBox="0 0 600 440" role="img" aria-label={alt}>
          <defs>
            <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#1d3b66" />
              <stop offset="1" stopColor="#0f2547" />
            </linearGradient>
            <linearGradient id={`${id}win`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="1" stopColor="#eaf0f8" />
            </linearGradient>
            <linearGradient id={`${id}area`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={GOLD} stopOpacity="0.35" />
              <stop offset="1" stopColor={GOLD} stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width="600" height="440" fill={`url(#${id}sky)`} />
          <circle cx="500" cy="70" r="46" fill="#fff" opacity="0.06" />
          <circle cx="500" cy="70" r="26" fill="#fff" opacity="0.08" />

          {/* skyline */}
          <Building x={0} w={64} h={150} shade="#16305a" lit={1} />
          <Building x={58} w={48} h={110} shade="#1a3866" lit={3} />
          <Building x={100} w={70} h={190} shade="#142b52" lit={2} />
          <Building x={430} w={60} h={170} shade="#142b52" lit={4} />
          <Building x={484} w={52} h={120} shade="#1a3866" lit={0} />
          <Building x={530} w={70} h={200} shade="#16305a" lit={5} />
          <rect y="410" width="600" height="30" fill="#0b1c3a" />

          {/* dashboard window */}
          <g>
            <rect x="120" y="52" width="360" height="300" rx="16" fill="#000" opacity="0.25" transform="translate(0 10)" />
            <rect x="120" y="52" width="360" height="300" rx="16" fill={`url(#${id}win)`} />
            <path d="M120 68a16 16 0 0 1 16-16h328a16 16 0 0 1 16 16v18H120z" fill="#0f2547" />
            <circle cx="140" cy="69" r="4" fill="#ff6b6b" />
            <circle cx="154" cy="69" r="4" fill={GOLD} />
            <circle cx="168" cy="69" r="4" fill="#4cc38a" />
            <rect x="200" y="63" width="120" height="12" rx="6" fill="#fff" opacity="0.14" />

            {/* KPI cards */}
            {[
              ['#1d3b66', 'M0 0'],
              [GOLD, 'M0 0'],
              ['#2f9e8f', 'M0 0'],
            ].map(([c], i) => (
              <g key={i} transform={`translate(${136 + i * 110} 98)`}>
                <rect width="100" height="48" rx="10" fill="#fff" stroke="#d9e2ee" />
                <rect x="10" y="10" width="34" height="6" rx="3" fill="#b8c6da" />
                <rect x="10" y="24" width="54" height="12" rx="4" fill={c} />
                <path d="M74 34l8-8 6 5 6-9" fill="none" stroke={c} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </g>
            ))}

            {/* chart panel */}
            <rect x="136" y="156" width="328" height="180" rx="12" fill="#fff" stroke="#d9e2ee" />
            <rect x="150" y="168" width="80" height="7" rx="3.5" fill="#b8c6da" />
            <g transform="translate(136 0)">
              {[0, 1, 2].map((i) => (
                <line key={i} x1="14" x2="314" y1={196 + i * 38} y2={196 + i * 38} stroke="#e5ecf5" />
              ))}
              {bars.map((h, i) => (
                <rect key={i} x={bx(i) - 6} y={328 - h * 1.2} width="22" height={h * 1.2} rx="5" fill="#1d3b66" opacity={i === 6 ? 1 : 0.78} />
              ))}
              <path d={`${line} L${bx(6) + 11} 328 L${bx(0) + 11} 328 Z`} fill={`url(#${id}area)`} />
              <path d={line} fill="none" stroke={GOLD} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
              {pts.map(([i, y]) => (
                <circle key={i} cx={bx(i) + 11} cy={y + 168} r="4.5" fill="#fff" stroke={GOLD} strokeWidth="2.5" />
              ))}
            </g>
          </g>

          {/* growth badge */}
          <g transform="translate(420 28) rotate(-6)">
            <rect width="104" height="40" rx="20" fill={GOLD} />
            <path d="M18 26l8-9 6 5 8-10" fill="none" stroke="#1b2538" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <text x="48" y="27" fontSize="17" fontWeight="800" fill="#1b2538" fontFamily="system-ui, sans-serif">
              +24%
            </text>
          </g>

          {/* donut card */}
          <g transform="translate(10 262)">
            <rect width="104" height="104" rx="16" fill="#fff" stroke="#d9e2ee" />
            <circle cx="52" cy="52" r="26" fill="none" stroke="#e5ecf5" strokeWidth="12" />
            <circle cx="52" cy="52" r="26" fill="none" stroke="#1d3b66" strokeWidth="12" strokeDasharray="100 164" transform="rotate(-90 52 52)" />
            <circle cx="52" cy="52" r="26" fill="none" stroke={GOLD} strokeWidth="12" strokeDasharray="42 164" strokeDashoffset="-100" transform="rotate(-90 52 52)" />
            <circle cx="52" cy="52" r="26" fill="none" stroke="#2f9e8f" strokeWidth="12" strokeDasharray="22 164" strokeDashoffset="-142" transform="rotate(-90 52 52)" />
          </g>

          {/* coins */}
          <g transform="translate(496 318)">
            {[0, 1, 2, 3].map((i) => (
              <g key={i} transform={`translate(0 ${-i * 9})`}>
                <ellipse cx="30" cy="14" rx="30" ry="9" fill="#b9822f" />
                <ellipse cx="30" cy="9" rx="30" ry="9" fill={GOLD} />
                <ellipse cx="30" cy="9" rx="20" ry="5" fill="none" stroke="#fff" opacity="0.45" />
              </g>
            ))}
          </g>
          <g transform="translate(540 330)">
            {[0, 1].map((i) => (
              <g key={i} transform={`translate(0 ${-i * 9})`}>
                <ellipse cx="22" cy="12" rx="22" ry="7" fill="#b9822f" />
                <ellipse cx="22" cy="8" rx="22" ry="7" fill={GOLD} />
              </g>
            ))}
          </g>
        </svg>
      )}
    </div>
  );
}
