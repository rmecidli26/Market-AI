'use client';
import { useId, useState } from 'react';
import { useProductPhoto } from '@/lib/product-photos';
/**
 * Product picture: the uploaded photo (image_url) when there is one, otherwise a drawn
 * illustration chosen from the product name (bottle, oil, milk, bread, water, package).
 * Illustrations are generic: no brand logos.
 */
type Kind = 'soda' | 'oil' | 'milk' | 'bread' | 'water' | 'juice' | 'dairy' | 'meat' | 'egg' | 'fruit' | 'chips' | 'tea' | 'sugar' | 'grain' | 'sweet' | 'pack';

function kindOf(name: string): Kind {
  const n = name.toLowerCase();
  if (/(yumurta|egg|яйц)/.test(n)) return 'egg';
  if (/(çips|cips|chips|doritos|pringles|cheetos|kreker|crax)/.test(n)) return 'chips';
  if (/(şokolad|sokolad|chocolate|kinder|nutella|raffaello|waflim|vafli|kruassan|hoşbeş|peçenye|шокол)/.test(n) && !/süd\s/.test(n)) return 'sweet';
  if (/(çay|cay\b|tea|qəhvə|kofe|coffee|nescafe|jacobs|cappuccino|чай|кофе)/.test(n)) return 'tea';
  if (/(şəkər|seker|qənd|qend|sugar|сахар)/.test(n)) return 'sugar';
  if (/(düyü|duyu|makaron|spagetti|fusilli|mərcimək|qarabaşaq|\bun\b|rice|pasta|крупа|рис)/.test(n)) return 'grain';
  if (/(alma|banan|pomidor|portağal|mandarin|\bnar\b|kivi|feyxoa|armud|limon|üzüm|fruit|яблок|kartof|xiyar|soğan|\bkök|kələm|badımcan|bibər|kabak|brokoli|göbələk|kahı|zəncəfil|çiyələk|albalı|ispanaq|tərəvəz)/.test(n) && !/(şirə|nektar|sire)/.test(n)) return 'fruit';
  if (/(cola|pepsi|fanta|sprite|soda|qazl|limonad|lemonade|tonik|pivə)/.test(n)) return 'soda';
  if (/(yağ|yag|oil|масло)/.test(n) && !/(kərə|kere|butter|сливоч)/.test(n)) return 'oil';
  if (/(süd|sud\b|milk|молоко|kefir|ayran)/.test(n)) return 'milk';
  if (/(çörə|corek|bread|хлеб|bulka|baton|lavaş|yuxa)/.test(n)) return 'bread';
  if (/(su\b|water|вода|badamlı|sirab|mineral)/.test(n)) return 'water';
  if (/(şirə|sire|juice|сок|nektar)/.test(n)) return 'juice';
  if (/(pendir|cheese|сыр|qatıq|yogurt|йогурт|kəsmik|smetan|kərə|butter)/.test(n)) return 'dairy';
  if (
    /(toyuq|əti|ət\b|file|chicken|meat|beef|qiymə|farş|ciyər|quzu|dana|kolbasa|sosis|мясо|куриц|филе)/.test(n)
  )
    return 'meat';
  return 'pack';
}

const hue = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);

