'use client';
import { useState } from 'react';
import { Bars } from '@/components/charts';
import { useData, useSession } from '@/components/session';
import {
  Badge,
  Can,
  Card,
  Empty,
  ErrorBox,
  Kpi,
  Loading,
  NoAccess,
  PageHead,
  StatusBadge,
  toast,
} from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { azn, formatDateTime, type TKey } from '@/lib/i18n';

type Tab = 'alerts' | 'audit' | 'logins' | 'sessions';

export default function Security() {
  const { t, can } = useSession();
  const [tab, setTab] = useState<Tab>('alerts');
  const ov = useData<any>(can('security.view') ? '/security/overview' : null);
  if (!can('security.view')) return <NoAccess />;
  const tabs: [Tab, TKey, boolean][] = [
    ['alerts', 'sec.alerts', true],
    ['audit', 'sec.audit', can('audit.view')],
    ['logins', 'sec.logins', can('audit.view')],
    ['sessions', 'sec.sessions', can('user.manage')],
  ];
  return (
    <>
      <PageHead title={t('sec.title')} sub={t('sec.protected')}>
        <Can perm="audit.view">
          <VerifyButton />
        </Can>
      </PageHead>
      {ov.error && <ErrorBox error={ov.error} />}
      {ov.data && (
        <div className="grid" style={{ marginBottom: 16 }}>
          <div className="grid g4">
            <Kpi
              icon="alert"
              label={t('d.alerts')}
              value={ov.data.open_alerts}
              note={`${t('u.high')}: ${ov.data.high_alerts}`}
            />
            <Kpi icon="layers" label={t('sec.held')} value={ov.data.held_removals} />
            <Kpi
              icon="shield"
              label={t('sec.failed24')}
              value={ov.data.failed_logins_24h}
              note={`${t('sec.locked')}: ${ov.data.locked_users}`}
            />
            <Kpi icon="wallet" label={t('sec.removed30')} value={azn(ov.data.removed_value_30d)} />
          </div>
          <div className="grid g2">
            <Card title={t('sec.alerts')} sub={t('d.lastDays', { n: 30 })}>
              <Bars rows={ov.data.byBranch.map((b: any) => ({ label: b.name, value: b.alerts }))} />
            </Card>
            <Card title={t('sec.topUsers')}>
              {ov.data.topUsers.length === 0 ? (
                <Empty />
              ) : (
                <Bars
                  rows={ov.data.topUsers.map((u: any) => ({
                    label: `${u.full_name.replace(/^DEMO\s+/, '')} (${u.account_code})`,
                    value: u.units,
                  }))}
                />
              )}
            </Card>
          </div>
        </div>
      )}
      <Card>
        <div className="tabs" style={{ marginBottom: 12 }}>
          {tabs
            .filter((x) => x[2])
            .map(([k, label]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {t(label)}
              </button>
            ))}
        </div>
        {tab === 'alerts' && <Alerts onChange={ov.reload} />}
        {tab === 'audit' && <Audit />}
        {tab === 'logins' && <Logins />}
        {tab === 'sessions' && <Sessions />}
      </Card>
    </>
  );
}

function VerifyButton() {
  const { t } = useSession();
  return (
    <button
      className="btn"
      onClick={async () => {
        try {
          const r = await api('/security/audit/verify');
          toast(
            r.ok ? t('sec.chainOk', { n: r.records }) : t('sec.chainBad', { n: r.brokenAt }),
            !r.ok,
          );
        } catch (e) {
          toast(errorText(e), true);
        }
      }}
    >
      {t('sec.verify')}
    </button>
  );
}

