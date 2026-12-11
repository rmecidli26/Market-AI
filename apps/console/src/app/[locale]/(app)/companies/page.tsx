'use client';
import { Icon } from '@/components/icons';
import { useData, useSession } from '@/components/session';
import { Badge, Card, Empty, ErrorBox, Loading, PageHead } from '@/components/ui';
import { azn, formatDate } from '@/lib/i18n';

export default function Companies() {
  const { t, href } = useSession();
  const { data, error, loading, reload } = useData<any[]>('/companies');
  return (
    <>
      <PageHead title={t('co.title')} sub={t('co.sub')} />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && data.length === 0 && <Empty />}
      <div className="grid g2">
        {data?.map((c) => (
          <Card key={c.id}>
            <div className="row" style={{ flexWrap: 'nowrap', gap: 16, marginBottom: 14 }}>
              <div
                className="kico"
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: '50%',
                  display: 'grid',
                  placeItems: 'center',
                  background: 'var(--kpi-dark)',
                  color: 'var(--gold)',
                  flex: 'none',
                }}
              >
                <Icon name="building" size={28} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <h2 style={{ fontSize: 19 }}>{c.name}</h2>
                <div className="row small muted" style={{ gap: 8 }}>
                  <span className="mono">{c.code}</span>
                  <Badge kind={c.status === 'active' ? 'ok' : 'bad'}>{c.status}</Badge>
                  {c.is_demo && <Badge kind="demo">{t('c.demo')}</Badge>}
                </div>
              </div>
            </div>
            <div className="grid g4" style={{ gap: 10, marginBottom: 14 }}>
              {[
                ['bank', t('co.branches'), c.branches, '/branches'],
                ['users', t('co.users'), c.users, '/employees'],
                ['cube', t('co.products'), c.products, '/products'],
                ['cart', t('co.revenue'), azn(c.revenue_30d, { compact: true }), '/analytics'],
              ].map(([icon, label, value, path]) => (
                <a
                  key={label as string}
                  href={href(path as string)}
                  className="card"
                  style={{
                    padding: 12,
                    boxShadow: 'none',
                    color: 'inherit',
                    textDecoration: 'none',
                  }}
                >
                  <Icon name={icon as string} size={18} />
                  <div style={{ fontSize: 20, fontWeight: 750 }}>{value as any}</div>
                  <div className="small muted">{label as string}</div>
                </a>
              ))}
            </div>
            <dl className="kv">
              <dt>{t('co.currency')}</dt>
              <dd>{c.default_currency}</dd>
              <dt>{t('co.locale')}</dt>
              <dd>{String(c.default_locale).toUpperCase()}</dd>
              <dt>{t('co.tz')}</dt>
              <dd>{c.timezone}</dd>
              <dt>{t('co.created')}</dt>
              <dd>{formatDate(c.created_at)}</dd>
            </dl>
          </Card>
        ))}
      </div>
    </>
  );
}
