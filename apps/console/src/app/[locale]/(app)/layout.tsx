'use client';
import { use, type ReactNode } from 'react';
import { Shell } from '@/components/shell';
import { SessionProvider } from '@/components/session';
import { isLocale } from '@/lib/i18n';

export default function AppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = use(params);
  return (
    <SessionProvider locale={isLocale(locale) ? locale : 'az'}>
      {(me) => {
        if (me.mustChangePassword && typeof window !== 'undefined') {
          window.location.href = `/${locale}/login`;
          return null;
        }
        return <Shell>{children}</Shell>;
      }}
    </SessionProvider>
  );
}
