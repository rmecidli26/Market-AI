'use client';
import { useState } from 'react';
import { Explain } from '@/components/explain';
import { Icon } from '@/components/icons';
import { OffersTable, profitIfSold } from '@/components/offers-table';
import { useData, useSession } from '@/components/session';
import {
  Badge,
  BranchSelect,
  Card,
  Empty,
  ErrorBox,
  Loading,
  Modal,
  PageHead,
  toast,
} from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { azn, type TKey } from '@/lib/i18n';

export default function Discounts() {
  const { t, can } = useSession();
  const [status, setStatus] = useState('proposed');
  const [branch, setBranch] = useState('');
  const [open, setOpen] = useState<any>(null);
  const [running, setRunning] = useState(false);
  const [cfg, setCfg] = useState(false);
  const branches = useData<any[]>('/branches');
  const { data, error, loading, reload } = useData<any[]>(
    `/ai/proposals?${new URLSearchParams({ ...(status && { status }), ...(branch && { branchId: branch }) })}`,
    [status, branch],
  );
  const run = async () => {
    setRunning(true);
    try {
      const r = await api('/ai/run', { body: branch ? { branchId: branch } : {} });
      toast(t('a.ran', { a: r.analysed, p: r.proposed, m: r.monitored }) + (r.failed ? ` · ${r.failed} ⚠ ${r.firstError ?? ''}` : ''), !!r.failed);
      reload();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setRunning(false);
    }
  };
  const quick = async (p: any, decision: 'approved' | 'rejected') => {
    try {
      await api(`/ai/proposals/${p.id}/decision`, { body: { decision } });
      reload();
    } catch (e) {
      toast(errorText(e), true);
    }
  };
  const gain = (data ?? []).reduce((a, p) => a + profitIfSold(p), 0);
  return (
    <>
      <PageHead title={t('a.title')} sub={t('a.engineNote')}>
        <button className="btn" onClick={() => setCfg(true)}>
          <Icon name="settings" size={16} /> {t('a.config')}
        </button>
        <button className="btn primary" onClick={run} disabled={running}>
          {running ? <span className="spin" /> : <Icon name="brain" size={16} />} {t('a.run')}
        </button>
      </PageHead>
      <Card>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div className="tabs">
            {['proposed', 'approved', 'rejected', 'expired', ''].map((s) => (
              <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>
                {s ? t(`s.${s}` as TKey) : t('c.all')}
              </button>
            ))}
          </div>
          <div className="row">
            {data && data.length > 0 && (
              <span className="muted small">
                {t('a2.profitIfSold')}: <b className={gain >= 0 ? 'up' : 'down'}>{azn(gain)}</b>
              </span>
            )}
            <BranchSelect value={branch} onChange={setBranch} branches={branches.data ?? []} />
          </div>
        </div>
        {error && <ErrorBox error={error} onRetry={reload} />}
        {loading && !data && <Loading />}
        {data && data.length === 0 && <Empty />}
        {data && data.length > 0 && <OffersTable rows={data} onOpen={setOpen} onQuick={quick} showStatus={!status} />}
      </Card>
      {open && <Explain p={open} onClose={() => setOpen(null)} onChanged={reload} />}
      {cfg && <ConfigModal onClose={() => setCfg(false)} />}
    </>
  );
}

function ConfigModal({ onClose }: { onClose: () => void }) {
  const { t, can } = useSession();
  const { data, reload } = useData<any>('/ai/config');
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try {
      setErr(null);
      const r = await api('/ai/config', {
        method: 'PUT',
        body: { config: JSON.parse(text ?? '') },
      });
      toast(`${t('c.saved')} · v${r.version}`);
      setText(null);
      reload();
    } catch (e) {
      setErr(errorText(e));
    }
  };
  return (
    <Modal title={t('a.config')} onClose={onClose} wide>
      {!data ? (
        <Loading />
      ) : (
        <div className="stack">
          <div className="row">
            <Badge kind="accent">
              {t('a.version')}: {data.version === 0 ? 'default' : `v${data.version}`}
            </Badge>
            <Badge>
              {t('a.range')}: {data.config.discountRange[0]}–{data.config.discountRange[1]}%
            </Badge>
          </div>
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>IF</th>
                <th>THEN</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.config.rules.map((r: any) => (
                <tr key={r.id}>
                  <td>
                    <Badge kind="accent">{r.id}</Badge>
                  </td>
                  <td className="small">
                    {Object.entries(r.if)
                      .map(([k, v]) => `${k} ∈ {${(v as string[]).join(', ')}}`)
                      .join(' AND ')}
                  </td>
                  <td>
                    <b>{r.then}</b>
                  </td>
                  <td className="small muted">{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {can('ai.configure') && (
            <details
              onToggle={(e) =>
                (e.currentTarget as HTMLDetailsElement).open &&
                text === null &&
                setText(JSON.stringify(data.config, null, 2))
              }
            >
              <summary>JSON ({t('c.edit')})</summary>
              {err && (
                <div className="notice bad" style={{ marginTop: 8 }}>
                  {err}
                </div>
              )}
              <textarea
                className="mono"
                rows={18}
                value={text ?? ''}
                onChange={(e) => setText(e.target.value)}
                style={{ marginTop: 8 }}
              />
              <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
                <button
                  className="btn"
                  onClick={() => setText(JSON.stringify(data.defaults, null, 2))}
                >
                  default
                </button>
                <button className="btn primary" onClick={save}>
                  {t('c.save')}
                </button>
              </div>
            </details>
          )}
          {data.history.length > 0 && (
            <div className="small faint">
              {data.history.map((h: any) => `v${h.version} · ${h.created_by ?? ''}`).join(' | ')}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
