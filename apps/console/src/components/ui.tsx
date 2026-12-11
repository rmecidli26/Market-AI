'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from './icons';
import { useSession } from './session';
import type { TKey } from '@/lib/i18n';

export function Card({
  title,
  sub,
  actions,
  children,
  className = '',
}: {
  title?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({
  icon,
  label,
  value,
  delta,
  note,
}: {
  icon: string;
  label: ReactNode;
  value: ReactNode;
  delta?: number | null;
  note?: ReactNode;
}) {
  return (
    <div className="card kpi">
      <div className="ico">
        <Icon name={icon} size={22} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="label">{label}</div>
        <div className="value">{value}</div>
        {delta !== undefined && delta !== null && (
          <div className={`delta ${delta >= 0 ? 'up' : 'down'}`}>
            {delta >= 0 ? '▲' : '▼'} {Math.abs(delta).toFixed(1)}%
          </div>
        )}
        {note && <div className="small faint">{note}</div>}
      </div>
    </div>
  );
}

export function PageHead({
  title,
  sub,
  children,
}: {
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

export function Badge({ kind = '', children }: { kind?: string; children: ReactNode }) {
  return <span className={`badge ${kind}`}>{children}</span>;
}

/** Status badge with a translated label: key prefix + value, e.g. s.active. */
export function StatusBadge({ value, prefix = 's.' }: { value: string; prefix?: string }) {
  const { t } = useSession();
  const kind: Record<string, string> = {
    active: 'ok',
    approved: 'ok',
    received: 'ok',
    closed: '',
    discounted: 'accent',
    proposed: 'info',
    pending: 'warn',
    pending_approval: 'warn',
    in_transit: 'info',
    blocked: 'bad',
    expired: 'bad',
    rejected: 'bad',
    disabled: 'bad',
    locked: 'bad',
    open: 'warn',
    acknowledged: 'info',
    written_off: '',
    depleted: '',
  };
  let label: string;
  try {
    label = t(`${prefix}${value}` as TKey);
  } catch {
    label = value;
  }
  return <Badge kind={kind[value] ?? ''}>{label}</Badge>;
}

export function Urgency({ value }: { value: string }) {
  const { t } = useSession();
  return <Badge kind={value}>{t(`u.${value}` as TKey)}</Badge>;
}

export function Loading() {
  return (
    <div className="empty">
      <span className="spin" />
    </div>
  );
}

export function Empty({ children }: { children?: ReactNode }) {
  const { t } = useSession();
  return <div className="empty">{children ?? t('c.empty')}</div>;
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  const { t } = useSession();
  return (
    <div className="notice bad row" style={{ justifyContent: 'space-between' }}>
      <span>{error}</span>
      {onRetry && (
        <button className="btn sm" onClick={onRetry}>
          {t('c.retry')}
        </button>
      )}
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal>
        <div className="card-head">
          <h2>{title}</h2>
          <button className="iconbtn" onClick={onClose} aria-label="close">
            <Icon name="x" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({
  label,
  children,
  full,
  hint,
}: {
  label: ReactNode;
  children: ReactNode;
  full?: boolean;
  hint?: ReactNode;
}) {
  return (
    <label className={`field ${full ? 'full' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && <span className="faint small">{hint}</span>}
    </label>
  );
}

let toastSet: ((t: { text: string; bad?: boolean } | null) => void) | null = null;
export function toast(text: string, bad = false) {
  toastSet?.({ text, bad });
}
export function Toaster() {
  const [t, setT] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => {
    toastSet = setT;
    return () => {
      toastSet = null;
    };
  }, []);
  useEffect(() => {
    if (!t) return;
    const id = setTimeout(() => setT(null), 5000);
    return () => clearTimeout(id);
  }, [t]);
  return t ? <div className={`toast ${t.bad ? 'bad' : ''}`}>{t.text}</div> : null;
}

/** Hidden behind a permission check, so users never see buttons they cannot use. */
export function Can({ perm, children }: { perm: string | string[]; children: ReactNode }) {
  const { can } = useSession();
  return <>{can(...(Array.isArray(perm) ? perm : [perm])) ? children : null}</>;
}

export function NoAccess() {
  const { t } = useSession();
  return <div className="notice warn">{t('c.noPermission')}</div>;
}

export function BranchSelect({
  value,
  onChange,
  branches,
}: {
  value: string;
  onChange: (v: string) => void;
  branches: { id: string; name: string }[];
}) {
  const { t, me } = useSession();
  if (me.scope === 'branch') return null;
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{ width: 'auto', minWidth: 180 }}
    >
      <option value="">{t('c.allBranches')}</option>
      {branches.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))}
    </select>
  );
}
