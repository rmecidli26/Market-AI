/**
 * Holiday calendar for the discount engine. A holiday is not a reason for a discount by itself; it changes
 * how a shop manager would think: shelves are busy before and during a holiday, so a visible offer on stock
 * that is close to expiry clears it together with the holiday shopping.
 *
 * Fixed-date holidays repeat every year. Islamic holidays follow the lunar calendar and move about 11 days
 * earlier each year, so their dates are listed per year (approximate: add or correct a line when the
 * official date is announced).
 */
export interface Holiday {
  name: string;
  /** first and last day of the celebration (YYYY-MM-DD) */
  from: string;
  to: string;
  /** days before `from` when the shopping rush already starts */
  lead: number;
}

const fixed = (name: string, fm: number, fd: number, tm: number, td: number, lead: number, year: number, endYear = year): Holiday => ({
  name,
  from: `${year}-${String(fm).padStart(2, '0')}-${String(fd).padStart(2, '0')}`,
  to: `${endYear}-${String(tm).padStart(2, '0')}-${String(td).padStart(2, '0')}`,
  lead,
});

const MOVING: Holiday[] = [
  { name: 'Ramazan bayramı', from: '2026-03-20', to: '2026-03-22', lead: 7 },
  { name: 'Qurban bayramı', from: '2026-05-27', to: '2026-05-30', lead: 7 },
  { name: 'Ramazan bayramı', from: '2027-03-09', to: '2027-03-11', lead: 7 },
  { name: 'Qurban bayramı', from: '2027-05-16', to: '2027-05-19', lead: 7 },
  { name: 'Ramazan bayramı', from: '2028-02-26', to: '2028-02-28', lead: 7 },
  { name: 'Qurban bayramı', from: '2028-05-05', to: '2028-05-08', lead: 7 },
];

export function holidaysFor(year: number): Holiday[] {
  return [
    fixed('Yeni il', 12, 29, 1, 2, 10, year - 1, year), // carried over from last December
    fixed('Yeni il', 12, 29, 1, 2, 10, year, year + 1),
    fixed('Qadınlar günü', 3, 8, 3, 8, 3, year),
    fixed('Novruz bayramı', 3, 20, 3, 24, 12, year),
    fixed('Zəfər günü və 9 May', 5, 9, 5, 9, 2, year),
    fixed('Müstəqillik günü', 5, 28, 5, 28, 2, year),
    fixed('Milli Qurtuluş günü', 6, 15, 6, 15, 1, year),
    ...MOVING,
  ];
}

const dayNo = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

export interface HolidayContext {
  name: string;
  phase: 'before' | 'during';
  /** days until the holiday starts (0 while it is on) */
  daysTo: number;
  /** 0..1: 0 = no holiday close, 1 = the holiday is on or starts within 3 days */
  score: number;
}

/** The holiday that matters on `today` (YYYY-MM-DD), or null. Closer holidays win. */
export function holidayOn(today: string): HolidayContext | null {
  const year = Number(today.slice(0, 4));
  const t = dayNo(today);
  let best: HolidayContext | null = null;
  for (const h of [...holidaysFor(year - 1), ...holidaysFor(year), ...holidaysFor(year + 1)]) {
    const from = dayNo(h.from);
    const to = dayNo(h.to);
    let ctx: HolidayContext | null = null;
    if (t >= from && t <= to) ctx = { name: h.name, phase: 'during', daysTo: 0, score: 1 };
    else if (t < from && from - t <= h.lead) {
      const daysTo = from - t;
      // Full strength in the last 3 days, fading out over the lead time.
      const score = daysTo <= 3 ? 1 : Math.max(0.15, 1 - (daysTo - 3) / Math.max(1, h.lead - 3 + 3));
      ctx = { name: h.name, phase: 'before', daysTo, score: Math.round(score * 100) / 100 };
    }
    if (ctx && (!best || ctx.score > best.score || (ctx.score === best.score && ctx.daysTo < best.daysTo))) best = ctx;
  }
  return best;
}
