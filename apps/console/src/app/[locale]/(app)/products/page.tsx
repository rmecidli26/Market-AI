'use client';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/icons';
import { ProductForm } from '@/components/product-form';
import { ProductImage } from '@/components/product-image';
import { useData, useSession } from '@/components/session';
import {
  Badge,
  BranchSelect,
  Can,
  Card,
  Empty,
  ErrorBox,
  Loading,
  PageHead,
} from '@/components/ui';
import { azn, formatDate } from '@/lib/i18n';

export default function Products() {
  const { t, href } = useSession();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [branch, setBranch] = useState('');
  const [form, setForm] = useState(false);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get('q') ?? '';
    setQ(p);
    setQuery(p);
  }, []);
  const meta = useData<any>('/catalog/meta');
  const params = new URLSearchParams({
    ...(query && { q: query }),
    ...(group && { groupId: group }),
    ...(branch && { branchId: branch }),
  });
  const { data, error, loading, reload } = useData<any[]>(`/catalog/variants?${params}`, [
    query,
    group,
    branch,
  ]);
  return (
    <>
      <PageHead title={t('p.title')} sub={data ? `${data.length} SKU` : undefined}>
        <Can perm="catalog.edit">
          <button className="btn primary" onClick={() => setForm(true)}>
            <Icon name="plus" size={16} /> {t('p.new')}
          </button>
        </Can>
      </PageHead>
      <Card>
        <form
          className="row"
          style={{ marginBottom: 12 }}
          onSubmit={(e) => (e.preventDefault(), setQuery(q))}
        >
          <input
            style={{ flex: 1, minWidth: 220 }}
            placeholder={t('p.searchHint')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <select
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            style={{ width: 'auto' }}
          >
            <option value="">
              {t('p.group')}: {t('c.all')}
            </option>
            {meta.data?.groups.map((g: any) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.variants})
              </option>
            ))}
          </select>
          <BranchSelect value={branch} onChange={setBranch} branches={meta.data?.branches ?? []} />
          <button className="btn">
            <Icon name="search" size={16} />
          </button>
        </form>
        {error && <ErrorBox error={error} onRetry={reload} />}
        {loading && !data && <Loading />}
        {data && data.length === 0 && <Empty />}
        {data && data.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('c.product')}</th>
                  <th>{t('p.sku')}</th>
                  <th>{t('p.barcode')}</th>
                  <th>{t('p.group')}</th>
                  <th className="right">{t('p.cost')}</th>
                  <th className="right">{t('p.selling')}</th>
                  <th className="right">{t('p.margin')}</th>
                  <th className="right">{t('p.stock')}</th>
                  <th>{t('p.nearest')}</th>
                </tr>
              </thead>
              <tbody>
                {data.map((p) => {
                  const margin =
                    Number(p.selling_price) > 0
                      ? ((Number(p.selling_price) - Number(p.cost_price)) /
                          Number(p.selling_price)) *
                        100
                      : 0;
                  return (
                    <tr
                      key={p.id}
                      className="click"
                      onClick={() => (window.location.href = href(`/products/${p.id}`))}
                    >
                      <td>
                        <div className="row" style={{ flexWrap: 'nowrap', gap: 12 }}>
                          <ProductImage name={p.full_name} url={p.image_url} />
                          <div>
                            <b>{p.full_name}</b>
                            <div className="small faint">
                              {p.brand ?? ''} {p.category ? `· ${p.parent_category ? `${p.parent_category} › ` : ''}${p.category}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="mono">{p.sku}</td>
                      <td className="mono">{p.barcode ?? '—'}</td>
                      <td>
                        <Badge>{p.group_name ?? p.group_code}</Badge>
                      </td>
                      <td className="right">{azn(p.cost_price)}</td>
                      <td className="right">
                        <b>{azn(p.selling_price)}</b>
                      </td>
                      <td className="right">{margin.toFixed(0)}%</td>
                      <td className="right">{p.stock}</td>
                      <td>{p.nearest_expiry ? formatDate(p.nearest_expiry) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {form && (
        <ProductForm
          meta={meta.data}
          onClose={() => setForm(false)}
          onSaved={(id) => (window.location.href = href(`/products/${id}`))}
        />
      )}
    </>
  );
}
