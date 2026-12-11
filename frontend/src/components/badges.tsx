import { useTranslation } from 'react-i18next';
import { AlertTriangle, Ban, CheckCircle2, ExternalLink, Eye, ShieldAlert } from 'lucide-react';
import type { BoycottInfo, BoycottStatus, ExpirationStatus } from '../api/types';
import { useAuth } from '../auth/AuthContext';

/**
 * Product name rendering used EVERYWHERE a product is shown:
 *  - boycott products (RESTRICTED, or FLAGGED = on a boycott list) -> RED name, warning icon, red BOYCOTT label
 *  - normal products (CLEAR)                                        -> GREEN name, check icon
 *  - uncertain matches (UNDER_REVIEW)                               -> ORANGE name until an admin decides
 * The same colours are used in light and dark mode.
 */
export function ProductName({ name, status, showLabel = true, className = '' }: { name: string; status?: BoycottStatus; showLabel?: boolean; className?: string }) {
  const { t } = useTranslation();
  const { preferences } = useAuth();
  const restricted = status === 'RESTRICTED';
  const boycott = restricted || status === 'FLAGGED';
  const review = status === 'UNDER_REVIEW';
  const color = !preferences.highlightBoycott ? 'text-slate-900 dark:text-white'
    : boycott ? 'text-red-600 dark:text-red-500'
    : review ? 'text-orange-600 dark:text-orange-400'
    : 'text-green-700 dark:text-green-400';
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      {boycott && <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-500" aria-hidden />}
      {review && <Eye className="h-4 w-4 shrink-0 text-orange-600 dark:text-orange-400" aria-hidden />}
      {!boycott && !review && <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600 dark:text-green-400" aria-hidden />}
      <span className={`font-semibold ${color}`}>{name}</span>
      {boycott && showLabel && (
        <span className="badge bg-red-600 text-white" title={restricted ? t('boycott.pricingRestrictedInfo') : t('boycott.status.FLAGGED')}>
          <Ban className="h-3 w-3" aria-hidden /> {t('boycott.label')}
        </span>
      )}
      {review && showLabel && (
        <span className="badge bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-200">
          <Eye className="h-3 w-3" aria-hidden /> {t('boycott.underReview')}
        </span>
      )}
    </span>
  );
}

/** Colour legend shown above product tables. */
export function BoycottLegend() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs">
      <span className="inline-flex items-center gap-1 font-semibold text-green-700 dark:text-green-400"><CheckCircle2 className="h-4 w-4" /> {t('boycott.legendNormal')}</span>
      <span className="inline-flex items-center gap-1 font-semibold text-red-600 dark:text-red-500"><AlertTriangle className="h-4 w-4" /> {t('boycott.legendBoycott')}</span>
      <span className="inline-flex items-center gap-1 font-semibold text-orange-600 dark:text-orange-400"><Eye className="h-4 w-4" /> {t('boycott.legendReview')}</span>
    </div>
  );
}

export function ExpiryBadge({ status, days }: { status: ExpirationStatus; days?: number | null }) {
  const { t } = useTranslation();
  const style = {
    SAFE: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
    EXPIRING_SOON: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300',
    CRITICAL: 'bg-orange-500 text-white',
    EXPIRED: 'bg-red-600 text-white',
    NO_EXPIRY: 'bg-slate-100 text-slate-600 dark:bg-navy-800 dark:text-slate-300',
  }[status];
  return (
    <span className={`badge ${style}`}>
      {t(`expiry.${status}`)}
      {days !== undefined && days !== null && status !== 'NO_EXPIRY' && status !== 'EXPIRED' && <span className="normal-case">· {days}d</span>}
    </span>
  );
}

export function PricingRestricted({ reason }: { reason?: string }) {
  const { t } = useTranslation();
  return (
    <span className="badge border border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300" title={reason}>
      <ShieldAlert className="h-3 w-3" aria-hidden /> {t('product.pricingRestricted')}
    </span>
  );
}

export function BoycottDetails({ info }: { info: BoycottInfo }) {
  const { t } = useTranslation();
  if (info.status === 'CLEAR') return null;
  const restricted = info.status === 'RESTRICTED';
  return (
    <div className={`rounded-lg border p-3 text-sm ${restricted ? 'border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950/40' : 'border-orange-200 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/30'}`}>
      <div className={`flex items-center gap-2 font-semibold ${restricted ? 'text-red-700 dark:text-red-400' : 'text-orange-800 dark:text-orange-300'}`}>
        <AlertTriangle className="h-4 w-4" /> {t(`boycott.status.${info.status}`)}
        {info.category && <span className="font-normal">· {t(`boycott.category.${info.category}`)}</span>}
      </div>
      {info.reason && <p className="mt-1 text-slate-700 dark:text-slate-300">{info.reason}</p>}
      {info.sourceUrl && (
        <a href={info.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-navy-600 underline dark:text-navy-300">
          {info.sourceTitle ?? info.sourceUrl} <ExternalLink className="h-3 w-3" />
        </a>
      )}
      {restricted && <p className="mt-1 text-xs text-red-700 dark:text-red-400">{t('boycott.pricingRestrictedInfo')}</p>}
    </div>
  );
}
