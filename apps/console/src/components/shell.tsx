'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { api } from '@/lib/api';
import { formatDateTime, LOCALES, type TKey } from '@/lib/i18n';
import { Icon, Logo } from './icons';
import { useSession } from './session';
import { Toaster } from './ui';
import { ConfirmHost } from './confirm-host';
import { Motion } from './motion';

interface Leaf {
  path: string;
  label: TKey;
  perm?: string[];
  any?: string[];
  scope?: ('company' | 'branch' | 'platform')[];
  count?: number;
}
interface Group {
  key: string;
  label: TKey;
  icon: string;
  items: Leaf[];
}

/** Profile photo is kept in this browser only (no file storage on the server yet). */
export function useAvatar(userId: string): [string | null, (v: string | null) => void] {
  const key = `ma-avatar-${userId}`;
  const [v, setV] = useState<string | null>(null);
  useEffect(() => {
    try {
      setV(localStorage.getItem(key));
    } catch {
      /* ignore */
    }
  }, [key]);
  return [
    v,
    (nv) => {
      try {
        if (nv) localStorage.setItem(key, nv);
        else localStorage.removeItem(key);
      } catch {
        /* ignore */
      }
      setV(nv);
      window.dispatchEvent(new Event('ma-avatar'));
    },
  ];
}

