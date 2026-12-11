'use client';
import { Icon } from '@/components/icons';
import { ProductImage } from '@/components/product-image';
import { useSession } from '@/components/session';
import { Badge, StatusBadge, Urgency } from '@/components/ui';
import { azn } from '@/lib/i18n';

/** (offered price − cost) × quantity on hand: what selling the whole batch at the offer would earn. */
export const profitIfSold = (p: any) =>
  (Number(p.proposed_price) - Number(p.cost_price ?? 0)) * Number(p.quantity_on_hand ?? p.qty ?? 0);
export const urg = (d: number) => (d <= 2 ? 'critical' : d <= 5 ? 'high' : d <= 10 ? 'medium' : 'low');


/** The offers table, shared by the discounts page and the analysis page. */
export function OffersTable({
  rows: list,
  onOpen,
  onQuick,
  showStatus = false,
}: {
  rows: any[];
  onOpen?: (p: any) => void;
  onQuick?: (p: any, d: 'approved' | 'rejected') => void;
  showStatus?: boolean;
}) {
  const { t, can } = useSession();
  const qty = (p: any) => Number(p.quantity_on_hand ?? p.qty ?? 0);
  const totQty = list.reduce((a, p) => a + qty(p), 0);
  const totRevenue = list.reduce((a, p) => a + Number(p.proposed_price) * qty(p), 0);
  const totProfit = list.reduce((a, p) => a + profitIfSold(p), 0);
  return (
    <>
      <div className="table-wrap">
        <table className="offers">
          <thead>
            <tr>
              <th>{t('c.product')}</th>
              <th>{t('a2.expiry')}</th>
              <th className="right">{t('a2.qty')}</th>
              <th className="right">{t('a2.cost')}</th>
              <th className="right">{t('a2.current')}</th>
              <th className="right">{t('a.discount')}</th>
              <th className="right">{t('a2.offer')}</th>
              <th className="right">{t('a2.profitIfSold')}</th>
              {showStatus && <th>{t('c.status')}</th>}
              {onQuick && <th />}
            </tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const pr = profitIfSold(p);
              return (
                <tr key={p.id} className={onOpen ? 'click' : ''} onClick={() => onOpen?.(p)}>
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap', gap: 10 }}>
                      {p.image_url !== undefined && <ProductImage name={p.full_name} url={p.image_url} />}
                      <div>
                        <b>{String(p.full_name).replace(/^DEMO\s+/, '')}</b>
                        <div className="small faint">{String(p.branch_name ?? '').replace(/^DEMO\s+/, '')}</div>
                      </div>
                    </div>
                  </td>
                  <td className="nowrap">
                    <Urgency value={urg(p.days_left)} /> <span className="small muted">{t('a2.daysShort', { n: p.days_left })}</span>
                  </td>
                  <td className="right">{qty(p)}</td>
                  <td className="right muted">{azn(p.cost_price)}</td>
                  <td className="right">{azn(p.current_price)}</td>
                  <td className="right">
                    <Badge kind="accent">−{Math.round(p.discount_pct)}%</Badge>
                  </td>
                  <td className="right">
                    <b>{azn(p.proposed_price)}</b>
                  </td>
                  <td className={`right ${pr >= 0 ? 'up' : 'down'}`}>
                    <b>{azn(pr)}</b>
                    {pr < 0 && <div className="small">{t('a2.loss')}</div>}
                  </td>
                  {showStatus && (
                    <td>
                      <StatusBadge value={p.status} />
                    </td>
                  )}
                  {onQuick && (
                    <td className="right nowrap" onClick={(e) => e.stopPropagation()}>
                      {p.status === 'proposed' && can('discount.approve') && (
                        <>
                          <button className="btn sm ok" title={t('c.approve')} onClick={() => onQuick(p, 'approved')}>
                            <Icon name="ok" size={15} />
                          </button>{' '}
                          <button className="btn sm ghost" title={t('c.reject')} onClick={() => onQuick(p, 'rejected')}>
                            <Icon name="x" size={15} />
                          </button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td>
                <b>{t('a2.total')}</b>
              </td>
              <td />
              <td className="right">
                <b>{totQty}</b>
              </td>
              <td colSpan={3} />
              <td className="right small muted">{azn(totRevenue)}</td>
              <td className={`right ${totProfit >= 0 ? 'up' : 'down'}`}>
                <b>{azn(totProfit)}</b>
              </td>
              {showStatus && <td />}
              {onQuick && <td />}
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="small faint" style={{ marginTop: 10 }}>
        {t('a2.formula')}
      </div>
    </>
  );
}
