'use client';
import { useState } from 'react';
import { Icon } from './icons';
import { useData, useSession } from './session';
import { Badge, Card, toast } from './ui';
import { api, errorText } from '@/lib/api';
import { confirmDialog } from '@/lib/confirm';

interface State {
  enabled: boolean;
  hidden: number;
}

/**
 * Settings button: one press adds the ready-made boycott lists (Coca-Cola and the others) and turns the filter on, so
 * those products are set aside everywhere. Pressing again brings them back. Nothing is deleted from the database.
 * The full list (add, switch off or remove single brands) stays on the Boycott page.
 */
export function BoycottQuick() {
  const { t, href } = useSession();
  const { data, reload } = useData<State>('/boycott');
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const toggle = async () => {
    const next = !data.enabled;
    if (!(await confirmDialog({ title: next ? t('bq.confirmOn') : t('bq.confirmOff'), lines: [t('bc.keepNote')] }))) return;
    setBusy(true);
    try {
      const r = await api<{ hidden: number }>('/boycott/quick', { body: { on: next } });
      toast(next ? t('bq.doneOn', { n: r.hidden }) : t('bq.doneOff'));
      await reload();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t('bq.title')} sub={t('bq.sub')}>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className={`btn ${data.enabled ? '' : 'primary'}`} disabled={busy} onClick={toggle}>
          {busy ? <span className="spin" /> : <Icon name="shield" size={16} />} {data.enabled ? t('bq.off') : t('bq.on')}
        </button>
        <Badge kind={data.enabled ? 'ok' : undefined}>
          {data.enabled ? t('bq.active', { n: data.hidden }) : t('bq.inactive')}
        </Badge>
        <a className="btn sm" href={href('/boycott')}>
          {t('bq.details')}
        </a>
      </div>
    </Card>
  );
}
