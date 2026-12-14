'use client';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { MonthCalendar, type CalEvent } from '@/components/journal-calendar';
import { autoCover, COVER_KEYS, COVER_SWATCH, designCover, EVENT_THEMES, type CoverChoice, type CoverKey } from '@/components/journal-covers';
import { Book, buildPages, PrintSheets, type JItem } from '@/components/journal';
import { useData, useSession } from '@/components/session';
import { BranchSelect, Card, ErrorBox, Loading, NoAccess, PageHead, toast } from '@/components/ui';
import { api, ApiError, errorText } from '@/lib/api';
import { confirmDialog } from '@/lib/confirm';
import { formatDate } from '@/lib/i18n';
import { downloadElementsAsPdf } from '@/lib/pdf';

/** How many products today's journal holds (the admin can change it below the journal). */
const SIZES = [18, 27, 36, 45, 54, 72];
type Band = 'critical' | 'high' | 'medium' | 'low';
interface DaySummary {
  target: number;
  total: number;
  picked: Record<Band, number>;
  available: Record<Band, number>;
  fromAi: number;
  fromDefault: number;
}
const PHOTO_KEY = 'market-ai.journal.photo';
const COVER_KEY = 'market-ai.journal.cover';
/** Days people often ask for; the date is the next one coming. */
const QUICK_DAYS: { name: string; m: number; d: number }[] = [
  { name: 'Sevgililər günü', m: 2, d: 14 },
  { name: '8 Mart', m: 3, d: 8 },
  { name: 'Novruz', m: 3, d: 20 },
  { name: 'Analar günü', m: 5, d: 10 },
  { name: 'Uşaqları qoruma günü', m: 6, d: 1 },
  { name: 'Müstəqillik günü', m: 5, d: 28 },
  { name: 'Neftçilər günü', m: 9, d: 20 },
  { name: 'Müəllimlər günü', m: 10, d: 5 },
  { name: 'Bayraq günü', m: 11, d: 9 },
  { name: 'Yeni il', m: 12, d: 31 },
];
/** Religious holidays move every year (approximate dates, check them): the next one on or after today. */
const MOVING_DAYS: { name: string; dates: string[] }[] = [
  { name: 'Ramazan bayramı', dates: ['2026-03-20', '2027-03-09', '2028-02-26', '2029-02-14'] },
  { name: 'Qurban bayramı', dates: ['2026-05-27', '2027-05-16', '2028-05-05', '2029-04-24'] },
];
const nextDate = (today: string, m: number, d: number) => {
  const y = Number(today.slice(0, 4));
  const f = (yy: number) => `${yy}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return f(y) >= today ? f(y) : f(y + 1);
};

export default function Journal() {
  const { t, can, me, locale } = useSession();
  const [branch, setBranch] = useState('');
  const [size, setSize] = useState(36);
  const [running, setRunning] = useState(false);
  const [making, setMaking] = useState(false);
  const [coverChoice, setCoverChoice] = useState<CoverChoice | 'photo'>('auto');
  const [photo, setPhoto] = useState<string | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [calDate, setCalDate] = useState('');
  const [calName, setCalName] = useState('');
  const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Baku' });
  useEffect(() => {
    try {
      const v = localStorage.getItem(COVER_KEY);
      const ph = localStorage.getItem(PHOTO_KEY);
      if (ph) setPhoto(ph);
      if (v === 'auto' || COVER_KEYS.includes(v as any) || (v === 'photo' && ph)) setCoverChoice(v as CoverChoice);
    } catch {
      /* storage can be unavailable: the choice is just not remembered */
    }
  }, []);
  const pickCover = (c: CoverChoice | 'photo') => {
    setCoverChoice(c);
    try {
      localStorage.setItem(COVER_KEY, c);
    } catch {
      /* not remembered */
    }
  };
  /** A real photo for the cover: shrunk and cropped to the page shape, kept in this browser only. */
  const uploadPhoto = (file: File) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const W = 1000;
      const H = 1414;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const k = Math.max(W / img.width, H / img.height);
      canvas.getContext('2d')!.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
      URL.revokeObjectURL(url);
      const data = canvas.toDataURL('image/jpeg', 0.82);
      try {
        localStorage.setItem(PHOTO_KEY, data);
      } catch {
        /* too big for the browser storage: it is used until the page is closed */
      }
      setPhoto(data);
      pickCover('photo');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast(t('j.cover.uploadFail'), true);
    };
    img.src = url;
  };
  const branches = useData<any[]>('/branches');
  const q = branch ? `&branchId=${branch}` : '';
  const day = useData<{ items: JItem[]; summary: DaySummary }>(can('discount.view') ? `/ai/journal?size=${size}${q}` : null, [branch, size]);
  const holiday = useData<{ holiday: { name: string; phase: 'before' | 'during'; daysTo: number } | null }>(can('discount.view') ? '/ai/holiday' : null);
  const events = useData<CalEvent[]>(can('discount.view') ? '/ai/events' : null);
  const activeEvent = events.data?.find((e) => e.id === eventId) ?? null;
  const preview = useData<{ date: string; analysed: number; failed: number; items: JItem[] }>(
    activeEvent ? `/ai/preview?date=${activeEvent.date}${q}` : null,
    [activeEvent?.date, branch],
  );
  const previewData = activeEvent && preview.data?.date === activeEvent.date ? preview.data : null;
  const dayItems = useMemo(() => day.data?.items ?? [], [day.data]);
  const eventItems = useMemoItems(previewData?.items ?? null);
  const items = activeEvent ? eventItems : dayItems;
  const ready = items.length > 0;
  const canExport = can('journal.export');
  const isAdmin = can('user.manage');
  const hol = holiday.data?.holiday ?? null;
  const designed = activeEvent ? activeEvent.theme ? { cover: activeEvent.theme as CoverKey, hue: designCover(activeEvent.name).hue } : designCover(activeEvent.name) : null;
  const autoKind: CoverKey = designed?.cover ?? autoCover(new Date(), hol?.name);
  const cover: CoverKey = coverChoice === 'auto' || (coverChoice === 'photo' && !photo) ? autoKind : (coverChoice as CoverKey);
  const hero = useMemo(
    () => [...(items ?? [])].sort((a, b) => Number(!!b.image_url) - Number(!!a.image_url) || b.discount_pct - a.discount_pct)[0] ?? null,
    [items],
  );
  const meta = {
    cover,
    hero,
    hue: designed?.hue,
    photo,
    title: activeEvent ? t('j.cv.eventTitle', { name: activeEvent.name }) : null,
    sub: activeEvent ? t('j.cv.eventSub', { name: activeEvent.name }) : null,
    store: branch ? (branches.data?.find((b) => b.id === branch)?.name ?? '') : (me.branchName ?? me.companyName ?? 'Market AI'),
    date: activeEvent ? formatDate(activeEvent.date) : formatDate(new Date()),
    holiday: activeEvent ? activeEvent.name : (hol?.name ?? null),
  };
  const pages = useMemo(() => buildPages(items), [items]);
  if (!can('discount.view')) return <NoAccess />;
  const loading = activeEvent
    ? preview.loading || !previewData
    : day.loading && !day.data;
  const error = activeEvent ? preview.error : day.error;

  const addEvent = async (date: string, name: string) => {
    try {
      const r = await api<CalEvent>('/ai/events', { body: { date, name: name.trim() } });
      await events.reload();
      setEventId(r.id);
      setCalName('');
    } catch (e) {
      toast(errorText(e), true);
    }
  };
  const removeEvent = async (e: CalEvent) => {
    if (!(await confirmDialog({ title: t('j.cal.confirmDel', { name: e.name }), danger: true }))) return;
    try {
      await api(`/ai/events/${e.id}`, { method: 'DELETE' });
      if (eventId === e.id) setEventId(null);
      events.reload();
    } catch (err) {
      toast(errorText(err), true);
    }
  };

  const run = async () => {
    setRunning(true);
    try {
      const r = await api('/ai/run', { body: branch ? { branchId: branch } : {} });
      toast(t('a.ran', { a: r.analysed, p: r.proposed, m: r.monitored }) + (r.failed ? ` · ${r.failed} ⚠ ${r.firstError ?? ''}` : ''), !!r.failed);
      day.reload();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setRunning(false);
    }
  };

  /** Journal printing and download need the permission; the use is written to the audit log. */
  const logExport = (kind: 'print' | 'pdf') => {
    api('/ai/journal/export', { body: { branchId: branch || null, count: items.length, kind } }).catch(() => undefined);
  };
  const askAccess = async () => {
    if (!(await confirmDialog({ title: t('j.ask.confirm') }))) return;
    try {
      await api('/access-requests', { body: { permission: 'journal.export' } });
      toast(t('j.ask.sent'));
    } catch (e) {
      toast(e instanceof ApiError && e.status === 409 ? t('j.ask.already') : errorText(e), true);
    }
  };
  const doPrint = () => {
    logExport('print');
    window.print();
  };
  const download = async () => {
    logExport('pdf');
    setMaking(true);
    try {
      const sheets = Array.from(document.querySelectorAll<HTMLElement>('.journal-print-root .jsheet'));
      await downloadElementsAsPdf(sheets, `Market-AI-jurnal-${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch {
      toast(t('j.pdfFail'), true);
    } finally {
      setMaking(false);
    }
  };

  const canEdit = can('discount.approve');
  const pickedPast = !!calDate && calDate < todayIso;
  const eventsList = events.data ?? [];
  return (
    <>
      <PageHead title={t('j.title')}>
        <BranchSelect value={branch} onChange={setBranch} branches={branches.data ?? []} />
        {!activeEvent && (
          <button className="btn" onClick={run} disabled={running}>
            {running ? <span className="spin" /> : <Icon name="brain" size={16} />} {t('j.runAi')}
          </button>
        )}
        {ready && items.length > 0 && !canExport && (
          <button className="btn" onClick={askAccess}>
            <Icon name="shield" size={16} /> {t('j.ask.btn')}
          </button>
        )}
        {ready && items.length > 0 && canExport && (
          <>
            <button className="btn" onClick={doPrint}>
              <Icon name="list" size={16} /> {t('j.print')}
            </button>
            <button className="btn primary" onClick={download} disabled={making}>
              {making ? <span className="spin" /> : <Icon name="download" size={16} />} {making ? t('j.pdfMaking') : t('j.pdf')}
            </button>
          </>
        )}
      </PageHead>
      <div className="chart-note" style={{ margin: '-4px 0 12px' }}>
        {activeEvent ? t('j.cal.forecast', { date: formatDate(activeEvent.date) }) : t('j.hint')}
      </div>

      <Card title={t('j.cal.title')}>
        <p className="muted small" style={{ marginTop: 0 }}>{t('j.cal.hint')}</p>
        <div className="jcal">
          <MonthCalendar events={eventsList} picked={calDate} today={todayIso} locale={locale} onPick={setCalDate} />
          <div className="jcal-side">
            {canEdit && (
              <form
                className="jcal-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (calDate && calName.trim() && !pickedPast) addEvent(calDate, calName);
                }}
              >
                <input type="date" value={calDate} min={todayIso} onChange={(e) => setCalDate(e.target.value)} />
                <input placeholder={t('j.cal.name')} value={calName} maxLength={80} onChange={(e) => setCalName(e.target.value)} />
                <button className="btn primary" disabled={!calDate || !calName.trim() || pickedPast}>
                  <Icon name="plus" size={16} /> {t('j.cal.add')}
                </button>
              </form>
            )}
            {pickedPast && <div className="small down">{t('j.cal.past')}</div>}
            {canEdit && (
              <div className="jcal-quick">
                <span className="small muted">{t('j.cal.suggest')}</span>
                {MOVING_DAYS.map((d) => {
                  const next = d.dates.find((x) => x >= todayIso);
                  return next ? (
                    <button key={d.name} type="button" className="chip-btn" title={`~${formatDate(next)}`} onClick={() => (setCalDate(next), setCalName(d.name))}>
                      {d.name}
                    </button>
                  ) : null;
                })}
                {QUICK_DAYS.map((d) => (
                  <button key={d.name} type="button" className="chip-btn" onClick={() => (setCalDate(nextDate(todayIso, d.m, d.d)), setCalName(d.name))}>
                    {d.name}
                  </button>
                ))}
              </div>
            )}
            <div className="jcal-list">
              {activeEvent && (
                <button className="btn" onClick={() => setEventId(null)}>{t('j.cal.today')}</button>
              )}
              {eventsList.map((e) => (
                <div key={e.id} className={`jcal-ev${e.id === eventId ? ' on' : ''}`}>
                  <div>
                    <b>{e.name}</b>
                    <div className="small muted">{formatDate(e.date)}</div>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    {e.date >= todayIso && (
                      <button className="btn sm" onClick={() => setEventId(e.id === eventId ? null : e.id)}>
                        {t('j.cal.open')}
                      </button>
                    )}
                    {canEdit && (
                      <button className="btn sm" onClick={() => removeEvent(e)} aria-label={t('j.cal.remove')}>
                        <Icon name="x" size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {error && <ErrorBox error={error} onRetry={() => (activeEvent ? preview.reload() : day.reload())} />}
      {loading && <Loading />}
      {!activeEvent && hol && (
        <div className="notice ok" style={{ marginBottom: 12 }}>
          🎉 {hol.phase === 'during' ? t('j.holidayDuring', { name: hol.name }) : t('j.holidayBefore', { name: hol.name, d: hol.daysTo })}
        </div>
      )}
      {!loading && items.length === 0 && (
        <div className="empty">
          {activeEvent ? t('j.cal.empty') : t('j.empty')}
          {!activeEvent && (
            <div style={{ marginTop: 10 }}>
              <button className="btn" onClick={run} disabled={running}>
                <Icon name="brain" size={16} /> {t('j.runAi')}
              </button>
            </div>
          )}
        </div>
      )}
      {!loading && ready && items.length > 0 && (
        <>
          <div className="cover-picker">
            <span>{t('j.cover')}:</span>
            <button className={coverChoice === 'auto' ? 'on' : ''} onClick={() => pickCover('auto')}>
              <i style={{ background: COVER_SWATCH[autoKind] }} />
              {t('j.cover.auto')}
            </button>
            {(activeEvent ? EVENT_THEMES.concat(['portrait']) : COVER_KEYS).map((k) => (
              <button key={k} className={coverChoice === k ? 'on' : ''} onClick={() => pickCover(k)}>
                <i style={{ background: COVER_SWATCH[k] }} />
                {t(`j.cover.${k}` as any)}
              </button>
            ))}
            {photo && (
              <button className={coverChoice === 'photo' ? 'on' : ''} onClick={() => pickCover('photo')}>
                <i style={{ background: `url(${photo}) center/cover` }} />
                {t('j.cover.photo')}
              </button>
            )}
            <label className="chip-btn" title={t('j.cover.photoNote')}>
              <Icon name="image" size={14} /> {t('j.cover.upload')}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadPhoto(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <Book pages={pages} meta={meta} />
          <div className="chart-note" style={{ textAlign: 'center' }}>{t('j.pdfHint')}</div>
          {canExport && <PrintSheets pages={pages} meta={meta} />}
          {isAdmin && (
            <Card title={t('j.admin.title')}>
              <div className="row" style={{ gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
                <div>
                  <div className="muted small">{t('j.admin.total')}</div>
                  <div style={{ fontSize: 28, fontWeight: 700 }}>{items.length}</div>
                </div>
                {!activeEvent && day.data && (
                  <>
                    {(['critical', 'high', 'medium', 'low'] as Band[]).map((b) => (
                      <div key={b}>
                        <div className="muted small">{t(`j.admin.${b}` as any)}</div>
                        <div style={{ fontWeight: 600 }}>
                          {day.data!.summary.picked[b]} <span className="muted small">/ {day.data!.summary.available[b]}</span>
                        </div>
                      </div>
                    ))}
                    <label className="field" style={{ marginLeft: 'auto' }}>
                      <span className="muted small">{t('j.admin.size')}</span>
                      <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
                        {SIZES.map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
              </div>
              {!activeEvent && day.data && (
                <p className="muted small" style={{ marginBottom: 0 }}>
                  {t('j.admin.note', { ai: day.data.summary.fromAi, def: day.data.summary.fromDefault })}
                </p>
              )}
            </Card>
          )}
        </>
      )}
    </>
  );
}

/** Forecast offers of a special day: one per product (the deepest discount), grouped by category. */
function useMemoItems(list: JItem[] | null): JItem[] {
  return useMemo(() => {
    const best = new Map<string, JItem>();
    for (const p of (list ?? []).filter((x) => x.days_left > 0 && x.discount_pct > 0)) {
      const cur = best.get(p.variant_id);
      if (!cur || p.discount_pct > cur.discount_pct) best.set(p.variant_id, p);
    }
    return [...best.values()].sort(
      (a, b) => String(a.group_name ?? '').localeCompare(String(b.group_name ?? '')) || b.discount_pct - a.discount_pct,
    );
  }, [list]);
}
