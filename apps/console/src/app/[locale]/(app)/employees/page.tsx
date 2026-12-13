'use client';
import { useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { useData, useSession } from '@/components/session';
import {
  Badge,
  Can,
  Card,
  Empty,
  ErrorBox,
  Field,
  Loading,
  Modal,
  PageHead,
  StatusBadge,
  toast,
} from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { formatDateTime, type TKey } from '@/lib/i18n';

const ROLES = ['company_admin', 'branch_manager', 'branch_employee'] as const;

export default function Employees() {
  const { t } = useSession();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const { data, error, loading, reload } = useData<any[]>(
    `/users${query ? `?q=${encodeURIComponent(query)}` : ''}`,
    [query],
  );
  const branches = useData<any[]>('/branches');
  const [create, setCreate] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [temp, setTemp] = useState<any>(null);
  const [branch, setBranch] = useState(''); // '' = all, 'hq' = head office (no branch), otherwise a branch id
  const [view, setView] = useState<'table' | 'groups'>('table');
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of data ?? []) m.set(u.branch_id ?? 'hq', (m.get(u.branch_id ?? 'hq') ?? 0) + 1);
    return m;
  }, [data]);
  const shown = useMemo(
    () => (data ?? []).filter((u) => !branch || (u.branch_id ?? 'hq') === branch),
    [data, branch],
  );
  const groups = useMemo(() => {
    const out: { id: string; name: string; users: any[] }[] = [
      { id: 'hq', name: t('em.hq'), users: shown.filter((u) => !u.branch_id) },
      ...(branches.data ?? []).map((b: any) => ({ id: b.id, name: b.name, users: shown.filter((u) => u.branch_id === b.id) })),
    ];
    return out.filter((g) => g.users.length > 0 || (!branch && g.id !== 'hq'));
  }, [shown, branches.data, branch, t]);
  const roleRank = (r: string) => (r === 'company_admin' ? 0 : r === 'branch_manager' ? 1 : 2);
  return (
    <>
      <PageHead title={t('em.title')} sub={data ? `${shown.length}` : undefined}>
        <Can perm="user.manage">
          <button className="btn primary" onClick={() => setCreate(true)}>
            <Icon name="plus" size={16} /> {t('em.new')}
          </button>
        </Can>
      </PageHead>
      <Card>
        <form
          className="row"
          style={{ marginBottom: 12 }}
          onSubmit={(e) => (e.preventDefault(), setQuery(q))}
        >
          <input
            style={{ maxWidth: 360 }}
            placeholder={`${t('em.fullName')}, ${t('em.email')}, MA-…`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </form>
        {data && (
          <div className="row" style={{ marginBottom: 12, justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <button className={`chip-btn ${branch === '' ? 'on' : ''}`} onClick={() => setBranch('')}>
                {t('x.allBranches')} ({data.length})
              </button>
              {counts.has('hq') && (
                <button className={`chip-btn ${branch === 'hq' ? 'on' : ''}`} onClick={() => setBranch('hq')}>
                  {t('em.hq')} ({counts.get('hq')})
                </button>
              )}
              {(branches.data ?? []).map((b: any) => (
                <button key={b.id} className={`chip-btn ${branch === b.id ? 'on' : ''}`} onClick={() => setBranch(b.id)}>
                  {b.name} ({counts.get(b.id) ?? 0})
                </button>
              ))}
            </div>
            <div className="tabs">
              <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>
                {t('em.viewTable')}
              </button>
              <button className={view === 'groups' ? 'on' : ''} onClick={() => setView('groups')}>
                {t('em.viewBranches')}
              </button>
            </div>
          </div>
        )}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {loading && !data && <Loading />}
        {data && shown.length === 0 && <Empty />}
        {data && shown.length > 0 && view === 'groups' && (
          <div className="stack" style={{ gap: 16 }}>
            {groups.map((g) => (
              <div key={g.id}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <b>
                    {g.name} <span className="muted small">({g.users.length})</span>
                  </b>
                </div>
                {g.users.length === 0 ? (
                  <div className="muted small">{t('em.noStaff')}</div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <tbody>
                        {[...g.users].sort((a, b) => roleRank(a.role) - roleRank(b.role) || a.full_name.localeCompare(b.full_name)).map((u) => (
                          <tr key={u.id} className="click" onClick={() => setOpen(u.id)}>
                            <td>
                              <b>{u.full_name}</b>
                              <div className="small faint">{u.email}</div>
                            </td>
                            <td>{t(`role.${u.role}` as TKey)}</td>
                            <td className="small">{u.last_login_at ? formatDateTime(u.last_login_at) : '—'}</td>
                            <td>
                              <StatusBadge value={u.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {data && shown.length > 0 && view === 'table' && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('em.fullName')}</th>
                  <th>{t('em.account')}</th>
                  <th>{t('em.role')}</th>
                  <th>{t('c.branch')}</th>
                  <th>{t('em.lastLogin')}</th>
                  <th className="right">{t('em.movements30')}</th>
                  <th className="right">{t('em.alerts')}</th>
                  <th>{t('c.status')}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((u) => (
                  <tr key={u.id} className="click" onClick={() => setOpen(u.id)}>
                    <td>
                      <b>{u.full_name}</b>
                      <div className="small faint">{u.email}</div>
                    </td>
                    <td className="mono">{u.account_code}</td>
                    <td>{t(`role.${u.role}` as TKey)}</td>
                    <td className="muted">{u.branch_name ?? '—'}</td>
                    <td className="small">
                      {u.last_login_at ? formatDateTime(u.last_login_at) : '—'}
                    </td>
                    <td className="right">{u.movements_30d}</td>
                    <td className="right">
                      {u.open_alerts > 0 ? <Badge kind="warn">{u.open_alerts}</Badge> : 0}
                    </td>
                    <td>
                      <StatusBadge value={u.status} />{' '}
                      {u.must_change_password && <Badge kind="info">temp</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {create && (
        <UserForm
          branches={branches.data ?? []}
          onClose={() => setCreate(false)}
          onDone={(r) => (setCreate(false), setTemp(r), reload())}
        />
      )}
      {open && (
        <UserDetail
          id={open}
          branches={branches.data ?? []}
          onClose={() => setOpen(null)}
          onChanged={reload}
          onTemp={setTemp}
        />
      )}
      {temp && (
        <Modal title={t('em.temp')} onClose={() => setTemp(null)}>
          <div className="stack">
            {temp.accountCode && (
              <div>
                {t('em.account')}: <b className="mono">{temp.accountCode}</b>
              </div>
            )}
            <div className="otp mono" style={{ userSelect: 'all' }}>
              {temp.temporaryPassword}
            </div>
            <div className="small muted">
              {t('em.emailStatus')}: {t(`mail.${temp.emailDelivery}` as TKey)}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

function UserForm({
  branches,
  onClose,
  onDone,
  initial,
}: {
  branches: any[];
  onClose: () => void;
  onDone: (r: any) => void;
  initial?: any;
}) {
  const { t, me } = useSession();
  const [f, setF] = useState({
    fullName: initial?.full_name ?? '',
    email: initial?.email ?? '',
    role: initial?.role ?? 'branch_employee',
    branchId: initial?.branch_id ?? '',
    locale: initial?.preferred_locale ?? 'az',
  });
  const [err, setErr] = useState<string | null>(null);
  const roles = ROLES.filter(
    (r) => me.role === 'company_admin' || me.role === 'super_admin' || r !== 'company_admin',
  );
  const save = async () => {
    try {
      const body = { ...f, branchId: f.role === 'company_admin' ? null : f.branchId || null };
      const r = initial
        ? await api(`/users/${initial.id}`, {
            method: 'PATCH',
            body: {
              fullName: body.fullName,
              role: body.role,
              branchId: body.branchId,
              locale: body.locale,
            },
          })
        : await api('/users', { body });
      toast(t('c.saved'));
      onDone(initial ? null : r);
    } catch (e) {
      setErr(errorText(e));
    }
  };
  return (
    <Modal title={initial ? initial.full_name : t('em.new')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), save())}>
        {err && <div className="notice bad">{err}</div>}
        <div className="form-grid">
          <Field label={t('em.fullName')}>
            <input
              value={f.fullName}
              onChange={(e) => setF({ ...f, fullName: e.target.value })}
              required
            />
          </Field>
          <Field label={t('em.email')}>
            <input
              type="email"
              value={f.email}
              onChange={(e) => setF({ ...f, email: e.target.value })}
              required
              disabled={!!initial}
            />
          </Field>
          <Field label={t('em.role')}>
            <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {t(`role.${r}` as TKey)}
                </option>
              ))}
            </select>
          </Field>
          {f.role !== 'company_admin' && (
            <Field label={t('c.branch')}>
              <select
                value={f.branchId}
                onChange={(e) => setF({ ...f, branchId: e.target.value })}
                required
              >
                <option value="" />
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label={t('st.language')}>
            <select value={f.locale} onChange={(e) => setF({ ...f, locale: e.target.value })}>
              <option value="az">Azərbaycan</option>
              <option value="en">English</option>
              <option value="ru">Русский</option>
            </select>
          </Field>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            {t('c.cancel')}
          </button>
          <button className="btn primary">{t('c.save')}</button>
        </div>
      </form>
    </Modal>
  );
}

function UserDetail({
  id,
  branches,
  onClose,
  onChanged,
  onTemp,
}: {
  id: string;
  branches: any[];
  onClose: () => void;
  onChanged: () => void;
  onTemp: (r: any) => void;
}) {
  const { t, can, me } = useSession();
  const { data, reload } = useData<any>(`/users/${id}`, [id]);
  // Password reset only exists in password sign-in; with email codes there are no passwords.
  const { data: auth } = useData<{ mode?: string }>('/auth/config');
  const [edit, setEdit] = useState(false);
  const act = async (fn: () => Promise<any>) => {
    try {
      const r = await fn();
      if (r?.temporaryPassword) onTemp(r);
      toast(t('c.done'));
      reload();
      onChanged();
    } catch (e) {
      toast(errorText(e), true);
    }
  };
  return (
    <Modal title={data?.full_name ?? t('em.title')} onClose={onClose} wide>
      {!data ? (
        <Loading />
      ) : (
        <div className="stack">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row">
              <Badge kind="accent">{data.account_code}</Badge>
              <span>{t(`role.${data.role}` as TKey)}</span>
              <span className="muted">{data.branch_name ?? ''}</span>
              <StatusBadge value={data.status} />
            </div>
            {can('user.manage') && data.id !== me.id && (
              <div className="row">
                <button className="btn sm" onClick={() => setEdit(true)}>
                  {t('c.edit')}
                </button>
                {(auth?.mode ?? 'password_otp') === 'password_otp' && (
                  <button
                    className="btn sm"
                    onClick={() => act(() => api(`/users/${id}/reset-password`, { body: {} }))}
                  >
                    {t('em.reset')}
                  </button>
                )}
                {data.status === 'disabled' ? (
                  <button
                    className="btn sm ok"
                    onClick={() =>
                      act(() =>
                        api(`/users/${id}`, { method: 'PATCH', body: { status: 'active' } }),
                      )
                    }
                  >
                    {t('em.enable')}
                  </button>
                ) : (
                  <button
                    className="btn sm danger"
                    onClick={() =>
                      act(() =>
                        api(`/users/${id}`, { method: 'PATCH', body: { status: 'disabled' } }),
                      )
                    }
                  >
                    {t('em.disable')}
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="grid g2">
            <Card title={t('p.movements')}>
              {data.movements.length === 0 ? (
                <Empty />
              ) : (
                data.movements.map((m: any, i: number) => (
                  <div key={i} className="row small" style={{ justifyContent: 'space-between' }}>
                    <span>
                      {t(`mv.${m.movement_type}` as TKey)}{' '}
                      <b className={m.quantity < 0 ? 'down' : 'up'}>{m.quantity}</b> · {m.full_name}
                    </span>
                    <span className="faint">{formatDateTime(m.created_at)}</span>
                  </div>
                ))
              )}
            </Card>
            <Card title={t('sec.logins')}>
              {data.logins.length === 0 ? (
                <Empty />
              ) : (
                data.logins.map((l: any, i: number) => (
                  <div key={i} className="row small" style={{ justifyContent: 'space-between' }}>
                    <Badge kind={l.event.includes('fail') ? 'bad' : ''}>{l.event}</Badge>
                    <span className="mono faint">{l.ip}</span>
                    <span className="faint">{formatDateTime(l.created_at)}</span>
                  </div>
                ))
              )}
            </Card>
            <Card title={t('em.activity')}>
              {data.actions.slice(0, 15).map((a: any, i: number) => (
                <div key={i} className="row small" style={{ justifyContent: 'space-between' }}>
                  <Badge kind="info">{a.action}</Badge>
                  <span className="faint">{formatDateTime(a.created_at)}</span>
                </div>
              ))}
            </Card>
            <Card title={t('sec.alerts')}>
              {data.alerts.length === 0 ? (
                <Empty />
              ) : (
                data.alerts.map((a: any) => (
                  <div key={a.id} className="small">
                    <Badge kind={a.severity}>{t(`u.${a.severity}` as TKey)}</Badge> {a.title}
                  </div>
                ))
              )}
            </Card>
          </div>
        </div>
      )}
      {edit && data && (
        <UserForm
          initial={data}
          branches={branches}
          onClose={() => setEdit(false)}
          onDone={() => (setEdit(false), reload(), onChanged())}
        />
      )}
    </Modal>
  );
}
