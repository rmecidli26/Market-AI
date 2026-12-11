import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setUnauthorizedHandler, tokenStore } from '../api/client';
import type { Preferences, Role, User } from '../api/types';
import { DEFAULT_PREFS } from '../api/types';
import { useTheme } from '../theme/ThemeContext';
import { setLanguage } from '../i18n';

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Admin, Manager and Staff share every business function, so this is true for any signed-in user. */
  hasRole: (...roles: Role[]) => boolean;
  /** Only user accounts and the audit log are admin-only. */
  isAdmin: boolean;
  /** Permission check mirroring the backend (the server always re-checks). */
  can: (...codes: string[]) => boolean;
  preferences: Preferences;
  savePreferences: (p: Partial<Preferences>) => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const { apply } = useTheme();
  const preferences = useMemo<Preferences>(() => ({ ...DEFAULT_PREFS, ...(user?.preferences ?? {}) }), [user]);
  useEffect(() => {
    if (user) apply({ mode: preferences.theme, palette: preferences.palette, compact: preferences.compactTables });
  }, [user, preferences, apply]);
  const savePreferences = useCallback(async (p: Partial<Preferences>) => {
    const saved = await api.put<Preferences>('/api/auth/me/preferences', p);
    setUser(u => (u ? { ...u, preferences: saved } : u));
  }, []);

  const clear = useCallback(() => {
    tokenStore.set(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clear);
    if (!tokenStore.get()) {
      setLoading(false);
      return;
    }
    api.get<User>('/api/auth/me').then(setUser).catch(clear).finally(() => setLoading(false));
  }, [clear]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post<{ token: string; user: User }>('/api/auth/login', { email, password });
    tokenStore.set(res.token);
    setUser(res.user);
    if (res.user.preferredLanguage === 'az' || res.user.preferredLanguage === 'en') setLanguage(res.user.preferredLanguage);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } finally {
      clear();
    }
  }, [clear]);

  const value = useMemo<AuthState>(() => ({
    user, loading, login, logout,
    hasRole: (..._roles: Role[]) => !!user,
    isAdmin: !!user?.permissions?.includes('users.manage'),
    can: (...codes: string[]) => !!user && codes.every(c => user.permissions?.includes(c)),
    preferences, savePreferences,
  }), [user, loading, login, logout, preferences, savePreferences]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
