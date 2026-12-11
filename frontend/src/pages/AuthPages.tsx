import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { api } from '../api/client';
import { Alert, Field, errorText } from '../components/ui';
import { LanguageSwitcher, Logo, ThemeToggle } from '../components/Layout';
import { GroceryHero } from '../components/produce';

function Shell({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="grid min-h-screen bg-cream dark:bg-forest-900 lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-forest p-10 text-cream lg:flex lg:flex-col">
        <Logo />
        <div className="mt-auto max-w-md">
          <h2 className="font-display text-4xl font-extrabold leading-tight">{t('fm.hero.title1')}<br /><span className="text-matcha">{t('fm.hero.title2')}</span></h2>
          <p className="mt-3 text-sm leading-relaxed text-cream/70">{t('fm.hero.text')}</p>
        </div>
        <GroceryHero className="pointer-events-none absolute -right-10 top-24 w-[70%] max-w-lg opacity-95" />
      </aside>
      <main className="flex flex-col items-center justify-center p-4 sm:p-8">
        <div className="mb-6 flex w-full max-w-md items-center justify-between">
          <div className="lg:hidden"><span className="font-display text-2xl font-extrabold text-forest dark:text-cream">Market <span className="text-leaf">AI</span></span></div>
          <div className="ml-auto flex gap-2"><LanguageSwitcher /><ThemeToggle /></div>
        </div>
        <div className="card w-full max-w-md p-7 animate-fade-up">
          <h1 className="mb-5 font-display text-2xl font-extrabold">{title}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}

export function LoginPage() {
  const { t } = useTranslation();
  const { login, user } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await login(email, password);
      nav('/');
    } catch (ex) {
      setErr(errorText(t, ex));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell title={t('auth.login')}>
      {params.get('registered') && <div className="mb-3"><Alert kind="success">{t('auth.registered')}</Alert></div>}
      {params.get('reset') && <div className="mb-3"><Alert kind="success">{t('auth.passwordUpdated')}</Alert></div>}
      <form onSubmit={submit} className="space-y-4">
        <Field label={t('auth.email')}><input className="input" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label={t('auth.password')}><input className="input" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></Field>
        {err && <Alert>{err}</Alert>}
        <button className="btn-primary w-full" disabled={busy}>{t('auth.login')}</button>
      </form>
      <div className="mt-4 flex justify-between text-sm">
        <Link className="font-semibold text-leaf hover:underline dark:text-matcha" to="/forgot-password">{t('auth.forgot')}</Link>
        <Link className="font-semibold text-leaf hover:underline dark:text-matcha" to="/register">{t('auth.register')}</Link>
      </div>
    </Shell>
  );
}

export function RegisterPage() {
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const [f, setF] = useState({ fullName: '', email: '', password: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api.post('/api/auth/register', { ...f, language: i18n.language === 'az' ? 'az' : 'en' });
      nav('/login?registered=1');
    } catch (ex) {
      setErr(errorText(t, ex));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell title={t('auth.register')}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t('auth.fullName')}><input className="input" required minLength={2} value={f.fullName} onChange={e => setF({ ...f, fullName: e.target.value })} /></Field>
        <Field label={t('auth.email')}><input className="input" type="email" required value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
        <Field label={t('auth.password')} hint={t('auth.passwordRule')}>
          <input className="input" type="password" autoComplete="new-password" required minLength={8} value={f.password} onChange={e => setF({ ...f, password: e.target.value })} />
        </Field>
        {err && <Alert>{err}</Alert>}
        <button className="btn-primary w-full" disabled={busy}>{t('auth.register')}</button>
      </form>
      <p className="mt-4 text-sm muted">{t('auth.haveAccount')} <Link className="font-semibold text-leaf hover:underline dark:text-matcha" to="/login">{t('auth.login')}</Link></p>
    </Shell>
  );
}

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [demoToken, setDemoToken] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const r = await api.post<{ demoResetToken?: string }>('/api/auth/forgot-password', { email });
      setSent(true);
      setDemoToken(r.demoResetToken ?? null);
    } catch (ex) {
      setErr(errorText(t, ex));
    }
  };
  return (
    <Shell title={t('auth.forgotTitle')}>
      <p className="mb-4 text-sm muted">{t('auth.forgotHelp')}</p>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t('auth.email')}><input className="input" type="email" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
        {err && <Alert>{err}</Alert>}
        {sent && <Alert kind="success">{t('auth.linkSent')}</Alert>}
        {demoToken && (
          <Alert kind="info">{t('auth.demoToken')}: <Link className="underline" to={`/reset-password?token=${encodeURIComponent(demoToken)}`}>{t('auth.setPassword')}</Link></Alert>
        )}
        <button className="btn-primary w-full">{t('auth.sendLink')}</button>
      </form>
      <Link className="mt-4 inline-block text-sm font-semibold text-leaf hover:underline dark:text-matcha" to="/login">{t('auth.backToLogin')}</Link>
    </Shell>
  );
}

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await api.post('/api/auth/reset-password', { token: params.get('token') ?? '', newPassword: password });
      nav('/login?reset=1');
    } catch (ex) {
      setErr(errorText(t, ex));
    }
  };
  return (
    <Shell title={t('auth.setPassword')}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t('auth.newPassword')} hint={t('auth.passwordRule')}>
          <input className="input" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={e => setPassword(e.target.value)} />
        </Field>
        {err && <Alert>{err}</Alert>}
        <button className="btn-primary w-full">{t('auth.setPassword')}</button>
      </form>
    </Shell>
  );
}
