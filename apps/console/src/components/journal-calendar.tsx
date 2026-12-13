'use client';
/** Small month calendar for the journal: shows the shop's special days and lets a day be picked. */
import { useState } from 'react';
import { Icon } from './icons';

export interface CalEvent {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  theme?: string | null;
}

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export function MonthCalendar({
  events,
  picked,
  today,
  locale,
  onPick,
}: {
  events: CalEvent[];
  picked: string;
  today: string;
  locale: string;
  onPick: (date: string) => void;
}) {
  const start = picked || today;
  const [ym, setYm] = useState<[number, number]>([Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1]);
  const [y, m] = ym;
  const first = new Date(Date.UTC(y, m, 1));
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const fmt = (opts: Intl.DateTimeFormatOptions, d: Date) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...opts }).format(d);
  const weekdays = Array.from({ length: 7 }, (_, i) => fmt({ weekday: 'short' }, new Date(Date.UTC(2024, 0, 1 + i))));
  const byDate = new Map<string, string[]>();
  for (const e of events) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e.name]);
  const go = (delta: number) => setYm(([yy, mm]) => {
    const d = new Date(Date.UTC(yy, mm + delta, 1));
    return [d.getUTCFullYear(), d.getUTCMonth()];
  });
  return (
    <div className="jcal-month">
      <div className="jcal-head">
        <button type="button" onClick={() => go(-1)} aria-label="‹">
          <span style={{ display: 'inline-block', transform: 'rotate(180deg)' }}><Icon name="chevron" size={14} /></span>
        </button>
        <b>{fmt({ month: 'long', year: 'numeric' }, first)}</b>
        <button type="button" onClick={() => go(1)} aria-label="›">
          <Icon name="chevron" size={14} />
        </button>
      </div>
      <div className="jcal-grid">
        {weekdays.map((w, i) => (
          <span key={i} className="jcal-wd">{w}</span>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <span key={i} />;
          const key = iso(y, m, d);
          const names = byDate.get(key);
          return (
            <button
              type="button"
              key={i}
              title={names?.join(', ')}
              className={`jcal-day${key === picked ? ' on' : ''}${key === today ? ' today' : ''}${names ? ' has' : ''}${key < today ? ' past' : ''}`}
              onClick={() => onPick(key)}
            >
              {d}
            </button>
          );
        })}
      </div>
    </div>
  );
}
