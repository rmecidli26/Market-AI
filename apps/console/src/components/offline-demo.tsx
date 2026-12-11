'use client';
import { installOfflineDemo, OFFLINE_DEMO } from '@/lib/offline-demo';

// Patch fetch as soon as this module loads in the browser, before any page asks for data.
installOfflineDemo();

/** Small notice shown in offline demo mode. */
export function OfflineDemoBadge() {
  if (!OFFLINE_DEMO) return null;
  return (
    <div
      style={{
        position: 'fixed', left: '50%', bottom: 14, transform: 'translateX(-50%)', zIndex: 70, padding: '7px 16px', borderRadius: 99,
        background: 'var(--primary)', color: 'var(--on-primary)', fontSize: 12.5, fontWeight: 650, boxShadow: '0 8px 24px rgba(0,0,0,.25)',
      }}
    >
      Bazasız demo rejimi · nümunə məlumat · dəyişikliklər saxlanmır
    </div>
  );
}
