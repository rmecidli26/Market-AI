import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, ChevronRight, Info, Loader2, UploadCloud, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api/client';
import { getCurrency, locale } from '../i18n';

export const money = (v?: number | null) => {
  if (v === undefined || v === null || Number.isNaN(Number(v))) return '—';
  try {
    return new Intl.NumberFormat(locale(), { style: 'currency', currency: getCurrency(), minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v));
  } catch {
    return `${Number(v).toFixed(2)} ${getCurrency()}`;
  }
};
export const num = (v?: number | null, digits = 0) =>
  v === undefined || v === null ? '—' : Number(v).toLocaleString(locale(), { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const date = (v?: string | null) => (v ? new Date(v.length === 10 ? `${v}T00:00:00` : v).toLocaleDateString(locale()) : '—');
export const dateTime = (v?: string | null) => (v ? new Date(v).toLocaleString(locale()) : '—');
export const pct = (v?: number | null) => (v === undefined || v === null ? '—' : `${num(v, 0)}%`);

export function Spinner({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2 p-6 text-sm muted" role="status">
      <Loader2 className="h-4 w-4 animate-spin" /> {label ?? t('app.loading')}
    </div>
  );
}

export function errorText(t: (k: string) => string, e: unknown): string {
  if (e instanceof ApiError) {
    const key = `errors.${e.code}`;
    const tr = t(key);
    return tr === key ? e.message || t('errors.generic') : tr;
  }
  return t('errors.generic');
}

export function Alert({ kind = 'error', children, onClose }: { kind?: 'error' | 'success' | 'info' | 'warning'; children: ReactNode; onClose?: () => void }) {
  const styles = {
    error: 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200',
    success: 'border-green-200 bg-green-50 text-green-800 dark:border-green-900 dark:bg-green-950/60 dark:text-green-200',
    info: 'border-navy-200 bg-navy-50 text-navy-800 dark:border-navy-700 dark:bg-navy-900 dark:text-navy-100',
    warning: 'border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/60 dark:text-orange-200',
  }[kind];
  const Icon = kind === 'success' ? CheckCircle2 : kind === 'info' ? Info : AlertTriangle;
  return (
    <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${styles}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="flex-1">{children}</div>
      {onClose && (
        <button onClick={onClose} aria-label="close" className="opacity-60 hover:opacity-100">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function Modal({ title, open, onClose, children, wide }: { title: string; open: boolean; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-forest-900/50 p-4 backdrop-blur-sm sm:p-8" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className={`card w-full ${wide ? 'max-w-4xl' : 'max-w-xl'} p-0`} onMouseDown={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-sand/70 px-6 py-4 dark:border-forest-700">
          <h2 className="text-lg font-bold">{title}</h2>
          <button className="btn-ghost p-1" onClick={onClose} aria-label="close"><X className="h-5 w-5" /></button>
        </div>
        <div className="px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function StatCard({ label, value, icon, tone = 'navy', hint, onClick }: { label: string; value: ReactNode; icon: ReactNode; tone?: 'navy' | 'green' | 'orange' | 'red'; hint?: ReactNode; onClick?: () => void }) {
  const tones = {
    navy: 'bg-matcha/25 text-forest dark:bg-matcha/20 dark:text-cream',
    green: 'bg-leaf/15 text-leaf dark:bg-leaf/25 dark:text-matcha',
    orange: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
    red: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  }[tone];
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={`card flex w-full items-start gap-3 p-4 text-left animate-fade-up ${onClick ? 'transition hover:-translate-y-0.5 hover:shadow-lift' : ''}`}>
      <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${tones}`}>{icon}</div>
      <div className="min-w-0">
        <div className="kpi-value truncate">{value}</div>
        <div className="mt-1 text-xs font-semibold muted">{label}</div>
        {hint && <div className="mt-1 text-xs muted">{hint}</div>}
      </div>
    </Tag>
  );
}

export function Section({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sand/70 px-5 py-3.5 dark:border-forest-700">
          <h2 className="section-title">{title}</h2>
          <div className="flex flex-wrap gap-2">{actions}</div>
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Empty({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  return <div className="py-8 text-center text-sm muted">{children ?? t('common.noData')}</div>;
}

export function Pager({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (p: number) => void }) {
  const { t } = useTranslation();
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-2 pt-3 text-sm">
      <button className="btn-secondary" disabled={page <= 0} onClick={() => onChange(page - 1)}>{t('common.previous')}</button>
      <span className="muted">{t('common.page', { page: page + 1, total: totalPages })}</span>
      <button className="btn-secondary" disabled={page >= totalPages - 1} onClick={() => onChange(page + 1)}>{t('common.next')}</button>
    </div>
  );
}

export function Field({ label, children, error, hint }: { label: string; children: ReactNode; error?: string; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600 dark:text-red-400">{error}</span>}
    </label>
  );
}

/** Page header with breadcrumbs, title, subtitle and actions - used on every page. */
export function PageHeader({ title, subtitle, actions, crumbs }: { title: string; subtitle?: ReactNode; actions?: ReactNode; crumbs?: { label: string; to?: string }[] }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 animate-fade-up">
      <div className="min-w-0">
        {crumbs && crumbs.length > 0 && (
          <nav aria-label="breadcrumb" className="mb-1 flex flex-wrap items-center gap-1 text-xs font-semibold muted">
            {crumbs.map((c, i) => (
              <span key={i} className="inline-flex items-center gap-1">
                {i > 0 && <ChevronRight className="h-3 w-3" />}
                {c.to ? <Link to={c.to} className="hover:text-leaf">{c.label}</Link> : <span>{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="mt-1 text-sm muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: ReactNode }[] }) {
  return (
    <div className="tabbar" role="tablist">
      {items.map(i => (
        <button key={i.id} role="tab" aria-selected={value === i.id} className={`tab ${value === i.id ? 'tab-active' : ''}`} onClick={() => onChange(i.id)}>{i.label}</button>
      ))}
    </div>
  );
}

/** Confirmation dialog for destructive actions. */
export function Confirm({ open, title, message, confirmLabel, danger = true, busy, onConfirm, onCancel }: { open: boolean; title: string; message: ReactNode; confirmLabel?: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <div className="space-y-5">
        <div className="text-sm">{message}</div>
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onCancel}>{t('common.cancel')}</button>
          <button className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy} onClick={onConfirm}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{confirmLabel ?? t('common.confirm')}</button>
        </div>
      </div>
    </Modal>
  );
}

/** Right-side panel for details. */
export function Drawer({ open, title, onClose, children, width = 'max-w-xl' }: { open: boolean; title: ReactNode; onClose: () => void; children: ReactNode; width?: string }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-forest-900/40 backdrop-blur-[2px]" onMouseDown={onClose}>
      <aside role="dialog" aria-modal="true" className={`h-full w-full ${width} overflow-y-auto bg-cream shadow-lift animate-fade-up dark:bg-forest-900`} onMouseDown={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-sand bg-cream/95 px-6 py-4 backdrop-blur dark:border-forest-700 dark:bg-forest-900/95">
          <h2 className="text-lg font-bold">{title}</h2>
          <button className="btn-ghost p-1.5" onClick={onClose} aria-label="close"><X className="h-5 w-5" /></button>
        </div>
        <div className="p-6">{children}</div>
      </aside>
    </div>
  );
}

/** Drag & drop file input. */
export function FileDrop({ accept, onFile, label, hint, file }: { accept: string; onFile: (f: File) => void; label: string; hint?: string; file?: File | null }) {
  const [over, setOver] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div role="button" tabIndex={0} onClick={() => ref.current?.click()} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && ref.current?.click()}
      onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}
      className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${over ? 'border-leaf bg-matcha/15' : 'border-sand bg-white/60 hover:border-matcha dark:border-forest-700 dark:bg-forest-800/50'}`}>
      <UploadCloud className="h-8 w-8 text-leaf" />
      <div className="text-sm font-semibold">{file ? file.name : label}</div>
      {hint && <div className="text-xs muted">{hint}</div>}
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
    </div>
  );
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return <div className="space-y-2" aria-hidden>{Array.from({ length: rows }).map((_, i) => <div key={i} className="skeleton h-9" />)}</div>;
}

/** Small data-loading hook with loading / error / reload. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  const reload = useCallback(() => {
    setLoading(true);
    return run().then(d => { setData(d); setError(null); }).catch(setError).finally(() => setLoading(false));
  }, [run]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="card flex flex-col items-center gap-3 p-8 text-center">
      <AlertTriangle className="h-8 w-8 text-red-500" />
      <div className="text-sm font-semibold">{errorText(t, error)}</div>
      {onRetry && <button className="btn-secondary" onClick={onRetry}>{t('common.retry')}</button>}
    </div>
  );
}
