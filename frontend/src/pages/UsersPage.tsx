import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { Role, User } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Field, Modal, Spinner, dateTime, errorText } from '../components/ui';

const ROLES: Role[] = ['SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER', 'ANALYST', 'READ_ONLY'];

export default function UsersPage() {
  const { t } = useTranslation();
  const { user: me } = useAuth();
  const [users, setUsers] = useState<User[] | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const load = useCallback(() => api.get<User[]>('/api/users').then(setUsers).catch(e => setMsg({ kind: 'error', text: errorText(t, e) })), [t]);
  useEffect(() => { load(); }, [load]);
  const update = (u: User, patch: Partial<{ role: Role; enabled: boolean }>) =>
    api.put(`/api/users/${u.id}`, patch).then(() => { setMsg({ kind: 'success', text: t('common.saved') }); load(); }).catch(e => setMsg({ kind: 'error', text: errorText(t, e) }));
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="page-title">{t('users.title')}</h1><button className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> {t('users.new')}</button></div>
      {msg && <Alert kind={msg.kind} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <div className="card overflow-x-auto">
        {!users ? <Spinner /> : (
          <table className="table">
            <thead><tr><th>{t('auth.fullName')}</th><th>{t('auth.email')}</th><th>{t('users.role')}</th><th>{t('users.enabled')}</th><th>{t('users.lastLogin')}</th><th /></tr></thead>
            <tbody>{users.map(u => (
              <tr key={u.id}>
                <td className="font-medium">{u.fullName}</td><td>{u.email}</td>
                <td><select className="input w-auto py-1" value={u.role} onChange={e => update(u, { role: e.target.value as Role })} disabled={u.id === me?.id}>
                  {ROLES.map(r => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}</select></td>
                <td><input type="checkbox" checked={u.enabled} disabled={u.id === me?.id} onChange={e => update(u, { enabled: e.target.checked })} aria-label={t('users.enabled')} /></td>
                <td className="text-xs muted">{dateTime(u.lastLoginAt)}</td>
                <td>{u.id !== me?.id && <button className="btn-ghost p-1.5 text-red-600" aria-label={t('common.delete')} onClick={() => window.confirm(t('common.confirmDelete')) && api.del(`/api/users/${u.id}`).then(load).catch(e => setMsg({ kind: 'error', text: errorText(t, e) }))}><Trash2 className="h-4 w-4" /></button>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {creating && <CreateUser onClose={() => setCreating(false)} onDone={() => { setCreating(false); load(); }} />}
    </div>
  );
}

function CreateUser({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ fullName: '', email: '', password: '', role: 'READ_ONLY' as Role });
  const [err, setErr] = useState<string | null>(null);
  const submit = (e: FormEvent) => { e.preventDefault(); api.post('/api/users', f).then(onDone).catch(ex => setErr(errorText(t, ex))); };
  return (
    <Modal open title={t('users.new')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label={t('auth.fullName')}><input className="input" required value={f.fullName} onChange={e => setF({ ...f, fullName: e.target.value })} /></Field>
        <Field label={t('auth.email')}><input className="input" type="email" required value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
        <Field label={t('auth.password')} hint={t('auth.passwordRule')}><input className="input" type="password" required minLength={8} value={f.password} onChange={e => setF({ ...f, password: e.target.value })} /></Field>
        <Field label={t('users.role')}><select className="input" value={f.role} onChange={e => setF({ ...f, role: e.target.value as Role })}>{ROLES.map(r => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}</select></Field>
        {err && <Alert>{err}</Alert>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button><button className="btn-primary">{t('common.save')}</button></div>
      </form>
    </Modal>
  );
}
