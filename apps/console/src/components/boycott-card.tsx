'use client';
import { useState } from 'react';
import { Icon } from './icons';
import { useData, useSession } from './session';
import { Badge, Card, toast } from './ui';
import { api, ApiError, errorText } from '@/lib/api';
import { confirmDialog } from '@/lib/confirm';

interface State {
  enabled: boolean;
  hidden: number;
  matches: { full_name: string; sku: string }[];
  brands: { id: string; pattern: string; label: string | null; source: string | null; active: boolean }[];
  packs: { id: string; label: string; source: string; items: { pattern: string; label: string }[]; missing: number }[];
}

/** Settings card: the boycott filter. Hidden products stay in the database; only the screens and the journal skip them. */
export function BoycottCard() {
  const { t } = useSession();
  const { data, reload } = useData<State>('/boycott');
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      if (done) toast(done);
      await reload();
    } catch (e) {
      toast(e instanceof ApiError && e.status === 409 ? t('bc.dup') : errorText(e), true);
    } finally {
      setBusy(false);
    }
  };
  const toggleFilter = async () => {
    const next = !data.enabled;
    if (!(await confirmDialog({ title: next ? t('bc.confirmOn') : t('bc.confirmOff'), lines: [t('bc.keepNote')] }))) return;
    await run(() => api('/boycott/filter', { method: 'PUT', body: { enabled: next } }), t('c.done'));
  };
  const addWord = async () => {
    if (word.trim().length < 2) return;
    await run(async () => {
      await api('/boycott/brands', { body: { pattern: word.trim() } });
      setWord('');
    });
  };
  const addPack = async (p: State['packs'][number]) => {
    if (!(await confirmDialog({ title: t('bc.confirmPack', { name: p.label }), lines: p.items.map((i) => i.label) }))) return;
    await run(() => api(`/boycott/packs/${p.id}`, { body: {} }), t('c.done'));
  };
  const remove = async (b: State['brands'][number]) => {
    if (!(await confirmDialog({ title: t('bc.confirmDel', { name: b.pattern }), danger: true }))) return;
    await run(() => api(`/boycott/brands/${b.id}`, { method: 'DELETE' }));
  };
  return (
    <Card
      title={t('bc.title')}
      sub={t('bc.sub')}
      actions={
        <button className={`btn ${data.enabled ? '' : 'primary'}`} disabled={busy} onClick={toggleFilter}>
          <Icon name="shield" size={16} /> {data.enabled ? t('bc.turnOff') : t('bc.turnOn')}
        </button>
      }
    >
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <Badge kind={data.enabled ? 'ok' : undefined}>{data.enabled ? t('bc.on') : t('bc.off')}</Badge>
        {data.enabled && <span className="small">{t('bc.hidden', { n: data.hidden })}</span>}
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>{t('bc.how')}</p>

      <h4 style={{ margin: '14px 0 6px' }}>{t('bc.packs')}</h4>
      <div className="stack" style={{ gap: 8 }}>
        {data.packs.map((p) => (
          <div key={p.id} className="row" style={{ gap: 10, justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <b>{p.label}</b>
              <div className="small muted">{p.items.map((i) => i.label).join(', ')}</div>
              <div className="small faint">{t('bc.source')}: {p.source}</div>
            </div>
            <button className="btn sm" disabled={busy || p.missing === 0} onClick={() => addPack(p)}>
              {p.missing === 0 ? t('bc.added') : t('bc.addPack')}
            </button>
          </div>
        ))}
      </div>
      <p className="faint small">{t('bc.neutral')}</p>

      <h4 style={{ margin: '14px 0 6px' }}>{t('bc.list')} ({data.brands.length})</h4>
      <form
        className="row"
        style={{ gap: 8, marginBottom: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          addWord();
        }}
      >
        <input placeholder={t('bc.word')} value={word} maxLength={60} onChange={(e) => setWord(e.target.value)} style={{ flex: 1 }} />
        <button className="btn primary" disabled={busy || word.trim().length < 2}>
          <Icon name="plus" size={16} /> {t('bc.add')}
        </button>
      </form>
      {data.brands.length === 0 && <div className="muted small">{t('bc.empty')}</div>}
      <div className="stack" style={{ gap: 4 }}>
        {data.brands.map((b) => (
          <div key={b.id} className="row" style={{ gap: 10, justifyContent: 'space-between' }}>
            <label className="row" style={{ gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                checked={b.active}
                disabled={busy}
                onChange={() => run(() => api(`/boycott/brands/${b.id}`, { method: 'PUT', body: { active: !b.active } }))}
              />
              <span style={{ opacity: b.active ? 1 : 0.5 }}>
                <b>{b.pattern}</b> {b.label && b.label !== b.pattern ? <span className="muted small">· {b.label}</span> : null}
              </span>
            </label>
            <button className="btn sm" disabled={busy} onClick={() => remove(b)} aria-label={t('j.cal.remove')}>
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
      </div>

      {data.enabled && data.matches.length > 0 && (
        <>
          <h4 style={{ margin: '14px 0 6px' }}>{t('bc.matches')}</h4>
          <div className="small muted">
            {data.matches.map((m) => m.full_name).join(' · ')}
            {data.hidden > data.matches.length ? ` … +${data.hidden - data.matches.length}` : ''}
          </div>
        </>
      )}
    </Card>
  );
}
