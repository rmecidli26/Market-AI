/* Hand-drawn Market AI illustrations (inline SVG - no external images, no licensing questions).
   Used for the dashboard hero and as product placeholders when a product has no photo. */

type Kind = 'dairy' | 'bakery' | 'produce' | 'meat' | 'drinks' | 'snacks' | 'frozen' | 'pantry' | 'sweets' | 'other';

export function kindOf(category?: string | null): Kind {
  const c = (category ?? '').toLowerCase();
  if (/dairy|süd|milk/.test(c)) return 'dairy';
  if (/bak|çörək|bread/.test(c)) return 'bakery';
  if (/fruit|veg|meyvə|tərəvəz|produce/.test(c)) return 'produce';
  if (/meat|poultry|ət/.test(c)) return 'meat';
  if (/bever|drink|içki|juice/.test(c)) return 'drinks';
  if (/snack|qəlyan/.test(c)) return 'snacks';
  if (/frozen|dondur/.test(c)) return 'frozen';
  if (/pantry|ərzaq|grocer/.test(c)) return 'pantry';
  if (/confect|şirni|sweet|candy/.test(c)) return 'sweets';
  return 'other';
}

const ART: Record<Kind, JSX.Element> = {
  dairy: (
    <g>
      <path d="M20 22h24l4 10v34H16V32z" fill="#fff" stroke="#344E41" strokeWidth="2" />
      <path d="M20 22l4-8h16l4 8" fill="#DAD7CD" stroke="#344E41" strokeWidth="2" />
      <path d="M16 42h32v14H16z" fill="#A3B18A" />
      <circle cx="32" cy="49" r="4" fill="#fff" />
    </g>
  ),
  bakery: (
    <g>
      <path d="M8 44c0-12 12-20 24-20s24 8 24 20v6a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4z" fill="#D9A566" stroke="#7A4E21" strokeWidth="2" />
      <path d="M20 32c2 4 2 9 0 13M32 28c2 5 2 12 0 17M44 32c2 4 2 9 0 13" stroke="#7A4E21" strokeWidth="2" strokeLinecap="round" fill="none" />
    </g>
  ),
  produce: (
    <g>
      <circle cx="26" cy="42" r="13" fill="#D9534F" />
      <circle cx="40" cy="44" r="12" fill="#E8A33D" />
      <path d="M26 29c-1-5 1-9 6-11-1 5-3 8-6 11z" fill="#588157" />
      <path d="M40 32c3-4 7-5 10-4-3 3-6 4-10 4z" fill="#588157" />
      <circle cx="22" cy="38" r="3" fill="#fff" opacity=".35" />
    </g>
  ),
  meat: (
    <g>
      <path d="M12 38c0-10 10-16 22-16s18 6 18 14-6 16-18 16S12 48 12 38z" fill="#E07A7A" stroke="#8C3B3B" strokeWidth="2" />
      <path d="M22 36c4-4 12-5 18-1" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".75" />
      <circle cx="44" cy="40" r="4" fill="#fff" stroke="#8C3B3B" strokeWidth="2" />
    </g>
  ),
  drinks: (
    <g>
      <path d="M27 10h10v8l5 8v34a4 4 0 0 1-4 4H26a4 4 0 0 1-4-4V26l5-8z" fill="#BFDCEB" stroke="#344E41" strokeWidth="2" />
      <path d="M22 36h20v14H22z" fill="#588157" />
      <path d="M27 10h10v4H27z" fill="#344E41" />
    </g>
  ),
  snacks: (
    <g>
      <path d="M16 16h32l-3 6 3 6v28l-3 6 3 0H16l3-6-3-6V28l3-6z" fill="#E8A33D" stroke="#7A4E21" strokeWidth="2" />
      <circle cx="32" cy="40" r="8" fill="#FBE3B0" />
    </g>
  ),
  frozen: (
    <g>
      <rect x="14" y="16" width="36" height="40" rx="6" fill="#DCEFF7" stroke="#2F6F8F" strokeWidth="2" />
      <path d="M32 24v24M22 30l20 12M42 30L22 42" stroke="#2F6F8F" strokeWidth="2.5" strokeLinecap="round" />
    </g>
  ),
  pantry: (
    <g>
      <rect x="18" y="20" width="28" height="38" rx="4" fill="#F4F1EA" stroke="#344E41" strokeWidth="2" />
      <rect x="16" y="14" width="32" height="8" rx="2" fill="#588157" />
      <path d="M18 34h28v12H18z" fill="#DAD7CD" />
    </g>
  ),
  sweets: (
    <g>
      <rect x="14" y="22" width="36" height="24" rx="5" fill="#7A4E21" />
      <path d="M14 30h36M26 22v24M38 22v24" stroke="#5B3815" strokeWidth="2" />
      <path d="M8 34l6-6v12zM56 34l-6-6v12z" fill="#D9534F" />
    </g>
  ),
  other: (
    <g>
      <path d="M14 26h36l-4 30H18z" fill="#DAD7CD" stroke="#344E41" strokeWidth="2" />
      <path d="M24 26c0-6 3-10 8-10s8 4 8 10" fill="none" stroke="#344E41" strokeWidth="2" />
    </g>
  ),
};

