'use client';
import { use, useEffect, useState } from 'react';
import { PasswordInput } from '@/components/password-input';
import { Icon, Logo } from '@/components/icons';
import { Motion } from '@/components/motion';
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

  // null = still asking the server which sign-in it uses (a sleeping free server can take a minute).
  // email_otp = email + emailed code (no password); password_otp = password + code; open = no code (demo).
  const [mode, setMode] = useState<LoginMode | null>(null);
  useEffect(() => {
    let stop = false;
    const ask = (tries: number) =>
      api<{ openLogin: boolean; mode?: LoginMode }>('/auth/config')
        .then((c) => !stop && setMode(c.mode ?? (c.openLogin ? 'open' : 'password_otp')))
        .catch(() => {
          if (stop) return;
          if (tries > 0) setTimeout(() => ask(tries - 1), 4000);
          else setMode('password_otp');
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
      <Motion />
      <div className="auth-hero">
        <div className="big">
          <span style={{ color: 'var(--accent)' }}>
            <Logo size={64} />
          </span>
          <span>
            MARKET <b>AI</b>
          </span>
        </div>
        <div className="muted" style={{ fontSize: 18 }}>
          {t('app.tagline')}
        </div>
        {(
          [
            ['brain', 'a.title', 'a.engineNote'],
            ['clock', 'e.title', 'e.hint'],
            ['swap', 't.title', 't.flow'],
            ['shield', 'sec.title', 'sec.protected'],
          ] as const
        ).map(([icon, title, text]) => (
          <div className="feature" key={title}>
            <div className="ico">
              <Icon name={icon} />
            </div>
            <div>
              <b>{t(title)}</b>
              <div className="muted small">{t(text)}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="auth-panel">
        <div className="card stack" style={{ maxWidth: 420 }}>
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
              {mode === null ? (
                <div className="notice small row">
                  <span className="spin" /> {t('auth.connecting')}
                </div>
              ) : mode === 'open' ? (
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
              <button className="btn primary" disabled={busy || mode === null}>
                {busy ? <span className="spin" /> : mode === 'email_otp' ? t('auth.sendCode') : t('auth.continue')}
              </button>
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
                  minLength={10}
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