export function ProductArt({ name, size = 44 }: { name: string; size?: number }) {
  // Unique gradient id: the same drawing can appear twice (page and print copy), and url(#id) must not point into a hidden copy.
  const gid = 'sd' + useId().replace(/:/g, '');
  const k = kindOf(name);
  const h = hue(name);
  const common = { width: size, height: size, viewBox: '0 0 64 64', 'aria-hidden': true } as const;
  switch (k) {
    case 'soda':
      return (
        <svg {...common}>
          <defs>
            <linearGradient id={gid} x1="0" x2="1">
              <stop offset="0" stopColor="#3b0d0a" />
              <stop offset=".45" stopColor="#7a1d14" />
              <stop offset="1" stopColor="#2a0806" />
            </linearGradient>
          </defs>
          <path
            d="M28 4h8v6c0 3 5 6 5 12v34a4 4 0 0 1-4 4H27a4 4 0 0 1-4-4V22c0-6 5-9 5-12z"
            fill={`url(#${gid})`}
          />
          <rect x="27.5" y="2" width="9" height="4" rx="1" fill="#c81e1e" />
          <rect x="23" y="30" width="18" height="12" fill="#d92323" />
          <path d="M25 37c4-3 9 2 14-2" stroke="#fff" strokeWidth="1.6" fill="none" />
          <path
            d="M27 14c-1 4-1 30 0 42"
            stroke="rgba(255,255,255,.35)"
            strokeWidth="1.5"
            fill="none"
          />
        </svg>
      );
    case 'oil':
      return (
        <svg {...common}>
          <path d="M27 3h10v5h-10z" fill="#d4a017" />
          <path
            d="M26 8h12c0 3 6 5 6 12v36a4 4 0 0 1-4 4H24a4 4 0 0 1-4-4V20c0-7 6-9 6-12z"
            fill="#f2c230"
            opacity=".95"
          />
          <path d="M20 30h24v16H20z" fill="#fff4cc" />
          <circle cx="32" cy="38" r="5" fill="#f59e0b" />
          <path
            d="M24 16c-1 10-1 30 0 40"
            stroke="rgba(255,255,255,.5)"
            strokeWidth="2"
            fill="none"
          />
        </svg>
      );
    case 'milk':
      return (
        <svg {...common}>
          <rect x="27" y="3" width="10" height="6" rx="1.5" fill="#2563eb" />
          <path
            d="M26 9h12c0 3 5 6 5 11v36a4 4 0 0 1-4 4H25a4 4 0 0 1-4-4V20c0-5 5-8 5-11z"
            fill="#f8fafc"
            stroke="#cbd5e1"
          />
          <path d="M21 32h22v14H21z" fill="#3b82f6" />
          <path d="M23 40c3-3 6 0 9-2s6-2 9 0" stroke="#fff" strokeWidth="1.5" fill="none" />
        </svg>
      );
    case 'bread':
      return (
        <svg {...common}>
          <path
            d="M8 34c0-12 10-18 24-18s24 6 24 18v8a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z"
            fill="#d9954a"
          />
          <path
            d="M8 34c0-12 10-18 24-18s24 6 24 18"
            fill="none"
            stroke="#a8652a"
            strokeWidth="2"
          />
          <path
            d="M20 22l-4 8M30 20l-3 9M40 21l-3 9M49 25l-3 7"
            stroke="#f3c98b"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'water':
      return (
        <svg {...common}>
          <rect x="27" y="3" width="10" height="5" rx="1" fill="#0ea5e9" />
          <path
            d="M26 8h12c0 4 5 5 5 11v37a4 4 0 0 1-4 4H25a4 4 0 0 1-4-4V19c0-6 5-7 5-11z"
            fill="#bae6fd"
            opacity=".9"
          />
          <path d="M21 30h22v12H21z" fill="#0284c7" />
          <path d="M24 24h16M24 48h16" stroke="#e0f2fe" strokeWidth="1.5" />
        </svg>
      );
    case 'juice':
      return (
        <svg {...common}>
          <path
            d="M20 12l4-8h16l4 8v44a4 4 0 0 1-4 4H24a4 4 0 0 1-4-4z"
            fill={`hsl(${(h % 60) + 20} 85% 55%)`}
          />
          <path d="M20 12h24" stroke="rgba(0,0,0,.2)" strokeWidth="2" />
          <circle cx="32" cy="36" r="9" fill="#fff7ed" />
          <circle cx="32" cy="36" r="5" fill={`hsl(${(h % 60) + 20} 90% 50%)`} />
        </svg>
      );
    case 'dairy':
      return (
        <svg {...common}>
          <ellipse cx="32" cy="48" rx="20" ry="6" fill="#e2e8f0" />
          <path d="M12 26h40v22c0 3.3-9 6-20 6s-20-2.7-20-6z" fill="#f8fafc" stroke="#cbd5e1" />
          <ellipse cx="32" cy="26" rx="20" ry="6" fill={`hsl(${h} 60% 55%)`} />
          <path d="M18 38h28" stroke={`hsl(${h} 60% 55%)`} strokeWidth="5" />
        </svg>
      );
    case 'meat':
      return (
        <svg {...common}>
          <rect x="6" y="22" width="52" height="30" rx="7" fill="#e7edf3" stroke="#c4ced8" />
          <path d="M14 40c0-9 8-14 18-13 9 0 18 4 18 11s-8 9-18 9-18 0-18-7z" fill="#f2a28f" />
          <path
            d="M20 36c6-4 14-4 22 0M22 41c5-2 11-2 17 0"
            stroke="#fbd1c4"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
          />
          <rect x="8" y="22" width="48" height="6" rx="3" fill="rgba(255,255,255,.6)" />
        </svg>
      );
    case 'egg':
      return (
        <svg {...common}>
          <rect x="6" y="30" width="52" height="22" rx="5" fill="#d6c3a5" />
          {[14, 26, 38, 50].map((x) => (
            <ellipse key={x} cx={x} cy="30" rx="6" ry="8" fill={h % 2 ? '#fdf6ec' : '#e9c9a0'} stroke="#c9b08a" />
          ))}
          <path d="M6 38h52" stroke="#bfa785" strokeWidth="2" />
        </svg>
      );
    case 'fruit':
      return (
        <svg {...common}>
          <circle cx="32" cy="36" r="18" fill={`hsl(${(h % 60) + (h % 3 === 0 ? 0 : 20)} 75% 52%)`} />
          <ellipse cx="25" cy="29" rx="5" ry="3.5" fill="rgba(255,255,255,.45)" />
          <path d="M32 18c0-5 2-8 5-10" stroke="#6b4423" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <path d="M34 15c6-5 12-3 14 0-5 4-10 4-14 0z" fill="#4caf50" />
        </svg>
      );
    case 'chips':
      return (
        <svg {...common}>
          <path d="M14 8h36l-3 8 3 6-3 26 3 8H14l3-8-3-26 3-6z" fill={`hsl(${h} 70% 50%)`} />
          <ellipse cx="32" cy="34" rx="11" ry="8" fill="#f6c453" stroke="#d99a1e" />
          <path d="M14 16h36M14 48h36" stroke="rgba(255,255,255,.5)" strokeWidth="2" />
        </svg>
      );
    case 'tea':
      return (
        <svg {...common}>
          <rect x="14" y="12" width="36" height="42" rx="3" fill={`hsl(${h} 45% 35%)`} />
          <rect x="18" y="22" width="28" height="18" rx="2" fill="rgba(255,255,255,.85)" />
          <path d="M26 31c2 3 10 3 12 0v-3H26z" fill="#8d5a2b" />
          <path d="M38 29c3 0 3 3 0 3" stroke="#8d5a2b" strokeWidth="1.5" fill="none" />
          <rect x="14" y="12" width="36" height="5" fill="rgba(255,255,255,.25)" />
        </svg>
      );
    case 'sugar':
      return (
        <svg {...common}>
          <path d="M16 14h32l4 40H12z" fill="#f8fafc" stroke="#cbd5e1" />
          <rect x="20" y="26" width="24" height="14" rx="2" fill={`hsl(${h} 55% 50%)`} />
          {[22, 30, 38].map((x) => (
            <rect key={x} x={x} y="44" width="6" height="6" rx="1" fill="#e2e8f0" stroke="#cbd5e1" />
          ))}
        </svg>
      );
    case 'grain':
      return (
        <svg {...common}>
          <path d="M18 10h28l6 12v30a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V22z" fill={`hsl(${h} 50% 55%)`} />
          <rect x="18" y="26" width="28" height="20" rx="10" fill="rgba(255,255,255,.85)" />
          <path d="M24 36c4-6 12-6 16 0M24 36c4 4 12 4 16 0" stroke="#d4a24c" strokeWidth="2" fill="none" />
        </svg>
      );
    case 'sweet':
      return (
        <svg {...common}>
          <rect x="8" y="18" width="48" height="28" rx="4" fill={`hsl(${h} 60% 40%)`} />
          <path d="M8 26h48" stroke="rgba(255,255,255,.35)" strokeWidth="2" />
          <rect x="16" y="30" width="32" height="10" rx="2" fill="#5b3415" />
          <path d="M24 30v10M32 30v10M40 30v10" stroke="#3e230e" strokeWidth="1.5" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M10 20l22-10 22 10v26L32 56 10 46z" fill={`hsl(${h} 45% 62%)`} />
          <path
            d="M10 20l22 10 22-10M32 30v26"
            stroke="rgba(0,0,0,.18)"
            strokeWidth="2"
            fill="none"
          />
          <path d="M21 15l22 10v8" stroke="rgba(255,255,255,.6)" strokeWidth="3" fill="none" />
        </svg>
      );
  }
}

export function ProductImage({
  name,
  url,
  size = 'md',
}: {
  name: string;
  url?: string | null;
  size?: 'md' | 'lg' | 'xl';
}) {
  const px = size === 'xl' ? 200 : size === 'lg' ? 130 : 38;
  return (
    <div className={`pimg ${size === 'md' ? '' : size}`}>
      <PhotoOrArt name={name} url={url} size={px} />
    </div>
  );
}

/** Photo (own, or a real photo of the product kind); the drawn icon when there is none or it cannot load. */
export function PhotoOrArt({ name, url, size, wrapArt }: { name: string; url?: string | null; size: number; wrapArt?: boolean }) {
  const photo = useProductPhoto(name, url);
  const [bad, setBad] = useState<string | null>(null);
  if (photo && bad !== photo) return <img src={photo} alt={name} loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(photo)} />;
  const art = <ProductArt name={name} size={size} />;
  return wrapArt ? <span className="jart">{art}</span> : art;
}

/** Shrinks a picked photo to at most `max` px and returns a JPEG/PNG data URL small enough to store. */
export function resizeImage(file: File, max = 480): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      // WebP keeps transparency and is small; browsers that cannot encode it return PNG, then use JPEG.
      let out = c.toDataURL('image/webp', 0.85);
      if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', 0.85);
      resolve(out);
    };
    img.onerror = () => reject(new Error('Image could not be read'));
    img.src = url;
  });
}