export const initials = (name: string) =>
  name
    .replace(/^DEMO\s+/, '')
    .split(/\s+/)
    .map((s) => s[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

export function Avatar({ userId, name, sm }: { userId: string; name: string; sm?: boolean }) {
  const [src, setSrc] = useAvatar(userId);
  useEffect(() => {
    const f = () => {
      try {
        setSrc(localStorage.getItem(`ma-avatar-${userId}`));
      } catch {
        /* ignore */
      }
    };
    window.addEventListener('ma-avatar', f);
    return () => window.removeEventListener('ma-avatar', f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  return (
    <div className={`avatar ${sm ? 'sm' : ''}`}>
      {src ? <img src={src} alt="" /> : initials(name)}
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { me, t, can, href } = useSession();
  const path = usePathname();
  const [pending, setPending] = useState(0);
  const [accessPending, setAccessPending] = useState(0);
  useEffect(() => {
    if (!me.permissions.includes('user.manage')) return;
    api<any[]>('/access-requests?status=pending')
      .then((r) => setAccessPending(r.length))
      .catch(() => undefined);
  }, [me, path]);
  useEffect(() => {
    if (
      !me.permissions.some((p) =>
        ['inventory.approve_removal', 'transfer.approve', 'campaign.approve'].includes(p),
      )
    )
      return;
    api<any[]>('/approvals?status=pending')
      .then((r) => setPending(r.length))
      .catch(() => undefined);
  }, [me, path]);

  const groups: Group[] = [
    {
      key: 'dash',
      label: 'nav.dashboard',
      icon: 'home',
      items: [
        {
          path: '/dashboard',
          label: 'nav.dashboard',
          perm: ['inventory.view'],
          scope: ['company', 'platform'],
        },
        { path: '/dashboard', label: 'nav.dashboard', perm: ['report.view'], scope: ['branch'] },
      ],
    },
    {
      key: 'companies',
      label: 'nav.companies',
      icon: 'building',
      items: [{ path: '/companies', label: 'nav.companies', scope: ['company', 'platform'] }],
    },
    {
      key: 'branches',
      label: 'nav.branches',
      icon: 'bank',
      items: [{ path: '/branches', label: 'nav.branches', scope: ['company', 'platform'] }],
    },
    {
      key: 'products',
      label: 'nav.products',
      icon: 'cube',
      items: [
        { path: '/products', label: 'nav.catalog', perm: ['catalog.view'] },
        { path: '/sales', label: 'nav.sales', perm: ['integration.manage'] },
        { path: '/import', label: 'nav.import', any: ['catalog.edit', 'batch.edit'] },
        { path: '/deleted', label: 'nav.deleted', perm: ['catalog.delete'] },
      ],
    },
    {
      key: 'stock',
      label: 'nav.stock',
      icon: 'calendar',
      items: [
        { path: '/tasks', label: 'nav.tasks', scope: ['branch'] },
        { path: '/inventory', label: 'nav.inventory', perm: ['batch.view'] },
        { path: '/expiry', label: 'nav.expiry', perm: ['batch.view'] },
        { path: '/expired', label: 'nav.expired', perm: ['batch.view'] },
      ],
    },
    {
      key: 'discounts',
      label: 'nav.discountsGroup',
      icon: 'discount',
      items: [
        { path: '/discounts', label: 'nav.discounts', perm: ['discount.view'] },
        { path: '/simulator', label: 'nav.simulator', perm: ['discount.view'] },
        { path: '/campaigns', label: 'nav.campaigns', perm: ['campaign.view'] },
        { path: '/journal', label: 'nav.journal', perm: ['discount.view'] },
      ],
    },
    {
      key: 'limits',
      label: 'nav.limits',
      icon: 'percent',
      items: [{ path: '/discount-limits', label: 'nav.limits', perm: ['discount.view'] }],
    },
    {
      key: 'markup',
      label: 'nav.markup',
      icon: 'trend',
      items: [{ path: '/markup', label: 'nav.markup', perm: ['discount.view'] }],
    },
    {
      key: 'transfers',
      label: 'nav.transfersGroup',
      icon: 'swap',
      items: [
        { path: '/transfers', label: 'nav.transfers', any: ['transfer.view', 'transfer.receive'] },
        {
          path: '/approvals',
          label: 'nav.approvals',
          any: [
            'inventory.approve_removal',
            'transfer.approve',
            'campaign.approve',
            'inventory.remove_request',
          ],
          count: pending,
        },
      ],
    },
    {
      key: 'access',
      label: 'nav.access',
      icon: 'check',
      items: [{ path: '/access', label: 'nav.access', count: accessPending }],
    },
    {
      key: 'boycott',
      label: 'bc.title',
      icon: 'alert',
      items: [{ path: '/boycott', label: 'bc.title', perm: ['company.manage'] }],
    },
    {
      key: 'security',
      label: 'nav.security',
      icon: 'shield',
      items: [{ path: '/security', label: 'nav.security', perm: ['security.view'] }],
    },
    {
      key: 'reports',
      label: 'nav.reports',
      icon: 'chart',
      items: [{ path: '/analytics', label: 'nav.analytics', perm: ['report.view'] }],
    },
    {
      key: 'settings',
      label: 'nav.settings',
      icon: 'settings',
      items: [{ path: '/settings', label: 'nav.settings' }],
    },
  ];
  const visible = (i: Leaf) =>
    (!i.perm || can(...i.perm)) &&
    (!i.any || i.any.some((p) => can(p))) &&
    (!i.scope || i.scope.includes(me.scope));
  const isActive = (p: string) => path === href(p) || path.startsWith(href(p) + '/');

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href={href(me.home)}>
          <Logo size={84} />
          <span className="name">
            Market <b>AI</b>
          </span>
          <span className="tag">Smart Retail Intelligence</span>
        </a>
        <nav className="nav">
          {groups.map((g) => {
            const items = g.items
              .filter(visible)
              .filter((i, idx, all) => all.findIndex((x) => x.path === i.path) === idx);
            if (items.length === 0) return null;
            if (items.length === 1) {
              const i = items[0]!;
              return (
                <a key={g.key} href={href(i.path)} className={isActive(i.path) ? 'active' : ''}>
                  <Icon name={g.icon} size={19} />
                  {t(g.label)}
                  {i.count ? <span className="count">{i.count}</span> : null}
                </a>
              );
            }
            return <NavGroup key={g.key} group={g} items={items} isActive={isActive} />;
          })}
        </nav>
        <div className="nav-bottom">
          {can('user.view') && (
            <nav className="nav">
              <a href={href('/employees')} className={isActive('/employees') ? 'active' : ''}>
                <Icon name="users" size={19} />
                {t('nav.employees')}
              </a>
            </nav>
          )}
          <div className="promo">
            <Logo size={64} />
            <div className="big">
              {t('promo.title')}
              <span>{t('promo.sub')}</span>
            </div>
            <a className="btn sm" href={href(can('discount.view') ? '/discounts' : me.home)}>
              Market AI →
            </a>
          </div>
          <div className="sys">
            <span className="live" />
            <div>
              {t('sys.active')}
              <small>
                {t('sys.updated')}: {formatDateTime(new Date())}
              </small>
            </div>
          </div>
        </div>
      </aside>
      <main className="main">
        <Topbar />
        {children}
      </main>
      <Toaster />
      <Motion />
      <ConfirmHost />
    </div>
  );
}

function NavGroup({
  group,
  items,
  isActive,
}: {
  group: Group;
  items: Leaf[];
  isActive: (p: string) => boolean;
}) {
  const { t, href } = useSession();
  const anyActive = items.some((i) => isActive(i.path));
  const [open, setOpen] = useState(anyActive);
  const count = items.reduce((a, i) => a + (i.count ?? 0), 0);
  return (
    <>
      <button
        className={`navbtn ${anyActive ? 'active' : ''}`}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <Icon name={group.icon} size={19} />
        {t(group.label)}
        {count > 0 && !open ? <span className="count">{count}</span> : null}
        <Icon
          name="chevron"
          size={15}
          className={`chev ${open ? 'open' : ''}`}
          style={count > 0 && !open ? { marginLeft: 6 } : undefined}
        />
      </button>
      {open && (
        <div className="sub">
          {items.map((i) => (
            <a key={i.path} href={href(i.path)} className={isActive(i.path) ? 'active' : ''}>
              {t(i.label)}
              {i.count ? <span className="count">{i.count}</span> : null}
            </a>
          ))}
        </div>
      )}
    </>
  );
}

function Topbar() {
  const { me, t, href, locale, can } = useSession();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<'bell' | 'me' | null>(null);
  const [items, setItems] = useState<any[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const load = () =>
    api<{ items: any[] }>('/notifications')
      .then((r) => setItems(r.items))
      .catch(() => undefined);
  useEffect(() => {
    void load();
    const id = setInterval(load, 60_000);
    const close = (e: MouseEvent) =>
      ref.current && !ref.current.contains(e.target as Node) && setOpen(null);
    document.addEventListener('mousedown', close);
    return () => (clearInterval(id), document.removeEventListener('mousedown', close));
  }, []);
  const unread = items.filter((n) => !n.read_at).length;
  // Search: a page name opens that page; anything else searches products (name, SKU, barcode).
  const pages: [TKey, string][] = [
    ['nav.dashboard', '/dashboard'],
    ['nav.companies', '/companies'],
    ['nav.branches', '/branches'],
    ['nav.products', '/products'],
    ['nav.inventory', '/inventory'],
    ['nav.expiry', '/expiry'],
    ['nav.expired', '/expired'],
    ['nav.deleted', '/deleted'],
    ['nav.discounts', '/discounts'],
    ['nav.simulator', '/simulator'],
    ['nav.campaigns', '/campaigns'],
    ['nav.journal', '/journal'],
    ['nav.transfers', '/transfers'],
    ['nav.approvals', '/approvals'],
    ['nav.access', '/access'],
    ['bc.title', '/boycott'],
    ['nav.security', '/security'],
    ['nav.analytics', '/analytics'],
    ['nav.reports', '/analytics'],
    ['nav.settings', '/settings'],
    ['nav.employees', '/employees'],
    ['nav.import', '/import'],
    ['nav.sales', '/sales'],
  ];
  const submit = () => {
    const s = q.trim().toLowerCase();
    const page = s.length >= 3 ? pages.find(([k]) => t(k).toLowerCase().includes(s)) : undefined;
    window.location.href = href(page ? page[1] : `/products?q=${encodeURIComponent(q)}`);
  };
  const setLocale = async (l: string) => {
    await api('/me/preferences', { method: 'PATCH', body: { locale: l } }).catch(() => undefined);
    window.location.href =
      window.location.pathname.replace(/^\/(az|en|ru)/, `/${l}`) + window.location.search;
  };
  const name = me.fullName.replace(/^DEMO\s+/, '');
  return (
    <div className="topbar" ref={ref}>
      <form className="search" onSubmit={(e) => (e.preventDefault(), submit())}>
        <Icon name="search" size={19} />
        <input
          placeholder={t('top.search')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          disabled={!can('catalog.view')}
        />
      </form>
      <div className="spacer" />
      <div style={{ position: 'relative' }}>
        <button
          className="bellbtn"
          onClick={() => setOpen(open === 'bell' ? null : 'bell')}
          aria-label={t('nav.notifications')}
        >
          <Icon name="bell" size={24} />
          {unread > 0 && <span className="dot">{unread}</span>}
        </button>
        {open === 'bell' && (
          <div className="drop">
            <div
              className="row"
              style={{ justifyContent: 'space-between', padding: '4px 6px 8px' }}
            >
              <b>{t('nav.notifications')}</b>
              {unread > 0 && (
                <button
                  className="btn sm ghost"
                  onClick={async () => (await api('/notifications/read-all', { body: {} }), load())}
                >
                  {t('n.markAll')}
                </button>
              )}
            </div>
            {items.length === 0 && <div className="empty">{t('n.none')}</div>}
            {items.slice(0, 30).map((n) => (
              <div
                key={n.id}
                className={`item ${n.read_at ? '' : 'unread'}`}
                style={{ cursor: n.link ? 'pointer' : 'default' }}
                onClick={async () => {
                  if (!n.read_at)
                    await api(`/notifications/${n.id}/read`, { body: {} }).catch(() => undefined);
                  if (n.link) window.location.href = href(n.link);
                  else load();
                }}
              >
                <div>{n.title}</div>
                {n.body && <div className="small muted">{n.body}</div>}
                <div className="small faint">{formatDateTime(n.created_at)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
      <span className="vsep" />
      <div style={{ position: 'relative' }}>
        <button
          className="profile"
          onClick={() => setOpen(open === 'me' ? null : 'me')}
          aria-haspopup="menu"
        >
          <Avatar userId={me.id} name={me.fullName} />
          <span className="meta">
            <b>{name}</b>
            <span>
              {t(`role.${me.role}` as TKey)}
              {me.branchName ? ` · ${me.branchName}` : ''}
            </span>
          </span>
          <Icon name="chevdown" size={18} />
        </button>
        {open === 'me' && (
          <div className="menu" role="menu">
            <div className="head">
              <Avatar userId={me.id} name={me.fullName} sm />
              <div style={{ minWidth: 0 }}>
                <b>{name}</b>
                <div
                  className="small muted"
                  style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}
                >
                  {me.email}
                </div>
                {me.companyName && <div className="small faint">{me.companyName}</div>}
              </div>
            </div>
            <a href={href('/settings#profile')}>
              <Icon name="user" /> {t('st.profile')}
            </a>
            <a href={href('/settings#theme')}>
              <Icon name="image" /> {t('st.theme')}
            </a>
            <div className="langs">
              {LOCALES.map((l) => (
                <button key={l} className={l === locale ? 'on' : ''} onClick={() => setLocale(l)}>
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
            <button
              className="mi"
              onClick={async () => {
                await api('/auth/logout', { body: {} }).catch(() => undefined);
                window.location.href = href('/login');
              }}
            >
              <Icon name="logout" /> {t('c.logout')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