const BG: Record<Kind, string> = {
  dairy: '#EEF3E6', bakery: '#F6EBDD', produce: '#F7E9E1', meat: '#F7E4E2', drinks: '#E6F1F5',
  snacks: '#F8EEDB', frozen: '#E6F1F6', pantry: '#EFEDE5', sweets: '#F3E7DE', other: '#EFEDE5',
};

/** Product thumbnail: the uploaded photo, or a category illustration. */
export function ProductThumb({ src, category, size = 44, alt = '' }: { src?: string | null; category?: string | null; size?: number; alt?: string }) {
  const k = kindOf(category);
  if (src) {
    return <img src={src} alt={alt} loading="lazy" width={size} height={size} className="shrink-0 rounded-xl border border-sand/70 bg-white object-cover" style={{ width: size, height: size }} />;
  }
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} role="img" aria-label={alt} className="shrink-0 rounded-xl" style={{ background: BG[k] }}>
      {ART[k]}
    </svg>
  );
}

/** Dashboard hero: a paper grocery bag with fresh produce, leaves behind it. */
export function GroceryHero({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 420 300" className={className} role="img" aria-label="Fresh groceries">
      <defs>
        <linearGradient id="bag" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#D8B48A" /><stop offset="1" stopColor="#B98C5C" /></linearGradient>
        <linearGradient id="leafA" x1="0" x2="1"><stop offset="0" stopColor="#A3B18A" /><stop offset="1" stopColor="#588157" /></linearGradient>
        <radialGradient id="glow" cx=".55" cy=".45" r=".6"><stop offset="0" stopColor="#ffffff" stopOpacity=".85" /><stop offset="1" stopColor="#F4F1EA" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="230" cy="150" rx="200" ry="140" fill="url(#glow)" />
      {/* leaves behind */}
      <path d="M330 40c50 10 80 50 70 110-40-10-75-45-70-110z" fill="url(#leafA)" opacity=".9" />
      <path d="M335 45c15 35 35 70 63 103" stroke="#344E41" strokeWidth="2" fill="none" opacity=".5" />
      <path d="M60 70c-40 25-50 75-25 120 30-25 45-70 25-120z" fill="url(#leafA)" opacity=".75" />
      <path d="M90 250c-10-45 15-85 60-100 5 45-20 85-60 100z" fill="#A3B18A" opacity=".7" />
      {/* celery / greens sticking out */}
      <path d="M190 120c-8-40 2-80 22-100 6 35-4 70-22 100z" fill="#588157" />
      <path d="M212 120c4-45 25-75 55-85-6 35-25 65-55 85z" fill="#7D9A6D" />
      <path d="M232 125c18-30 45-45 75-40-18 25-45 40-75 40z" fill="#A3B18A" />
      {/* baguette */}
      <rect x="252" y="40" width="26" height="110" rx="13" transform="rotate(18 265 95)" fill="#D9A566" stroke="#9A6A34" strokeWidth="2" />
      <path d="M262 62l12 6M258 80l12 6M254 98l12 6" stroke="#9A6A34" strokeWidth="2" strokeLinecap="round" transform="rotate(18 265 95)" />
      {/* carrots */}
      <path d="M160 128l-30-70 14-4 26 70z" fill="#E8833A" />
      <path d="M128 56c-6-10-4-18 2-22 2 8 6 14 12 18M138 52c0-12 6-18 14-18-2 8-6 14-10 20" fill="#588157" />
      {/* tomatoes + apple */}
      <circle cx="292" cy="140" r="22" fill="#D9534F" />
      <path d="M284 120c4 4 12 4 16 0" stroke="#3A5A40" strokeWidth="4" strokeLinecap="round" fill="none" />
      <circle cx="160" cy="146" r="20" fill="#C8463F" />
      <circle cx="152" cy="138" r="5" fill="#fff" opacity=".35" />
      {/* bag */}
      <path d="M130 140h190l-14 150H144z" fill="url(#bag)" />
      <path d="M130 140h190l-4 18H134z" fill="#C79B6B" />
      <path d="M200 190c0-10 10-16 25-16s25 6 25 16" stroke="#8B6239" strokeWidth="3" fill="none" opacity=".55" />
      {/* label */}
      <rect x="185" y="205" width="80" height="44" rx="10" fill="#F4F1EA" opacity=".95" />
      <path d="M212 238c-6-4-9-10-8-17 7 1 12 6 13 13M218 238c1-9 6-15 14-18 1 9-5 15-14 18z" fill="#588157" />
      {/* front leaf */}
      <path d="M300 300c20-50 60-70 110-65-25 40-65 62-110 65z" fill="#588157" opacity=".9" />
    </svg>
  );
}
