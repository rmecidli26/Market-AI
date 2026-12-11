import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertOctagon, AlertTriangle, CheckCheck, Info } from 'lucide-react';
import { api } from '../api/client';
import type { NotificationItem } from '../api/types';
import { Empty, PageHeader, Spinner, dateTime } from '../components/ui';

/** Notification types raised by the backend (scan_alerts, imports, discount engine, Power BI, database). */
const TYPES = ['EXPIRING_SOON', 'EXPIRING_TOMORROW', 'EXPIRED', 'CRITICAL_STOCK', 'OUT_OF_STOCK', 'DISCOUNT_CHANGED', 'IMPORT_SUCCESS', 'IMPORT_ERROR', 'BOYCOTT_REVIEW', 'DATABASE_ERROR', 'POWERBI_ERROR'];

export default function NotificationsPage() {
  const { t, i18n } = useTranslation();
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const az = i18n.language === 'az';
  const [type, setType] = useState('');
  const shown = (items ?? []).filter(n => !type || n.type === type);
  const load = useCallback(() => api.get<NotificationItem[]>(`/api/notifications?unreadOnly=${unreadOnly}&limit=100`).then(setItems).catch(() => setItems([])), [unreadOnly]);
  useEffect(() => { load(); }, [load]);
  const icon = (s: NotificationItem['severity']) => s === 'CRITICAL' ? <AlertOctagon className="h-5 w-5 text-red-600" /> : s === 'WARNING' ? <AlertTriangle className="h-5 w-5 text-orange-500" /> : <Info className="h-5 w-5 text-leaf" />;
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.notifications')} subtitle={t('fm.notif.subtitle')} crumbs={[{ label: 'Market AI', to: '/' }, { label: t('nav.notifications') }]}
        actions={<>
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-4 w-4 accent-leaf" checked={unreadOnly} onChange={e => setUnreadOnly(e.target.checked)} /> {t('notif.unreadOnly')}</label>
          <button className="btn-secondary" onClick={() => api.post('/api/notifications/read-all').then(load)}><CheckCheck className="h-4 w-4" /> {t('notif.markAll')}</button>
        </>} />
      <div className="flex flex-wrap gap-2">
        {['', ...TYPES].map(x => <button key={x} onClick={() => setType(x)} className={type === x ? 'chip border-forest bg-forest text-cream' : 'chip hover:border-matcha'}>{x ? t(`fm.notif.types.${x}`, { defaultValue: x }) : t('common.all')}</button>)}
      </div>
      <div className="card divide-y divide-sand/60 p-0 dark:divide-forest-700">
        {!items ? <Spinner /> : shown.length === 0 ? <Empty>{t('notif.empty')}</Empty> : shown.map(n => (
          <button key={n.id} onClick={() => !n.read && api.post(`/api/notifications/${n.id}/read`).then(load)}
            className={`flex w-full items-start gap-3 px-5 py-4 text-left transition hover:bg-cream/60 dark:hover:bg-forest-700/40 ${n.read ? 'opacity-60' : ''}`}>
            {icon(n.severity)}
            <div className="flex-1">
              <div className="flex items-center gap-2 text-sm font-semibold">{az ? n.titleAz : n.titleEn}{!n.read && <span className="h-2 w-2 rounded-full bg-orange-500" aria-label="unread" />}</div>
              <div className="text-sm muted">{az ? n.messageAz : n.messageEn}</div>
            </div>
            <div className="whitespace-nowrap text-xs muted">{dateTime(n.createdAt)}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
