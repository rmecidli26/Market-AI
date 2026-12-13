'use client';
import { useState } from 'react';
import { Icon } from '@/components/icons';
import { useData, useSession } from '@/components/session';
import {
  Badge,
  Can,
  Card,
  ErrorBox,
  Field,
  Loading,
  Modal,
  PageHead,
  StatusBadge,
  toast,
} from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { azn } from '@/lib/i18n';

export default function Branches() {
  const { t, href, can } = useSession();
  const { data, error, loading, reload } = useData<any[]>('/branches');
  const [edit, setEdit] = useState<any>(null);
  return (
    <>
      <PageHead title={t('b.title')}>
        <Can perm="branch.manage">
          <button className="btn primary" onClick={() => setEdit({})}>
            <Icon name="plus" size={16} /> {t('b.new')}
          </button>
        </Can>
      </PageHead>
      <div className="chart-note" style={{ margin: '-4px 0 12px' }}>{t('b.publicHint')}</div>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      <div className="grid g3">
        {data?.map((b) => (
          <Card
            key={b.id}
            title={b.name}
            sub={`${b.code} · ${b.city ?? ''} ${b.address ? `· ${b.address}` : ''}`}
            actions={
              <>
                <StatusBadge value={b.status} />
                <Can perm="branch.manage">
                  <button className="btn sm" onClick={() => setEdit(b)}>
                    {t('c.edit')}
                  </button>
                </Can>
              </>
            }
          >
            <div className="grid g2" style={{ gap: 10 }}>
              <div>
                <div className="small faint">{t('b.revenue30')}</div>
                <b>{azn(b.revenue_30d)}</b>
              </div>
              <div>
                <div className="small faint">{t('b.units')}</div>
                <b>{b.units}</b>
              </div>
              <div>
                <div className="small faint">{t('b.employees')}</div>
                <b>{b.employees}</b>
              </div>
              <div>
                <div className="small faint">{t('b.near')}</div>
                <b className={b.near_expiry > 0 ? 'down' : ''}>{b.near_expiry}</b>
              </div>
            </div>
            <div className="row" style={{ marginTop: 12, gap: 8 }}>
              {can('report.view') && (
                <a className="btn sm primary" href={href(`/analytics?branch=${b.id}`)}>
                  <Icon name="chart" size={14} /> {t('b.analyse')}
                </a>
              )}
              <a className="btn sm" href={href(`/dashboard?branch=${b.id}`)}>
                <Icon name="cube" size={14} /> {t('b.dash')}
              </a>
            </div>
            <div className="row small" style={{ marginTop: 10 }}>
              {b.is_public ? <Badge kind="info">{t('b.public')}</Badge> : <Badge kind="muted">{t('b.hidden')}</Badge>}
              {b.latitude && (
                <span className="faint mono">
                  {Number(b.latitude).toFixed(4)}, {Number(b.longitude).toFixed(4)}
                </span>
              )}
            </div>
          </Card>
        ))}
      </div>
      {edit && (
        <BranchForm
          b={edit}
          onClose={() => setEdit(null)}
          onDone={() => (setEdit(null), reload())}
        />
      )}
    </>
  );
}

function BranchForm({ b, onClose, onDone }: { b: any; onClose: () => void; onDone: () => void }) {
  const { t } = useSession();
  const [f, setF] = useState({
    code: b.code ?? '',
    name: b.name ?? '',
    city: b.city ?? '',
    address: b.address ?? '',
    latitude: b.latitude ?? '',
    longitude: b.longitude ?? '',
    isPublic: b.is_public ?? true,
    status: b.status ?? 'active',
  });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try {
      const body = {
        ...f,
        latitude: f.latitude === '' ? null : Number(f.latitude),
        longitude: f.longitude === '' ? null : Number(f.longitude),
        city: f.city || null,
        address: f.address || null,
      };
      await api(b.id ? `/branches/${b.id}` : '/branches', {
        method: b.id ? 'PATCH' : 'POST',
        body,
      });
      toast(t('c.saved'));
      onDone();
    } catch (e) {
      setErr(errorText(e));
    }
  };
  return (
    <Modal title={b.id ? b.name : t('b.new')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), save())}>
        {err && <div className="notice bad">{err}</div>}
        <div className="form-grid">
          <Field label={t('c.code')}>
            <input
              value={f.code}
              onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })}
              required
            />
          </Field>
          <Field label={t('c.name')}>
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </Field>
          <Field label={t('b.city')}>
            <input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
          </Field>
          <Field label={t('b.address')}>
            <input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
          </Field>
          <Field label={t('b.lat')}>
            <input
              inputMode="decimal"
              value={f.latitude}
              onChange={(e) => setF({ ...f, latitude: e.target.value })}
            />
          </Field>
          <Field label={t('b.lng')}>
            <input
              inputMode="decimal"
              value={f.longitude}
              onChange={(e) => setF({ ...f, longitude: e.target.value })}
            />
          </Field>
          <label className="check">
            <input
              type="checkbox"
              checked={f.isPublic}
              onChange={(e) => setF({ ...f, isPublic: e.target.checked })}
            />{' '}
            {t('b.public')}
          </label>
          <Field label={t('c.status')}>
            <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              <option value="active">{t('s.active')}</option>
              <option value="inactive">{t('s.inactive')}</option>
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
