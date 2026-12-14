'use client';
import { useState } from 'react';
import { Icon } from '@/components/icons';
import { useData, useSession } from '@/components/session';
import { Badge, Card, Empty, ErrorBox, Loading, PageHead, StatusBadge, toast } from '@/components/ui';
import { api, ApiError, errorText } from '@/lib/api';
import { confirmDialog } from '@/lib/confirm';
import { formatDateTime } from '@/lib/i18n';

/** Permission requests: a user asks for a permission (for example to print the journal), an admin decides. */
export default function Access() {
  const { t, can } = useSession();
  const isAdmin = can('user.manage');
  const [status, setStatus] = useState('pending');
  const { data, error, loading, reload } = useData<any[]>(`/access-requests${status ? `?status=${status}` : ''}`, [status]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const ask = async () => {
    if (!(await confirmDialog({ title: t('j.ask.confirm') }))) return;
    try {
      await api('/access-requests', { body: { permission: 'journal.export', note: note || null } });
      setNote('');
      toast(t('j.ask.sent'));
      reload();
    } catch (e) {
      toast(e instanceof ApiError && e.status === 409 ? t('j.ask.already') : errorText(e), true);
    }
  };
  const decide = async (r: any, decision: 'approved' | 'rejected') => {
    try {
      await api(`/access-requests/${r.id}/decision`, { body: { decision, note: notes[r.id] || null } });
      toast(t('c.done'));
      reload();
    } catch (e) {
      toast(errorText(e), true);
    }
  };
  const revoke = async (r: any) => {
    if (!(await confirmDialog({ title: t('rq.revokeConfirm', { name: r.user_name }), danger: true }))) return;
    try {
      await api(`/access-requests/${r.id}/revoke`, { body: {} });
      toast(t('c.done'));
      reload();
    } catch (e) {
      toast(errorText(e), true);
    }
  };
  return (
    <>
      <PageHead title={t('rq.title')} sub={t('rq.sub')}>
        <div className="tabs">
          {['pending', 'approved', 'rejected', ''].map((s) => (
            <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>
              {s ? t(`s.${s}` as any) : t('c.all')}
            </button>
          ))}
        </div>
      </PageHead>
      {!can('journal.export') && (
        <Card title={t('rq.askTitle')}>
          <p className="muted small" style={{ marginTop: 0 }}>{t('rq.askHint')}</p>
          <div className="row" style={{ gap: 8 }}>
            <input placeholder={t('rq.note')} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} style={{ flex: 1 }} />
            <button className="btn primary" onClick={ask}>
              <Icon name="shield" size={16} /> {t('j.ask.btn')}
            </button>
          </div>
        </Card>
      )}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && data.length === 0 && (
        <Card>
          <Empty />
        </Card>
      )}
      <div className="stack">
        {data?.map((r) => (
          <Card
            key={r.id}
            title={
              <span className="row">
                <Badge kind="info">{t('rq.perm.journal.export')}</Badge> {r.user_name}
              </span>
            }
            sub={`${r.branch_name ?? ''} · ${formatDateTime(r.created_at)} · ${r.account_code ?? ''}`}
            actions={r.status === 'revoked' ? <Badge>{t('rq.revoked')}</Badge> : <StatusBadge value={r.status} />}
          >
            {r.note && <p style={{ marginTop: 0 }}>{r.note}</p>}
            {r.decided_name && (
              <p className="muted small" style={{ marginTop: 0 }}>
                {t('ap.decidedBy')}: {r.decided_name} {r.decision_note ? `· ${r.decision_note}` : ''}
              </p>
            )}
            {isAdmin && r.status === 'pending' && (
              <div className="row" style={{ gap: 8 }}>
                <input placeholder={t('rq.decisionNote')} value={notes[r.id] ?? ''} maxLength={500} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} style={{ flex: 1 }} />
                <button className="btn primary" onClick={() => decide(r, 'approved')}>
                  {t('rq.approve')}
                </button>
                <button className="btn" onClick={() => decide(r, 'rejected')}>
                  {t('rq.reject')}
                </button>
              </div>
            )}
            {isAdmin && r.status === 'approved' && (
              <button className="btn" onClick={() => revoke(r)}>
                {t('rq.revoke')}
              </button>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
