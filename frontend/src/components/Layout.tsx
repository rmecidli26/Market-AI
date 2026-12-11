import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlarmClock, BarChart3, Bell, Boxes, Brain, ChevronDown, ChevronLeft, ChevronRight, FileBarChart, FileSpreadsheet, FolderTree,
  LayoutDashboard, LogOut, Menu, Moon, Package, PackagePlus, PieChart, Scale, ScrollText, Search, Settings, ShieldBan,
  ShoppingCart, Sun, Tags, User as UserIcon, Users, Warehouse, X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { api, qs } from '../api/client';
import type { Page, Product } from '../api/types';
import { setCurrency, setLanguage } from '../i18n';
import { ProductThumb } from './produce';
import { dateTime } from './ui';

interface Item { to: string; key: string; icon: typeof Package; perm?: string }

/** The twelve Market AI modules, in the order of the specification. */
export const MAIN: Item[] = [
  { to: '/', key: 'dashboard', icon: LayoutDashboard },
  { to: '/products', key: 'products', icon: Package },
  { to: '/categories', key: 'categories', icon: FolderTree },
  { to: '/inventory', key: 'inventory', icon: Boxes },
  { to: '/discounts', key: 'discounts', icon: Tags },
  { to: '/expiration', key: 'expiration', icon: AlarmClock },
  { to: '/boycott', key: 'boycott', icon: ShieldBan },
  { to: '/import-export', key: 'importExport', icon: FileSpreadsheet },
  { to: '/powerbi', key: 'powerbi', icon: BarChart3, perm: 'reports.read' },
  { to: '/reports', key: 'reports', icon: FileBarChart, perm: 'reports.read' },
  { to: '/notifications', key: 'notifications', icon: Bell },
  { to: '/settings', key: 'settings', icon: Settings },
];

/** Earlier Market AI modules - still available, grouped under "More". */
export const MORE: Item[] = [
  { to: '/warehouse/add', key: 'addStock', icon: PackagePlus, perm: 'inventory.write' },
  { to: '/warehouse', key: 'warehouse', icon: Warehouse },
  { to: '/sales', key: 'sales', icon: ShoppingCart },
  { to: '/statistics', key: 'statistics', icon: PieChart, perm: 'reports.read' },
  { to: '/recommendations', key: 'recommendations', icon: Brain },
  { to: '/competitors', key: 'competitors', icon: Scale },
  { to: '/analytics', key: 'analytics', icon: BarChart3, perm: 'reports.read' },
  { to: '/users', key: 'users', icon: Users, perm: 'users.manage' },
  { to: '/audit', key: 'audit', icon: ScrollText, perm: 'audit.read' },
];

const COLLAPSE_KEY = 'marketai.sidebar';