function Alerts({ onChange }: { onChange: () => void }) {
  const { t, can, href } = useSession();
  const [state, setState] = useState('open');
  const { data, loading, reload } = useData<any[]>(
    `/security/alerts${state ? `?state=${state}` : ''}`,
    [state],
  );
  const set = async (id: string, s: string) => {
    try {
      await api(`/security/alerts/${id}`, { body: { state: s } });
      reload();
      onChange();
    } catch (e) {
      toast(errorText(e), true);
    }
  };
  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        {['open', 'acknowledged', 'closed', ''].map((s) => (
          <button
            key={s}
            className={`btn sm ${state === s ? 'primary' : ''}`}
            onClick={() => setState(s)}
          >
            {s ? t(`s.${s}` as TKey) : t('c.all')}
          </button>
        ))}
      </div>
      {loading && !data && <Loading />}
      {data && data.length === 0 && <Empty />}
      {data && data.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('c.date')}</th>
                <th />
                <th>{t('sec.alerts')}</th>
                <th>{t('c.branch')}</th>
                <th>{t('sec.actor')}</th>
                <th>{t('c.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id}>
                  <td className="small nowrap">{formatDateTime(a.created_at)}</td>
                  <td>
                    <Badge kind={a.severity}>{t(`u.${a.severity}` as TKey)}</Badge>
                  </td>
                  <td>
                    {a.title}
                    {a.details?.score !== undefined && (
                      <div className="small faint">Risk {a.details.score}/100</div>
                    )}
                  </td>
                  <td className="muted">{a.branch_name}</td>
                  <td className="small">
                    {a.user_name}
                    <div className="faint">{a.account_code}</div>
                  </td>
                  <td>
                    <StatusBadge value={a.state} />
                    {a.approval_status && (
                      <div className="small faint">{t(`s.${a.approval_status}` as TKey)}</div>
                    )}
                  </td>
                  <td className="right nowrap">
                    {a.approval_id && a.approval_status === 'pending' && (
                      <a className="btn sm" href={href('/approvals')}>
                        {t('nav.approvals')}
                      </a>
                    )}{' '}
                    {a.state !== 'closed' && can('inventory.approve_removal') && (
                      <>
                        {a.state === 'open' && (
                          <button
                            className="btn sm ghost"
                            onClick={() => set(a.id, 'acknowledged')}
                          >
                            {t('sec.ack')}
                          </button>
                        )}
                        <button className="btn sm ghost" onClick={() => set(a.id, 'closed')}>
                          {t('sec.close')}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Audit() {
  const { t } = useSession();
  const [f, setF] = useState({ action: '', actor: '', from: '', to: '' });
  const [q, setQ] = useState(f);
  const { data, loading } = useData<any[]>(
    `/security/audit?${new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v)))}`,
    [q],
  );
  return (
    <>
      <form
        className="row"
        style={{ marginBottom: 10 }}
        onSubmit={(e) => (e.preventDefault(), setQ(f))}
      >
        <input
          placeholder={`${t('sec.action')} (stock., user., auth.)`}
          value={f.action}
          onChange={(e) => setF({ ...f, action: e.target.value })}
          style={{ width: 220 }}
        />
        <input
          placeholder={`${t('sec.actor')} / MA-…`}
          value={f.actor}
          onChange={(e) => setF({ ...f, actor: e.target.value })}
          style={{ width: 200 }}
        />
        <input
          type="date"
          value={f.from}
          onChange={(e) => setF({ ...f, from: e.target.value })}
          style={{ width: 160 }}
        />
        <input
          type="date"
          value={f.to}
          onChange={(e) => setF({ ...f, to: e.target.value })}
          style={{ width: 160 }}
        />
        <button className="btn">{t('c.search').replace('…', '')}</button>
      </form>
      {loading && !data && <Loading />}
      {data && data.length === 0 && <Empty />}
      {data && data.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{t('c.date')}</th>
                <th>{t('sec.action')}</th>
                <th>{t('sec.actor')}</th>
                <th>{t('c.branch')}</th>
                <th>{t('c.details')}</th>
                <th>hash</th>
              </tr>
            </thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id}>
                  <td className="faint small">{a.id}</td>
                  <td className="small nowrap">{formatDateTime(a.created_at)}</td>
                  <td>
                    <Badge kind="info">{a.action}</Badge>
                  </td>
                  <td className="small">
                    {a.actor_name ?? 'system'}
                    <div className="faint">{a.actor_code}</div>
                  </td>
                  <td className="small muted">{a.branch_name}</td>
                  <td className="small" style={{ maxWidth: 360 }}>
                    <details>
                      <summary>
                        {a.entity_type} {a.entity_id ? `· ${String(a.entity_id).slice(0, 8)}` : ''}
                      </summary>
                      <pre className="json">
                        {JSON.stringify(
                          { before: a.before, after: a.after, metadata: a.metadata, ip: a.ip },
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                  </td>
                  <td className="mono faint small">{a.hash.slice(0, 10)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Logins() {
  const { t } = useSession();
  const { data, loading } = useData<any[]>('/security/logins');
  const bad = [
    'password_fail',
    'otp_fail',
    'locked',
    'otp_rate_limited',
    'otp_send_failed',
    'unknown_account',
    'disabled_account',
  ];
  if (loading && !data) return <Loading />;
  if (!data?.length) return <Empty />;
  return (
    <div className="table-wrap">
      <table>
        <tbody>
          {data.map((e) => (
            <tr key={e.id}>
              <td className="small nowrap">{formatDateTime(e.created_at)}</td>
              <td>
                <Badge kind={bad.includes(e.event) ? 'bad' : e.event === 'otp_ok' ? 'ok' : ''}>
                  {e.event}
                </Badge>
              </td>
              <td>
                {e.full_name ?? e.identifier}
                <div className="small faint">{e.account_code}</div>
              </td>
              <td className="mono small">{e.ip}</td>
              <td
                className="small faint"
                style={{
                  maxWidth: 320,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {e.user_agent}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Sessions() {
  const { t, me } = useSession();
  const { data, loading, reload } = useData<any[]>('/security/sessions');
  if (loading && !data) return <Loading />;
  if (!data?.length) return <Empty />;
  return (
    <table>
      <tbody>
        {data.map((s) => (
          <tr key={s.id}>
            <td>
              {s.full_name}
              <div className="small faint">{s.account_code}</div>
            </td>
            <td className="mono small">{s.ip}</td>
            <td className="small">{formatDateTime(s.last_seen_at)}</td>
            <td className="small faint">→ {formatDateTime(s.expires_at)}</td>
            <td className="right">
              {s.id !== (me as any).sessionId && (
                <button
                  className="btn sm danger"
                  onClick={async () => {
                    try {
                      await api(`/security/sessions/${s.id}/revoke`, { body: {} });
                      reload();
                    } catch (e) {
                      toast(errorText(e), true);
                    }
                  }}
                >
                  {t('sec.revoke')}
                </button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
