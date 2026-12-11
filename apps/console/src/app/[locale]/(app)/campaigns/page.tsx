'use client';
import { useState } from 'react';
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
import { azn, formatDate, formatDateTime } from '@/lib/i18n';

export default function Campaigns() {
  const { t } = useSession();
  const { data, error, loading, reload } = useData<any[]>('/campaigns');
  const [create, setCreate] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <PageHead title={t('k.title')} sub={t('k.hint')}>
        <Can perm="campaign.manage">
          <button className="btn primary" onClick={() => setCreate(true)}>
            <Icon name="plus" size={16} /> {t('k.new')}
          </button>
        </Can>
      </PageHead>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && data.length === 0 && (
        <Card>
          <Empty />
        </Card>
      )}
      <div className="grid g3">
        {data?.map((c) => (
          <div
            key={c.id}
            className="card"
            style={{ cursor: 'pointer' }}
            onClick={() => setOpen(c.id)}
          >
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2>{c.name}</h2>
              <StatusBadge value={c.status} />
            </div>
            <div className="muted small" style={{ margin: '4px 0 10px' }}>
              {c.group_name} · {formatDateTime(c.starts_at).slice(0, 10)} –{' '}
              {formatDateTime(c.ends_at).slice(0, 10)}
            </div>
            <div className="grid g3" style={{ gap: 8 }}>
              <div>
                <div className="small faint">{t('k.items')}</div>
                <b>{c.items}</b>
              </div>
              <div>
                <div className="small faint">{t('k.avg')}</div>
                <b>−{Number(c.avg_pct).toFixed(0)}%</b>
              </div>
              <div>
                <div className="small faint">{t('k.expGain')}</div>
                <b className={Number(c.expected_gain) >= 0 ? 'up' : 'down'}>
                  {azn(c.expected_gain, { compact: true })}
                </b>
              </div>
            </div>
            <div className="small faint" style={{ marginTop: 8 }}>
              {c.created_name}
              {c.approved_name ? ` → ${c.approved_name}` : ''}
            </div>
          </div>
        ))}
      </div>
      {create && (
        <CreateCampaign
          onClose={() => setCreate(false)}
          onDone={() => (setCreate(false), reload())}
        />
      )}
      {open && <CampaignDetail id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </>
  );
}

function CreateCampaign({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useSession();
  const meta = useData<any>('/catalog/meta');
  const today = new Date().toISOString().slice(0, 10);
  const week = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const [f, setF] = useState({
    groupId: '',
    name: '',
    startsAt: today,
    endsAt: week,
    branchIds: [] as string[],
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api('/campaigns', {
        body: { ...f, branchIds: f.branchIds.length ? f.branchIds : undefined },
      });
      toast(t('k.created', { i: r.included, s: r.skipped }));
      onDone();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={t('k.new')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), submit())}>
        {err && <div className="notice bad">{err}</div>}
        <div className="notice small">{t('k.hint')}</div>
        <div className="form-grid">
          <Field label={t('p.group')} full>
            <select
              value={f.groupId}
              onChange={(e) =>
                setF({
                  ...f,
                  groupId: e.target.value,
                  name:
                    f.name ||
                    `${meta.data?.groups.find((g: any) => g.id === e.target.value)?.name ?? ''}`,
                })
              }
              required
            >
              <option value="" />
              {meta.data?.groups.map((g: any) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.code})
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('c.name')} full>
            <input
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              required
              minLength={2}
            />
          </Field>
          <Field label={t('k.starts')}>
            <input
              type="date"
              value={f.startsAt}
              onChange={(e) => setF({ ...f, startsAt: e.target.value })}
              required
            />
          </Field>
          <Field label={t('k.ends')}>
            <input
              type="date"
              value={f.endsAt}
              onChange={(e) => setF({ ...f, endsAt: e.target.value })}
              required
            />
          </Field>
          <Field label={t('nav.branches')} full>
            <div className="row">
              {meta.data?.branches.map((b: any) => (
                <label key={b.id} className="check">
                  <input
                    type="checkbox"
                    checked={f.branchIds.includes(b.id)}
                    onChange={(e) =>
                      setF({
                        ...f,
                        branchIds: e.target.checked
                          ? [...f.branchIds, b.id]
                          : f.branchIds.filter((x) => x !== b.id),
                      })
                    }
                  />
                  {b.name}
                </label>
              ))}
              <span className="small faint">
                ({t('c.allBranches')} = {t('c.optional')})
              </span>
            </div>
          </Field>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            {t('c.cancel')}
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? <span className="spin" /> : t('c.create')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CampaignDetail({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t, can, me } = useSession();
  const { data, reload } = useData<any>(`/campaigns/${id}`, [id]);
  const [busy, setBusy] = useState(false);
  const act = async (path: string, body: unknown) => {
    setBusy(true);
    try {
      await api(path, { body });
      toast(t('c.done'));
      reload();
      onChanged();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={data?.name ?? t('k.title')} onClose={onClose} wide>
      {!data ? (
        <Loading />
      ) : (
        <div className="stack">
          <div className="row">
            <StatusBadge value={data.status} />
            <span className="muted">
              {data.group_name} · {formatDateTime(data.starts_at)} – {formatDateTime(data.ends_at)}
            </span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('c.product')}</th>
                  <th>{t('c.branch')}</th>
                  <th>{t('c.lot')}</th>
                  <th>{t('c.expires')}</th>
                  <th className="right">{t('i.onHand')}</th>
                  <th>{t('a.discount')}</th>
                  <th className="right">{t('a.newPrice')}</th>
                  <th className="right">{t('a.gain')}</th>
                  <th className="right">{t('k.sold')}</th>
                  <th>{t('c.status')}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((i: any) => (
                  <tr key={i.id}>
                    <td>
                      {i.full_name}
                      <div className="small faint">{(i.reasons ?? [])[0]}</div>
                    </td>
                    <td className="muted">{i.branch_name}</td>
                    <td className="mono">{i.lot_number}</td>
                    <td>
                      {formatDate(i.expires_on)} <span className="faint">({i.days_left})</span>
                    </td>
                    <td className="right">{i.quantity_on_hand}</td>
                    <td>
                      <Badge kind="accent">−{i.discount_pct}%</Badge>
                    </td>
                    <td className="right">{azn(i.price)}</td>
                    <td className="right">
                      {azn(Number(i.expected_profit) - Number(i.baseline_profit))}
                    </td>
                    <td className="right">{i.sold_since_start}</td>
                    <td>
                      <StatusBadge value={i.status === 'pending' ? 'pending' : i.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.status === 'pending_approval' && can('campaign.approve') && (
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              {data.created_by === me.id && (
                <span className="small faint">{t('k.selfApprove')}</span>
              )}
              <button
                className="btn danger"
                disabled={busy || data.created_by === me.id}
                onClick={() => act(`/campaigns/${id}/decision`, { decision: 'rejected' })}
              >
                {t('c.reject')}
              </button>
              <button
                className="btn ok"
                disabled={busy || data.created_by === me.id}
                onClick={() => act(`/campaigns/${id}/decision`, { decision: 'approved' })}
              >
                {t('c.approve')}
              </button>
            </div>
          )}
          {data.status === 'active' && can('campaign.manage') && (
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                className="btn"
                disabled={busy}
                onClick={() => act(`/campaigns/${id}/end`, {})}
              >
                {t('k.end')}
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