export function LanguageSwitcher({ dark }: { dark?: boolean }) {
  const { i18n, t } = useTranslation();
  return (
    <div className={`flex overflow-hidden rounded-xl border text-xs font-bold ${dark ? 'border-white/15' : 'border-sand dark:border-forest-700'}`} role="group" aria-label={t('app.language')}>
      {(['az', 'en'] as const).map(l => (
        <button key={l} onClick={() => { setLanguage(l); api.put('/api/auth/me/language', { language: l }).catch(() => {}); }}
          className={`px-2.5 py-1.5 uppercase transition ${i18n.language === l ? 'bg-forest text-cream dark:bg-matcha dark:text-forest-900' : 'bg-white text-forest/70 hover:bg-cream dark:bg-forest-800 dark:text-cream/70'}`}
          aria-pressed={i18n.language === l}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const { t } = useTranslation();
  return (
    <button className="btn-ghost p-2" onClick={toggle} aria-label={t('app.theme')} title={theme === 'dark' ? t('app.light') : t('app.dark')}>
      {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
    </button>
  );
}

export function Logo({ collapsed }: { collapsed?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2.5">
      <img src="/market-ai.svg" alt="" className="h-10 w-10 shrink-0 rounded-xl bg-white/10 p-0.5" />
      {!collapsed && (
        <div className="min-w-0">
          <div className="font-display text-lg font-extrabold leading-none text-cream">Market <span className="text-matcha">AI</span></div>
          <div className="mt-1 truncate text-[11px] font-medium text-cream/60">{t('fm.tagline')}</div>
        </div>
      )}
    </div>
  );
}

interface Note { id: number; type: string; severity: string; titleEn: string; titleAz: string; messageEn: string; messageAz: string; createdAt: string; read: boolean; productId?: number }

function NotificationBell({ unread, onRead }: { unread: number; onRead: () => void }) {
  const { t, i18n } = useTranslation();
  const az = i18n.language === 'az';
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Note[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    api.get<Note[]>('/api/notifications?limit=8').then(setItems).catch(() => setItems([]));
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const dot = (s: string) => (s === 'CRITICAL' ? 'bg-red-500' : s === 'WARNING' ? 'bg-orange-500' : 'bg-leaf');
  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost relative p-2" onClick={() => setOpen(o => !o)} aria-label={t('nav.notifications')} aria-expanded={open}>
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-orange-500 px-1 text-center text-[10px] font-bold leading-[18px] text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="card absolute right-0 z-40 mt-2 w-[min(92vw,380px)] overflow-hidden p-0 animate-fade-up">
          <div className="flex items-center justify-between border-b border-sand/70 px-4 py-3 dark:border-forest-700">
            <span className="text-sm font-bold">{t('nav.notifications')}</span>
            {unread > 0 && <button className="text-xs font-semibold text-leaf hover:underline" onClick={() => api.post('/api/notifications/read-all').then(() => { onRead(); setItems(i => i?.map(n => ({ ...n, read: true })) ?? null); })}>{t('fm.markAllRead')}</button>}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {!items ? <div className="p-4 text-sm muted">{t('app.loading')}</div> : items.length === 0 ? <div className="p-6 text-center text-sm muted">{t('fm.noNotifications')}</div> : items.map(n => (
              <div key={n.id} className={`flex gap-3 border-b border-sand/50 px-4 py-3 last:border-0 dark:border-forest-700/60 ${n.read ? 'opacity-70' : ''}`}>
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dot(n.severity)}`} />
                <div className="min-w-0">
                  <div className="text-sm font-semibold">{az ? n.titleAz : n.titleEn}</div>
                  <div className="line-clamp-2 text-xs muted">{az ? n.messageAz : n.messageEn}</div>
                  <div className="mt-0.5 text-[11px] muted">{dateTime(n.createdAt)}</div>
                </div>
              </div>
            ))}
          </div>
          <Link to="/notifications" onClick={() => setOpen(false)} className="block border-t border-sand/70 px-4 py-2.5 text-center text-sm font-semibold text-leaf hover:bg-cream dark:border-forest-700 dark:hover:bg-forest-700">{t('fm.viewAll')}</Link>
        </div>
      )}
    </div>
  );
}

function GlobalSearch() {
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Product[] | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return; }
    const id = window.setTimeout(() => {
      api.get<Page<Product>>(`/api/products${qs({ q: q.trim(), size: 6, sort: 'name' })}`).then(p => setRes(p.content)).catch(() => setRes([]));
    }, 250);
    return () => window.clearTimeout(id);
  }, [q]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const go = () => { if (q.trim()) { nav(`/products?q=${encodeURIComponent(q.trim())}`); setOpen(false); } };
  return (
    <div className="relative w-full max-w-md" ref={ref}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-forest/40" />
      <input className="input rounded-full border-sand/80 bg-white/80 py-2 pl-10" placeholder={t('fm.searchPlaceholder')} value={q}
        onChange={e => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') setOpen(false); }} aria-label={t('common.search')} />
      {open && res && (
        <div className="card absolute left-0 right-0 z-40 mt-2 overflow-hidden p-1 animate-fade-up">
          {res.length === 0 ? <div className="p-3 text-sm muted">{t('fm.noResults')}</div> : res.map(p => (
            <button key={p.id} onClick={() => { nav(`/products?q=${encodeURIComponent(p.barcode || p.name)}`); setOpen(false); }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-cream dark:hover:bg-forest-700">
              <ProductThumb src={p.imageUrl} category={p.categoryName} size={32} />
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm font-semibold ${p.boycott.status === 'RESTRICTED' || p.boycott.status === 'FLAGGED' ? 'text-red-600' : ''}`}>{p.name}</span>
                <span className="block truncate text-xs muted">{i18n.language === 'az' ? p.categoryNameAz : p.categoryName}{p.barcode ? ` · ${p.barcode}` : ''}</span>
              </span>
            </button>
          ))}
          <button onClick={go} className="w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-leaf hover:bg-cream dark:hover:bg-forest-700">{t('fm.searchAll', { q })}</button>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const initials = (user?.fullName ?? '?').split(' ').map(s => s[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="relative" ref={ref}>
      <button className="flex items-center gap-2 rounded-full border border-sand/80 bg-white/80 py-1 pl-1 pr-2.5 hover:border-matcha dark:border-forest-700 dark:bg-forest-800" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="grid h-8 w-8 place-items-center rounded-full bg-forest text-xs font-bold text-cream">{initials}</span>
        <span className="hidden text-left sm:block">
          <span className="block max-w-[140px] truncate text-sm font-semibold leading-tight">{user?.fullName}</span>
          <span className="block text-[11px] leading-tight muted">{user && t(`roles.${user.role}`)}</span>
        </span>
        <ChevronDown className="h-4 w-4 muted" />
      </button>
      {open && (
        <div className="card absolute right-0 z-40 mt-2 w-60 p-1.5 animate-fade-up">
          <div className="px-3 py-2"><div className="truncate text-sm font-semibold">{user?.fullName}</div><div className="truncate text-xs muted">{user?.email}</div></div>
          <Link to="/settings?section=security" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-cream dark:hover:bg-forest-700"><UserIcon className="h-4 w-4" />{t('nav.profile')}</Link>
          <Link to="/settings" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-cream dark:hover:bg-forest-700"><Settings className="h-4 w-4" />{t('nav.settings')}</Link>
          <button onClick={() => logout().then(() => nav('/login'))} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"><LogOut className="h-4 w-4" />{t('nav.logout')}</button>
        </div>
      )}
    </div>
  );
}

function Breadcrumbs() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const all = [...MAIN, ...MORE];
  const hit = all.filter(i => i.to !== '/' && (pathname === i.to || pathname.startsWith(`${i.to}/`))).sort((a, b) => b.to.length - a.to.length)[0];
  return (
    <nav aria-label="breadcrumb" className="hidden items-center gap-1 text-xs font-semibold muted md:flex">
      <Link to="/" className="hover:text-leaf">Market AI</Link>
      <ChevronRight className="h-3 w-3" />
      <span className="text-forest dark:text-cream">{t(`nav.${hit?.key ?? 'dashboard'}`)}</span>
    </nav>
  );
}

export default function Layout() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; } });
  const [moreOpen, setMoreOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const { pathname } = useLocation();

  const loadUnread = () => api.get<{ count: number }>('/api/notifications/unread-count').then(r => setUnread(r.count)).catch(() => {});
  useEffect(() => {
    void loadUnread();
    const id = window.setInterval(loadUnread, 60_000);
    // currency comes from Settings -> General (AZN by default)
    api.get<{ key: string; value: string }[]>('/api/settings').then(r => setCurrency(r.find(s => s.key === 'general.currency')?.value ?? 'AZN')).catch(() => {});
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => { setMobile(false); }, [pathname]);
  useEffect(() => { if (MORE.some(i => pathname.startsWith(i.to))) setMoreOpen(true); }, [pathname]);
  const toggle = () => setCollapsed(c => { try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1'); } catch { /* ignore */ } return !c; });

  const allowed = (i: Item) => !i.perm || can(i.perm);
  const main = useMemo(() => MAIN.filter(allowed), [can]); // eslint-disable-line react-hooks/exhaustive-deps
  const more = useMemo(() => MORE.filter(allowed), [can]); // eslint-disable-line react-hooks/exhaustive-deps

  const link = (i: Item, small: boolean) => {
    const Icon = i.icon;
    return (
      <NavLink key={i.to} to={i.to} end={i.to === '/' || i.to === '/warehouse'} title={small ? t(`nav.${i.key}`) : undefined}
        className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${small ? 'justify-center px-0' : ''} ${isActive ? 'bg-matcha text-forest-900 shadow-sm' : 'text-cream/75 hover:bg-white/10 hover:text-cream'}`}>
        <Icon className="h-[18px] w-[18px] shrink-0" />
        {!small && <span className="flex-1 truncate">{t(`nav.${i.key}`)}</span>}
        {!small && i.key === 'notifications' && unread > 0 && <span className="rounded-full bg-orange-500 px-1.5 text-[10px] font-bold text-white">{unread}</span>}
      </NavLink>
    );
  };

  const sidebar = (small: boolean) => (
    <nav className="flex h-full flex-col p-3" aria-label="main">
      <div className={`mb-5 flex items-center ${small ? 'justify-center' : 'justify-between'} px-1 pt-1`}>
        <Logo collapsed={small} />
      </div>
      <div className="flex-1 space-y-1 overflow-y-auto pr-0.5">
        {main.map(i => link(i, small))}
        {more.length > 0 && (
          <div className="pt-3">
            {!small && (
              <button onClick={() => setMoreOpen(o => !o)} className="flex w-full items-center justify-between px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-cream/45 hover:text-cream/80" aria-expanded={moreOpen}>
                {t('fm.more')} <ChevronDown className={`h-3.5 w-3.5 transition ${moreOpen ? 'rotate-180' : ''}`} />
              </button>
            )}
            {(moreOpen || small) && <div className="space-y-1">{more.map(i => link(i, small))}</div>}
          </div>
        )}
      </div>
      <div className={`mt-3 rounded-2xl bg-white/5 p-3 ${small ? 'hidden' : ''}`}>
        <div className="text-xs font-bold text-cream">{t('fm.sidebarCardTitle')}</div>
        <div className="mt-1 text-[11px] leading-relaxed text-cream/60">{t('fm.sidebarCardText')}</div>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-cream dark:bg-forest-900">
      <aside className={`fixed inset-y-0 left-0 z-30 hidden bg-forest transition-[width] duration-200 lg:block ${collapsed ? 'w-[76px]' : 'w-64'}`}>
        {sidebar(collapsed)}
        <button onClick={toggle} className="absolute -right-3 top-8 grid h-6 w-6 place-items-center rounded-full border border-sand bg-white text-forest shadow-soft hover:bg-cream" aria-label={t('fm.toggleSidebar')}>
          {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
        </button>
      </aside>
      {mobile && (
        <div className="fixed inset-0 z-40 bg-forest-900/50 backdrop-blur-sm lg:hidden" onClick={() => setMobile(false)}>
          <aside className="h-full w-72 bg-forest animate-fade-up" onClick={e => e.stopPropagation()}>{sidebar(false)}</aside>
        </div>
      )}
      <div className={`flex min-w-0 flex-1 flex-col transition-[padding] duration-200 ${collapsed ? 'lg:pl-[76px]' : 'lg:pl-64'}`}>
        <header className="sticky top-0 z-20 border-b border-sand/70 bg-cream/85 px-4 py-2.5 backdrop-blur-md dark:border-forest-700 dark:bg-forest-900/85 sm:px-6">
          <div className="flex items-center gap-3">
            <button className="btn-ghost p-2 lg:hidden" onClick={() => setMobile(o => !o)} aria-label={t('fm.menu')}>{mobile ? <X /> : <Menu />}</button>
            <GlobalSearch />
            <div className="flex-1" />
            <LanguageSwitcher />
            <ThemeToggle />
            <NotificationBell unread={unread} onRead={() => setUnread(0)} />
            <UserMenu />
          </div>
          <div className="mt-1.5"><Breadcrumbs /></div>
        </header>
        <main className="mx-auto w-full max-w-[1520px] flex-1 space-y-5 p-4 sm:p-6">
          <Outlet />
        </main>
        <footer className="px-6 pb-6 text-center text-[11px] muted">Market AI · {t('fm.footer')}</footer>
      </div>
    </div>
  );
}
