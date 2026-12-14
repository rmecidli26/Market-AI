'use client';
import { use, useEffect, useState } from 'react';
import { PasswordInput } from '@/components/password-input';
import { Icon, Logo } from '@/components/icons';
import { api, ApiError, errorText } from '@/lib/api';
import { isLocale, LOCALES, translate, type Locale, type TKey } from '@/lib/i18n';

type Step = 'password' | 'otp' | 'change';
type LoginMode = 'email_otp' | 'password_otp' | 'open';

export default function LoginPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = use(params);
  const locale: Locale = isLocale(raw) ? raw : 'az';
  const t = (k: TKey, v?: Record<string, string | number>) => translate(locale, k, v);
  const [step, setStep] = useState<Step>('password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [masked, setMasked] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [home, setHome] = useState('/dashboard');
  // Allowed account with no password yet: offer to set one up through the emailed code.
  const [noPassword, setNoPassword] = useState(false);
  // True while creating the first password (there is no current one to type).
  const [firstPassword, setFirstPassword] = useState(false);
  const [resetPw, setResetPw] = useState(false);

  // The form is usable at once: password + code is assumed until the server says otherwise (a sleeping free
  // server can take a minute to answer). The last known answer is cached so the form does not change shape.
  // email_otp = email + emailed code (no password); password_otp = password + code; open = no code (demo).
  const [mode, setMode] = useState<LoginMode>('password_otp');
  const [waking, setWaking] = useState(true);
  useEffect(() => {
    let stop = false;
    try {
      const m = localStorage.getItem('ma-login-mode');
      if (m === 'email_otp' || m === 'password_otp' || m === 'open') setMode(m);
    } catch {
      /* private mode */
    }
    const ask = (tries: number) =>
      api<{ openLogin: boolean; mode?: LoginMode }>('/auth/config')
        .then((c) => {
          if (stop) return;
          const m: LoginMode = c.mode ?? (c.openLogin ? 'open' : 'password_otp');
          setMode(m);
          setWaking(false);
          try {
            localStorage.setItem('ma-login-mode', m);
          } catch {
            /* private mode */
          }
        })
        .catch(() => {
          if (stop) return;
          if (tries > 0) setTimeout(() => ask(tries - 1), 4000);
          else setWaking(false);
        });
    ask(30);
    return () => {
      stop = true;
    };
  }, []);
  const needsPassword = mode === 'password_otp';
  useEffect(() => {
    // Already signed in? Go straight in.
    api('/auth/me')
      .then((m: any) => {
        if (!m.mustChangePassword) return void (window.location.href = `/${locale}${m.home}`);
        setFirstPassword(m.passwordSet === false);
        setHome(m.home);
        setStep('change');
      })
      .catch(() => undefined);
  }, [locale]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setErr(null);
    setInfo(null);
    try {
      await fn();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const submitPassword = () =>
    run(async () => {
      setNoPassword(false);
      let r: { maskedEmail: string; otpRequired: boolean; home?: string };
      try {
        r = await api('/auth/login', { body: needsPassword ? { identifier, password } : { identifier } });
      } catch (e) {
        if (e instanceof ApiError && e.body?.code === 'PASSWORD_NOT_SET') setNoPassword(true);
        throw e;
      }
      if (r.otpRequired === false) {
        window.location.href = `/${locale}${r.home ?? '/dashboard'}`;
        return;
      }
      setMasked(r.maskedEmail);
      setStep('otp');
    });
  const startActivation = () =>
    run(async () => {
      const r = await api<{ maskedEmail: string }>('/auth/activate', { body: { identifier } });
      setNoPassword(false);
      setMasked(r.maskedEmail);
      setStep('otp');
    });
  const startReset = () =>
    run(async () => {
      if (!identifier.trim()) throw new Error(t('auth.needIdentifier'));
      const r = await api<{ maskedEmail: string }>('/auth/forgot', { body: { identifier } });
      setNoPassword(false);
      setMasked(r.maskedEmail);
      setPassword('');
      setStep('otp');
    });
  const submitOtp = () =>
    run(async () => {
      const r = await api<{ home: string }>('/auth/otp/verify', { body: { code } });
      const me = await api<any>('/auth/me');
      setHome(r.home);
      if (me.mustChangePassword) {
        setFirstPassword(me.passwordSet === false || !!me.passwordReset);
        setResetPw(!!me.passwordReset);
        setStep('change');
      } else window.location.href = `/${locale}${r.home}`;
    });
  const submitChange = () =>
    run(async () => {
      await api('/auth/password', { body: { current: firstPassword ? '' : password, next } });
      window.location.href = `/${locale}${home}`;
    });

  return (
    <div className="auth-wrap">
      <aside className="auth-hero">
        <svg className="ah-alif" viewBox="0 0 10 82" aria-hidden>
          <path d="M3.6 1L0 6.3L1.3 9.7C1.6 21 1.8 31 2.2 41C2.6 53 2.8 65 2 80.9C4.5 77 5.9 71 6.2 63C6.5 51 5.8 31 5 17.5L8.1 21.2L8.6 21.2L8 16.3Z" />
        </svg>
        <div className="ah-brand">
          <Logo size={72} />
          <div className="ah-name">
            Market <b>AI</b>
          </div>
        </div>
        <div className="ah-body">
          <h2 className="login-slogan">{t('app.slogan')}</h2>
          <p className="ah-tag">{t('app.tagline')}</p>
        </div>
      </aside>
      <div className="auth-panel">
        <div className="card stack login-card" style={{ maxWidth: 420 }}>
          <div className="login-mobile-brand">
            <Logo size={40} />
            <span>
              Market <b>AI</b>
            </span>
          </div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h1>
              {step === 'otp'
                ? t('auth.otpTitle')
                : step === 'change'
                  ? t('auth.change')
                  : t('auth.title')}
            </h1>
            <select
              value={locale}
              onChange={(e) => (window.location.href = `/${e.target.value}/login`)}
              style={{ width: 'auto' }}
              aria-label={t('st.language')}
            >
              {LOCALES.map((l) => (
                <option key={l} value={l}>
                  {l.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
          {err && <div className="notice bad">{err}</div>}
          {noPassword && step === 'password' && (
            <button type="button" className="btn" disabled={busy} onClick={startActivation}>
              <Icon name="shield" size={16} /> {t('auth.setupPassword')}
            </button>
          )}
          {info && <div className="notice ok">{info}</div>}
          {step === 'password' && (
            <form className="stack" onSubmit={(e) => (e.preventDefault(), submitPassword())}>
              <label className="field">
                <span>{t('auth.identifier')}</span>
                <input
                  autoFocus
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                />
              </label>
              {mode === 'open' ? (
                <div className="notice warn small">{t('auth.openLogin')}</div>
              ) : mode === 'email_otp' ? (
                <div className="notice small">{t('auth.emailOtp')}</div>
              ) : (
                <label className="field">
                  <span>{t('auth.password')}</span>
                  <PasswordInput
                    showLabel={t('auth.show')}
                    hideLabel={t('auth.hide')}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </label>
              )}
              {mode === 'password_otp' && (
                <button type="button" className="linklike" disabled={busy} onClick={startReset}>
                  {t('auth.forgot')}
                </button>
              )}
              <button className="btn primary" disabled={busy}>
                {busy ? <span className="spin" /> : mode === 'email_otp' ? t('auth.sendCode') : t('auth.continue')}
              </button>
              {busy && waking && (
                <div className="small faint row">
                  <span className="spin" /> {t('auth.connecting')}
                </div>
              )}
              <div className="small faint row">
                <Icon name="shield" size={14} /> {t('auth.secure')}
              </div>
            </form>
          )}
          {step === 'otp' && (
            <form className="stack" onSubmit={(e) => (e.preventDefault(), submitOtp())}>
              <div className="muted">
                {t('auth.otpSent')} <b>{masked}</b>. {t('auth.otpValid')}
              </div>
              <input
                className="otp"
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />
              <button className="btn primary" disabled={busy || code.length !== 6}>
                {busy ? <span className="spin" /> : t('auth.verify')}
              </button>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={busy}
                  onClick={() =>
                    run(
                      async () => (
                        await api('/auth/otp/resend', { body: {} }),
                        setInfo(t('auth.resent'))
                      ),
                    )
                  }
                >
                  {t('auth.resend')}
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => (setStep('password'), setCode(''))}
                >
                  {t('auth.useOther')}
                </button>
              </div>
              <div className="small faint">{t('auth.devHint')}</div>
            </form>
          )}
          {step === 'change' && (
            <form className="stack" onSubmit={(e) => (e.preventDefault(), submitChange())}>
              <div className="notice warn">{t(resetPw ? 'auth.createReset' : firstPassword ? 'auth.createFirst' : 'auth.mustChange')}</div>
              {!firstPassword && (
                <label className="field">
                  <span>{t('auth.current')}</span>
                  <PasswordInput
                    showLabel={t('auth.show')}
                    hideLabel={t('auth.hide')}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </label>
              )}
              <label className="field">
                <span>{t('auth.new')}</span>
                <PasswordInput
                  showLabel={t('auth.show')}
                  hideLabel={t('auth.hide')}
                  autoComplete="new-password"
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  minLength={8}
                  required
                />
              </label>
              <button className="btn primary" disabled={busy}>
                {t(resetPw ? 'auth.resetBtn' : firstPassword ? 'auth.createBtn' : 'auth.change')}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
