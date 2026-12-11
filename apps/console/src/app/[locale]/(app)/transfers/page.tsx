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
import { azn, formatDate, formatDateTime, type TKey } from '@/lib/i18n';

export default function Transfers() {
  const { t, can, me } = useSession();
  const [status, setStatus] = useState('');
  const { data, error, loading, reload } = useData<any[]>(
    `/transfers${status ? `?status=${status}` : ''}`,
    [status],
  );
  const [create, setCreate] = useState(false);
  const [receive, setReceive] = useState<any>(null);
  const act = async (path: string, body: unknown = {}) => {
    try {
      await api(path, { body });
      toast(t('c.done'));
      reload();
    } catch (e) {
      toast(errorText(e), true);
    }
  };
  const mine = (branchId: string) => me.scope !== 'branch' || me.branchId === branchId;
  return (
    <>
      <PageHead title={t('t.title')} sub={t('t.flow')}>
        <Can perm="transfer.request">
          <button className="btn primary" onClick={() => setCreate(true)}>
            <Icon name="plus" size={16} /> {t('t.new')}
          </button>
        </Can>
      </PageHead>
      <Card>
        <div className="tabs" style={{ marginBottom: 12 }}>
          {['', 'proposed', 'approved', 'in_transit', 'received', 'rejected', 'cancelled'].map(
            (s) => (
              <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>
                {s ? t(`s.${s}` as TKey) : t('c.all')}
              </button>
            ),
          )}
        </div>
        {error && <ErrorBox error={error} onRetry={reload} />}
        {loading && !data && <Loading />}
        {data && data.length === 0 && <Empty />}
        {data && data.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('c.date')}</th>
                  <th>{t('c.product')}</th>
                  <th>
                    {t('c.from')} → {t('c.to')}
                  </th>
                  <th className="right">{t('c.quantity')}</th>
                  <th>{t('c.expires')}</th>
                  <th>{t('t.source')}</th>
                  <th>{t('c.status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.map((x) => (
                  <tr key={x.id}>
                    <td className="small nowrap">{formatDateTime(x.created_at)}</td>
                    <td>
                      {x.full_name}
                      <div className="small faint mono">{x.lot_number}</div>
                    </td>
                    <td>
                      {x.from_name} → <b>{x.to_name}</b>
                      {x.reason && <div className="small faint">{x.reason}</div>}
                    </td>
                    <td className="right">
                      {x.quantity}
                      {x.received_qty !== null && x.received_qty !== x.quantity && (
                        <div className="small down">{x.received_qty}</div>
                      )}
                    </td>
                    <td>
                      {formatDate(x.expires_on)} <span className="faint">({x.days_left})</span>
                    </td>
                    <td>
                      <Badge kind={x.source === 'ai' ? 'accent' : ''}>
                        {x.source === 'ai' ? 'AI' : 'manual'}
                      </Badge>
                      {x.expected_gain ? (
                        <div className="small faint">{azn(x.expected_gain)}</div>
                      ) : null}
                    </td>
                    <td>
                      <StatusBadge value={x.status} />
                    </td>
                    <td className="right nowrap">
                      {x.status === 'proposed' &&
                        can('transfer.approve') &&
                        x.requested_by !== me.id && (
                          <>
                            <button
                              className="btn sm ok"
                              onClick={() =>
                                act(`/transfers/${x.id}/decision`, { decision: 'approved' })
                              }
                            >
                              {t('c.approve')}
                            </button>{' '}
                            <button
                              className="btn sm ghost"
                              onClick={() =>
                                act(`/transfers/${x.id}/decision`, { decision: 'rejected' })
                              }
                            >
                              {t('c.reject')}
                            </button>
                          </>
                        )}
                      {x.status === 'approved' &&
                        can('transfer.receive') &&
                        mine(x.from_branch_id) && (
                          <button
                            className="btn sm"
                            onClick={() => act(`/transfers/${x.id}/dispatch`)}
                          >
                            {t('t.dispatch')}
                          </button>
                        )}
                      {x.status === 'in_transit' &&
                        can('transfer.receive') &&
                        mine(x.to_branch_id) && (
                          <button className="btn sm primary" onClick={() => setReceive(x)}>
                            {t('t.receive')}
                          </button>
                        )}{' '}
                      {['proposed', 'approved'].includes(x.status) &&
                        (x.requested_by === me.id || can('transfer.approve')) && (
                          <button
                            className="btn sm ghost"
                            onClick={() => act(`/transfers/${x.id}/cancel`)}
                          >
                            {t('t.cancel')}
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {create && (
        <CreateTransfer
          onClose={() => setCreate(false)}
          onDone={() => (setCreate(false), reload())}
        />
      )}
      {receive && (
        <ReceiveTransfer
          x={receive}
          onClose={() => setReceive(null)}
          onDone={() => (setReceive(null), reload())}
        />
      )}
    </>
  );
}

function CreateTransfer({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t, me } = useSession();
  const branches = useData<any[]>('/branches');
  const batches = useData<any[]>('/inventory/batches');
  const [f, setF] = useState({ batchId: '', toBranchId: '', quantity: '', reason: '' });
  const [err, setErr] = useState<string | null>(null);
  const batch = batches.data?.find((b) => b.id === f.batchId);
  const submit = async () => {
    try {
      await api('/transfers', {
        body: { ...f, quantity: Number(f.quantity), reason: f.reason || null },
      });
      toast(t('c.done'));
      onDone();
    } catch (e) {
      setErr(errorText(e));
    }
  };
  return (
    <Modal title={t('t.new')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), submit())}>
        {err && <div className="notice bad">{err}</div>}
        <Field label={`${t('c.product')} / ${t('c.lot')}`}>
          <select
            value={f.batchId}
            onChange={(e) => setF({ ...f, batchId: e.target.value })}
            required
          >
            <option value="" />
            {batches.data
              ?.filter(
                (b) =>
                  ['active', 'discounted'].includes(b.status) &&
                  b.days_left >= 2 &&
                  b.quantity_on_hand > 0,
              )
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.full_name} · {b.lot_number} · {b.branch_code} · {b.quantity_on_hand} ·{' '}
                  {formatDate(b.expires_on)}
                </option>
              ))}
          </select>
        </Field>
        <div className="form-grid">
          <Field label={t('c.to')}>
            <select
              value={f.toBranchId}
              onChange={(e) => setF({ ...f, toBranchId: e.target.value })}
              required
            >
              <option value="" />
              {branches.data
                ?.filter((b) => b.id !== (batch?.branch_id ?? me.branchId))
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field
            label={t('c.quantity')}
            hint={batch ? `${t('i.onHand')}: ${batch.quantity_on_hand}` : undefined}
          >
            <input
              type="number"
              min="1"
              max={batch?.quantity_on_hand}
              value={f.quantity}
              onChange={(e) => setF({ ...f, quantity: e.target.value })}
              required
            />
          </Field>
          <Field label={t('c.reason')} full>
            <input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          </Field>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            {t('c.cancel')}
          </button>
          <button className="btn primary">{t('c.create')}</button>
        </div>
      </form>
    </Modal>
  );
}

function ReceiveTransfer({
  x,
  onClose,
  onDone,
}: {
  x: any;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useSession();
  const [qty, setQty] = useState(String(x.quantity));
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title={`${t('t.receive')}: ${x.full_name}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api(`/transfers/${x.id}/receive`, { body: { receivedQty: Number(qty) } });
            toast(t('c.done'));
            onDone();
          } catch (er) {
            setErr(errorText(er));
          }
        }}
      >
        {err && <div className="notice bad">{err}</div>}
        <div className="muted">
          {x.from_name} → {x.to_name} · {t('c.lot')} {x.lot_number} · {formatDate(x.expires_on)}
        </div>
        <Field label={t('t.receivedQty')} hint={`${t('c.quantity')}: ${x.quantity}`}>
          <input
            type="number"
            min="0"
            max={x.quantity}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            required
            autoFocus
          />
        </Field>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            {t('c.cancel')}
          </button>
          <button className="btn primary">{t('t.receive')}</button>
        </div>
      </form>
    </Modal>
  );
}
