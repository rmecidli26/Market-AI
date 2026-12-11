import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';
export type Palette = 'matcha' | 'ocean' | 'sand' | 'classic';
export const PALETTES: { id: Palette; swatch: string[] }[] = [
  { id: 'matcha', swatch: ['#F4F1EA', '#DAD7CD', '#A3B18A', '#588157', '#344E41'] },
  { id: 'ocean', swatch: ['#F1F4FA', '#BCCBE6', '#5A78BA', '#2C4586', '#0F1E3D'] },
  { id: 'sand', swatch: ['#FAF6EF', '#E3D2B3', '#BB9563', '#84623A', '#3E2E1F'] },
  { id: 'classic', swatch: ['#F6F7F8', '#D5D9DF', '#87909E', '#4A525E', '#1D2127'] },
];

interface ThemeState {
  theme: 'light' | 'dark';           // the theme actually shown
  mode: ThemeMode;
  palette: Palette;
  compact: boolean;
  toggle: () => void;
  apply: (p: { mode?: ThemeMode; palette?: Palette; compact?: boolean }) => void;
}
const Ctx = createContext<ThemeState>({ theme: 'light', mode: 'system', palette: 'matcha', compact: false, toggle: () => {}, apply: () => {} });

const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return (v ?? d) as T; } catch { return d; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const systemDark = () => !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(() => read<ThemeMode>('marketai.themeMode', 'system'));
  const [palette, setPalette] = useState<Palette>(() => read<Palette>('marketai.palette', 'matcha'));
  const [compact, setCompact] = useState<boolean>(() => read<string>('marketai.compact', 'false') === 'true');
  const [sys, setSys] = useState(systemDark);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const fn = () => setSys(systemDark());
    mq?.addEventListener?.('change', fn);
    return () => mq?.removeEventListener?.('change', fn);
  }, []);
  const theme = mode === 'system' ? (sys ? 'dark' : 'light') : mode;
  useEffect(() => {
    const el = document.documentElement;
    el.classList.toggle('dark', theme === 'dark');
    el.classList.toggle('compact', compact);
    el.dataset.palette = palette;
    write('marketai.themeMode', mode); write('marketai.palette', palette); write('marketai.compact', String(compact));
  }, [theme, mode, palette, compact]);
  const apply = useCallback((p: { mode?: ThemeMode; palette?: Palette; compact?: boolean }) => {
    if (p.mode) setMode(p.mode);
    if (p.palette) setPalette(p.palette);
    if (p.compact !== undefined) setCompact(p.compact);
  }, []);
  const toggle = useCallback(() => setMode(theme === 'dark' ? 'light' : 'dark'), [theme]);
  return <Ctx.Provider value={{ theme, mode, palette, compact, toggle, apply }}>{children}</Ctx.Provider>;
}

export const useTheme = () => useContext(Ctx);
