'use client';
import { useEffect, useState } from 'react';
import { api, errorText } from '@/lib/api';
import { azn, formatDate, type TKey } from '@/lib/i18n';
import { useSession } from './session';
import { Badge, Field, Modal, toast } from './ui';

export const REASONS = [
  'damaged',
  'expired',
  'quality',
  'recall',
  'theft',
  'count_correction',
  'customer_return',
  'other',
] as const;

/** Product picker that searches by name, SKU or barcode (a scanner types the barcode and Enter). */
export function ProductPicker({ value, onPick }: { value: any; onPick: (p: any) => void }) {
  const { t } = useSession();
  const [q, setQ] = useState('');
  const [list, setList] = useState<any[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) return setList([]);
    const id = setTimeout(
      () =>
        api<any[]>(`/catalog/variants?q=${encodeURIComponent(q.trim())}`)
          .then((r) => setList(r.slice(0, 8)))
          .catch(() => setList([])),
      250,
    );
    return () => clearTimeout(id);
  }, [q]);
  if (value)
    return (
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span>
          <b>{value.full_name}</b> <span className="mono faint">{value.sku}</span>
        </span>
        <button type="button" className="btn sm" onClick={() => onPick(null)}>
          {t('c.edit')}
        </button>
      </div>
    );
  return (
    <div style={{ position: 'relative' }}>
      <input
        autoFocus
        placeholder={t('i.findProduct')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && list[0] && (e.preventDefault(), onPick(list[0]))}
      />
      {list.length > 0 && (
        <div className="drop" style={{ left: 0, right: 0, width: 'auto', top: 42 }}>
          {list.map((p) => (
            <div
              key={p.id}
              className="item"
              style={{ cursor: 'pointer' }}
              onClick={() => onPick(p)}
            >
              <b>{p.full_name}</b>
              <div className="small faint mono">
                {p.sku} · {p.barcode ?? '—'}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ReceiveForm({
  branches,
  onClose,
  onDone,
}: {
  branches: any[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { t, me } = useSession();
  const [p, setP] = useState<any>(null);
  const [f, setF] = useState({
    branchId: me.branchId ?? '',
    lotNumber: '',
    serialNumber: '',
    manufacturedOn: '',
    expiresOn: '',
    quantity: '',
    purchasePrice: '',
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api('/inventory/receipts', {
        body: {
          ...f,
          variantId: p.id,
          quantity: Number(f.quantity),
          serialNumber: f.serialNumber || null,
          manufacturedOn: f.manufacturedOn || null,
          purchasePrice: f.purchasePrice || null,
        },
      });
      toast(t('c.saved'));
      onDone();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={t('i.receive')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), submit())}>
        {err && <div className="notice bad">{err}</div>}
        <Field label={t('c.product')}>
          <ProductPicker value={p} onPick={setP} />
        </Field>
        <div className="form-grid">
          {me.scope !== 'branch' && (
            <Field label={t('c.branch')} full>
              <select value={f.branchId} onChange={set('branchId')} required>
                <option value="" />
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label={t('c.lot')}>
            <input value={f.lotNumber} onChange={set('lotNumber')} required />
          </Field>
          <Field label={`${t('i.serial')} (${t('c.optional')})`}>
            <input value={f.serialNumber} onChange={set('serialNumber')} />
          </Field>
          <Field label={t('i.manufactured')}>
            <input type="date" value={f.manufacturedOn} onChange={set('manufacturedOn')} />
          </Field>
          <Field label={t('c.expires')}>
            <input type="date" value={f.expiresOn} onChange={set('expiresOn')} required />
          </Field>
          <Field label={t('c.quantity')}>
            <input type="number" min="1" value={f.quantity} onChange={set('quantity')} required />
          </Field>
          <Field
            label={`${t('p.purchase')} (AZN)`}
            hint={p ? `${t('p.purchase')}: ${azn(p.purchase_price)}` : undefined}
          >
            <input inputMode="decimal" value={f.purchasePrice} onChange={set('purchasePrice')} />
          </Field>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            {t('c.cancel')}
          </button>
          <button className="btn primary" disabled={busy || !p}>
            {t('i.receive')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Removal / write-off / adjustment. A suspicious request comes back as "held" with its risk factors. */
export function MoveForm({
  batch,
  onClose,
  onDone,
}: {
  batch: any;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t, can } = useSession();
  const types = (['removal', 'write_off', 'adjustment', 'return'] as const).filter((x) =>
    can(
      {
        removal: 'inventory.remove_request',
        write_off: 'inventory.write_off',
        adjustment: 'inventory.adjust',
        return: 'inventory.adjust',
      }[x],
    ),
  );
  const [type, setType] = useState<string>(
    batch.days_left <= 0 ? 'write_off' : (types[0] ?? 'removal'),
  );
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState(batch.days_left <= 0 ? 'expired' : 'damaged');
  const [note, setNote] = useState('');
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api('/inventory/movements', {
        body: {
          batchId: batch.id,
          type,
          quantity: Number(qty),
          reasonCode: type === 'adjustment' ? 'count_correction' : reason,
          note: note || null,
        },
      });
      setRes(r);
      if (r.status === 'applied') toast(t('i.applied'));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`${t('i.move')}: ${batch.full_name}`} onClose={res ? onDone : onClose}>
      <div className="stack">
        <div className="row small muted">
          <span>
            {t('c.lot')} <b className="mono">{batch.lot_number}</b>
          </span>
          <span>
            {t('c.expires')} <b>{formatDate(batch.expires_on)}</b>
          </span>
          <span>
            {t('i.onHand')} <b>{batch.quantity_on_hand}</b>
          </span>
          <span>{batch.branch_name}</span>
        </div>
        {err && <div className="notice bad">{err}</div>}
        {res ? (
          <div className="stack">
            <div className={`notice ${res.status === 'held' ? 'warn' : 'ok'}`}>
              {res.status === 'held'
                ? t('i.held')
                : `${t('i.applied')}: ${res.before} → ${res.after}`}
            </div>
            <div>
              {t('i.risk')}: <Badge kind={res.score >= 50 ? 'high' : 'low'}>{res.score}/100</Badge>{' '}
              {res.hardRule && <Badge kind="critical">{res.hardRule}</Badge>}
            </div>
            <table>
              <tbody>
                {res.factors?.map((f: any) => (
                  <tr key={f.key}>
                    <td className="small">{f.detail}</td>
                    <td className="right nowrap">
                      <b>{f.points}</b>
                      <span className="faint">/{f.max}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn primary" onClick={onDone}>
                {t('c.close')}
              </button>
            </div>
          </div>
        ) : (
          <form className="stack" onSubmit={(e) => (e.preventDefault(), submit())}>
            <div className="tabs">
              {types.map((x) => (
                <button
                  type="button"
                  key={x}
                  className={type === x ? 'on' : ''}
                  onClick={() => setType(x)}
                >
                  {t(`i.${x}` as TKey)}
                </button>
              ))}
            </div>
            <div className="form-grid">
              <Field label={type === 'adjustment' ? t('i.countedQty') : t('c.quantity')}>
                <input
                  type="number"
                  min="0"
                  max={
                    type === 'return' || type === 'adjustment' ? undefined : batch.quantity_on_hand
                  }
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  required
                  autoFocus
                />
              </Field>
              {type !== 'adjustment' && (
                <Field label={t('i.reasonCode')}>
                  <select value={reason} onChange={(e) => setReason(e.target.value)}>
                    {REASONS.map((r) => (
                      <option key={r} value={r}>
                        {t(`r.${r}` as TKey)}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label={t('c.note')} full>
                <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={onClose}>
                {t('c.cancel')}
              </button>
              <button className="btn primary" disabled={busy || qty === ''}>
                {t('c.confirm')}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
