'use client';
import { useEffect, useState } from 'react';
import { CONFIRM_EVENT, type ConfirmRequest } from '@/lib/confirm';
import { useSession } from './session';
import { Modal } from './ui';

/** Draws the Yes/No dialog requested through confirmDialog(). */
export function ConfirmHost() {
  const { t } = useSession();
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  useEffect(() => {
    const on = (e: Event) => setReq((e as CustomEvent<ConfirmRequest>).detail);
    window.addEventListener(CONFIRM_EVENT, on);
    return () => window.removeEventListener(CONFIRM_EVENT, on);
  }, []);
  if (!req) return null;
  const done = (ok: boolean) => {
    req.resolve(ok);
    setReq(null);
  };
  return (
    <Modal title={req.title} onClose={() => done(false)}>
      <div className="stack">
        {req.lines && req.lines.length > 0 && (
          <ul className="confirm-lines">
            {req.lines.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        )}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => done(false)} autoFocus>
            {req.no ?? t('c.no')}
          </button>
          <button className={`btn ${req.danger ? 'danger' : 'primary'}`} onClick={() => done(true)}>
            {req.yes ?? t('c.yes')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
