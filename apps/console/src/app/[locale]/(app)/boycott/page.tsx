'use client';
import { BoycottCard } from '@/components/boycott-card';
import { useSession } from '@/components/session';
import { NoAccess, PageHead } from '@/components/ui';

export default function Boycott() {
  const { t, can } = useSession();
  if (!can('company.manage')) return <NoAccess />;
  return (
    <>
      <PageHead title={t('bc.title')} />
      <BoycottCard />
    </>
  );
}
