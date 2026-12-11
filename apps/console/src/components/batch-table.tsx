'use client';
import { useState } from 'react';
import { api, errorText } from '@/lib/api';
import { azn, formatDate } from '@/lib/i18n';
import { useSession } from './session';
import { MoveForm } from './stock-forms';
import { Badge, Empty, StatusBadge, toast, Urgency } from './ui';

export function BatchTable({
  rows,
  onChanged,
  compact,
}: {
  rows: any[];
  onChanged: () => void;
  compact?: boolean;
}) {
  const { t, can, href, me } = useSession();
  const [move, setMove] = useState<any>(null);
  if (rows.length === 0) return <Empty />;
  const block = async (b: any) => {
    try {
      await api(`/inventory/batches/${b.id}/block`, {
        body: { blocked: b.status !== 'blocked', reason: b.status !== 'blocked' ? 'manual' : null },
      });
      onChanged();
    } catch (e) {
      toast(errorText(e), true);
    }
  };
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('c.product')}</th>
              {me.scope !== 'branch' && <th>{t('c.branch')}</th>}
              <th>{t('c.lot')}</th>
              <th>{t('c.expires')}</th>
              <th>{t('c.daysLeft')}</th>
              <th className="right">{t('i.onHand')}</th>
              {!compact && <th className="right">{t('c.price')}</th>}
              <th>{t('a.discount')}</th>
              <th>{t('c.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id}>
                <td>
                  <a href={href(`/products/${b.variant_id}`)}>{b.full_name}</a>
                  <div className="small faint mono">{b.barcode ?? b.sku}</div>
                </td>
                {me.scope !== 'branch' && <td className="muted">{b.branch_name}</td>}
                <td className="mono">{b.lot_number}</td>
                <td className="nowrap">{formatDate(b.expires_on)}</td>
                <td className="nowrap">
                  <Urgency value={b.urgency} /> {b.days_left}
                </td>
                <td className="right">{b.quantity_on_hand}</td>
                {!compact && <td className="right nowrap">{azn(b.selling_price)}</td>}
                <td>
                  {b.discount_pct ? (
                    <Badge kind={b.proposal_status === 'approved' ? 'accent' : 'info'}>
                      −{b.discount_pct}% {b.proposal_status === 'proposed' ? '?' : ''}
                    </Badge>
                  ) : (
                    <span className="faint">—</span>
                  )}
                </td>
                <td>
                  <StatusBadge value={b.status} />
                </td>
                <td className="right nowrap">
                  {(can('inventory.remove_request') ||
                    can('inventory.adjust') ||
                    can('inventory.write_off')) &&
                    b.quantity_on_hand > 0 && (
                      <button className="btn sm" onClick={() => setMove(b)}>
                        {t('i.move')}
                      </button>
                    )}{' '}
                  {can('batch.edit') && b.status !== 'expired' && b.quantity_on_hand > 0 && (
                    <button className="btn sm ghost" onClick={() => block(b)}>
                      {b.status === 'blocked' ? t('i.unblock') : t('i.block')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {move && (
        <MoveForm
          batch={move}
          onClose={() => setMove(null)}
          onDone={() => (setMove(null), onChanged())}
        />
      )}
    </>
  );
}
