'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { translate, type Locale, type TKey } from '@/lib/i18n';
import { applyTheme } from '@/lib/themes';

export interface Me {
  id: string;
  accountCode: string;
  fullName: string;
  email: string;
  companyId: string | null;
  companyName: string | null;
  branchId: string | null;
  branchName: string | null;
  role: string;
  scope: 'platform' | 'company' | 'branch';
  permissions: string[];
  theme: string;
  locale: string | null;
  home: string;
  mustChangePassword: boolean;
}

interface Ctx {
  me: Me;
  locale: Locale;
  t: (key: TKey, vars?: Record<string, string | number>) => string;
  can: (...perms: string[]) => boolean;
  href: (path: string) => string;
  reload: () => Promise<void>;
  setTheme: (slug: string) => Promise<void>;
}

const SessionCtx = createContext<Ctx | null>(null);

export function useSession(): Ctx {
  const c = useContext(SessionCtx);
  if (!c) throw new Error('useSession outside SessionProvider');
  return c;
}

/** Loads the signed-in user; sends anyone without a session to the login page. */
export function SessionProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: (me: Me) => ReactNode;
}) {
  const [me, setMe] = useState<Me | null>(null);
  const load = useCallback(async () => {
    try {
      const m = await api<Me>('/auth/me');
      applyTheme(m.theme);
      setMe(m);
    } catch {
      window.location.href = `/${locale}/login`;
    }
  }, [locale]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!me) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <span className="spin" />
      </div>
    );
  }
  const value: Ctx = {
    me,
    locale,
    t: (k, v) => translate(locale, k, v),
    can: (...p) => p.every((x) => me.permissions.includes(x)),
    href: (p) => `/${locale}${p}`,
    reload: load,
    setTheme: async (slug) => {
      applyTheme(slug);
      setMe({ ...me, theme: slug });
      await api('/me/preferences', { method: 'PATCH', body: { theme: slug } });
    },
  };
  return <SessionCtx.Provider value={value}>{children(me)}</SessionCtx.Provider>;
}

/** Small data hook: loads on mount and whenever deps change. */
export function useData<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Only the newest request may set state: an older, slower answer (e.g. "all products"
  // after the user already typed "cola") must not overwrite the current one.
  const latest = useRef(0);
  const reload = useCallback(async () => {
    if (!path) return;
    const id = ++latest.current;
    setLoading(true);
    try {
      const d = await api<T>(path);
      if (id !== latest.current) return;
      setData(d);
      setError(null);
    } catch (e) {
      if (id !== latest.current) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === latest.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading, reload, setData };
}
