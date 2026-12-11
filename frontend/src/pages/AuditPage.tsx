import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, qs } from '../api/client';
import type { Page } from '../api/types';
import { Empty, Pager, Spinner, dateTime } from '../components/ui';

interface Log { id: number; userEmail?: string; action: string; entityType?: string; entityId?: string; details?: string; ipAddress?: string; createdAt: string }

export default function AuditPage() {
  const { t } = useTranslation();
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Page<Log> | null>(null);
  useEffect(() => { api.get<Page<Log>>(`/api/audit${qs({ page, size: 50 })}`).then(setData).catch(() => {}); }, [page]);
  return (
    <div className="space-y-4">
      <h1 className="page-title">{t('nav.audit')}</h1>
      <div className="card overflow-x-auto">
        {!data ? <Spinner /> : data.content.length === 0 ? <Empty /> : (
          <table className="table text-xs">
            <thead><tr><th>{t('common.date')}</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th><th>IP</th></tr></thead>
            <tbody>{data.content.map(l => (
              <tr key={l.id}><td className="whitespace-nowrap muted">{dateTime(l.createdAt)}</td><td>{l.userEmail ?? 'system'}</td><td className="font-mono">{l.action}</td>
                <td>{l.entityType} {l.entityId}</td><td className="max-w-md truncate font-mono muted" title={l.details}>{l.details}</td><td className="muted">{l.ipAddress}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {data && <Pager page={page} totalPages={data.totalPages} onChange={setPage} />}
    </div>
  );
}
