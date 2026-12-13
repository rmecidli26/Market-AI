'use client';
import { useEffect, useState } from 'react';
import { useData, useSession } from '@/components/session';
import { Badge, Card, Field, PageHead, toast } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { LOCALES, type TKey } from '@/lib/i18n';
import { THEMES, type Theme } from '@/lib/themes';
import { Avatar, useAvatar } from '@/components/shell';
import { resizeImage } from '@/components/product-image';
import { PasswordInput } from '@/components/password-input';

export default function Settings() {
  const { t, me, setTheme, can, locale } = useSession();
  return (
    <>
      <PageHead title={t('st.title')} />
      <div className="grid">
        <div className="grid g2">
          <Card title={t('st.profile')}>
            <div id="profile" />
            <ProfilePhoto />
            <dl className="kv">
              <dt>{t('em.fullName')}</dt>
              <dd>{me.fullName}</dd>
              <dt>{t('em.account')}</dt>
              <dd className="mono">{me.accountCode}</dd>
              <dt>{t('em.email')}</dt>
              <dd>{me.email}</dd>
              <dt>{t('em.role')}</dt>
              <dd>{t(`role.${me.role}` as TKey)}</dd>
              <dt>{t('st.language')}</dt>
              <dd>
                <select
                  value={locale}
                  style={{ width: 'auto' }}
                  onChange={async (e) => {
                    await api('/me/preferences', {
                      method: 'PATCH',
                      body: { locale: e.target.value },
                    });
                    window.location.href = `/${e.target.value}/settings`;
                  }}
                >
                  {LOCALES.map((l) => (
                    <option key={l} value={l}>
                      {{ az: 'Azərbaycan', en: 'English', ru: 'Русский' }[l]}
                    </option>
                  ))}
                </select>
              </dd>
            </dl>
          </Card>
          <PasswordCard />
        </div>
        {can('notification.manage') && <CompanySettings />}
        <div id="theme" />
        <Card title={t('st.theme')} sub={t('st.themeHint')}>
          {(['light', 'dark'] as const).map((mode) => (
            <div key={mode} style={{ marginBottom: mode === 'light' ? 22 : 0 }}>
              <h3 style={{ margin: '4px 0 12px' }}>
                {t(mode === 'light' ? 'st.light' : 'st.dark')}
              </h3>
              <div className="theme-grid">
                {THEMES.filter((th) => th.mode === mode).map((th) => (
                  <button
                    key={th.slug}
                    className={`theme-tile ${me.theme === th.slug ? 'on' : ''}`}
                    onClick={() => setTheme(th.slug).catch((e) => toast(errorText(e), true))}
                  >
                    <div className="mini">
                      <ThemePreview th={th} />
                    </div>
                    <div
                      className="row"
                      style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}
                    >
                      <b>
                        {String(THEMES.indexOf(th) + 1).padStart(2, '0')}. {th.name}
                      </b>
                      {mode === 'light' && <span className="tag">{t('st.new')}</span>}
                    </div>
                    <div
                      className="row"
                      style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}
                    >
                      <span className="small muted">{th.az}</span>
                      <span className="dots">
                        <i style={{ background: th.sb1 }} />
                        <i style={{ background: th.bg1 }} />
                        <i style={{ background: th.gold }} />
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}

function PasswordCard() {
  const { t } = useSession();
  const [f, setF] = useState({ current: '', next: '' });
  return (
    <Card title={t('st.password')}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api('/auth/password', { body: f });
            toast(t('c.saved'));
            setF({ current: '', next: '' });
          } catch (er) {
            toast(errorText(er), true);
          }
        }}
      >
        <Field label={t('auth.current')}>
          <PasswordInput
            showLabel={t('auth.show')}
            hideLabel={t('auth.hide')}
            value={f.current}
            onChange={(e) => setF({ ...f, current: e.target.value })}
            required
          />
        </Field>
        <Field label={t('auth.new')}>
          <PasswordInput
            showLabel={t('auth.show')}
            hideLabel={t('auth.hide')}
            autoComplete="new-password"
            minLength={10}
            value={f.next}
            onChange={(e) => setF({ ...f, next: e.target.value })}
            required
          />
        </Field>
        <div>
          <button className="btn primary">{t('auth.change')}</button>
        </div>
      </form>
    </Card>
  );
}

function CompanySettings() {
  const { t, can } = useSession();
  const { data, reload } = useData<any>('/settings');
  const [f, setF] = useState<any>(null);
  useEffect(() => {
    if (data)
      setF({
        hqAlertEmails: (data.hq_alert_emails ?? []).join(', '),
        removalHoldScore: data.removal_hold_score,
        removalHardPct: data.removal_hard_pct,
        removalHardValue: (Number(data.removal_hard_value) / 100).toFixed(2),
        defaultTheme: data.default_theme,
        categories: data.categories.map((c: any) => ({
          id: c.id,
          name: c.name,
          maxDiscountPct: c.max_discount_pct,
        })),
      });
  }, [data]);
  if (!data || !f) return null;
  const save = async () => {
    try {
      await api('/settings', {
        method: 'PUT',
        body: {
          hqAlertEmails: f.hqAlertEmails.split(/[,;\s]+/).filter(Boolean),
          removalHoldScore: Number(f.removalHoldScore),
          removalHardPct: Number(f.removalHardPct),
          removalHardValue: Math.round(Number(String(f.removalHardValue).replace(',', '.')) * 100),
          defaultTheme: f.defaultTheme,
          categories: f.categories.map((c: any) => ({
            id: c.id,
            maxDiscountPct: Number(c.maxDiscountPct),
          })),
        },
      });
      toast(t('c.saved'));
      reload();
    } catch (e) {
      toast(errorText(e), true);
    }
  };
  return (
    <div className="grid g2">
      <Card title={t('st.company')} sub={data.company_name}>
        <form className="stack" onSubmit={(e) => (e.preventDefault(), save())}>
          <Field label={t('st.hqEmails')} hint={t('st.hqHint')}>
            <input
              value={f.hqAlertEmails}
              onChange={(e) => setF({ ...f, hqAlertEmails: e.target.value })}
              placeholder="hq@company.az"
            />
          </Field>
          <div className="form-grid">
            <Field label={t('st.holdScore')}>
              <input
                type="number"
                min="1"
                max="100"
                value={f.removalHoldScore}
                onChange={(e) => setF({ ...f, removalHoldScore: e.target.value })}
              />
            </Field>
            <Field label={t('st.hardPct')}>
              <input
                type="number"
                min="1"
                max="100"
                value={f.removalHardPct}
                onChange={(e) => setF({ ...f, removalHardPct: e.target.value })}
              />
            </Field>
            <Field label={t('st.hardValue')}>
              <input
                inputMode="decimal"
                value={f.removalHardValue}
                onChange={(e) => setF({ ...f, removalHardValue: e.target.value })}
              />
            </Field>
            <Field label={t('st.defaultTheme')}>
              <select
                value={f.defaultTheme}
                onChange={(e) => setF({ ...f, defaultTheme: e.target.value })}
              >
                {THEMES.map((th) => (
                  <option key={th.slug} value={th.slug}>
                    {th.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <h3>{t('st.categories')}</h3>
          <div className="form-grid">
            {f.categories.map((c: any, i: number) => (
              <Field key={c.id} label={c.name}>
                <input
                  type="number"
                  min="0"
                  max="90"
                  value={c.maxDiscountPct}
                  onChange={(e) =>
                    setF({
                      ...f,
                      categories: f.categories.map((x: any, j: number) =>
                        j === i ? { ...x, maxDiscountPct: e.target.value } : x,
                      ),
                    })
                  }
                />
              </Field>
            ))}
          </div>
          {can('ai.configure') && (
            <div>
              <button className="btn primary">{t('c.save')}</button>
            </div>
          )}
        </form>
      </Card>
      <Card title={t('st.smtp')}>
        <div className="stack">
          {data.smtpConfigured ? (
            <Badge kind="ok">{t('st.smtpOn')}</Badge>
          ) : (
            <div className="notice warn">{t('st.smtpOff')}</div>
          )}
          <div>
            <button
              className="btn"
              onClick={async () => {
                try {
                  const r = await api('/settings/test-email', { body: {} });
                  toast(t(`mail.${r.status}` as TKey), r.status !== 'sent');
                } catch (e) {
                  toast(errorText(e), true);
                }
              }}
            >
              {t('st.test')}
            </button>
          </div>
          
        </div>
      </Card>
    </div>
  );
}

/** Miniature of the whole layout in the theme's colors: sidebar, KPI tiles, chart. */
function ThemePreview({ th }: { th: Theme }) {
  const light = th.mode === 'light';
  const card = light ? '#fffaf3' : 'rgba(255,255,255,.07)';
  return (
    <svg viewBox="0 0 220 108" width="100%" height="108" preserveAspectRatio="none" aria-hidden>
      <rect width="220" height="108" fill={th.bg1} />
      <rect width="46" height="108" fill={th.sb1} />
      <circle cx="23" cy="14" r="6" fill="none" stroke={th.gold} strokeWidth="2" />
      <rect x="7" y="28" width="32" height="7" rx="3.5" fill={light ? th.gold : th.primary} />
      {[42, 52, 62, 72, 82].map((y) => (
        <rect key={y} x="9" y={y} width="24" height="3" rx="1.5" fill="rgba(255,255,255,.45)" />
      ))}
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={54 + i * 41}
          y="8"
          width="36"
          height="20"
          rx="4"
          fill={i % 2 === 0 ? th.primary : card}
          stroke={light && i % 2 ? '#eadbc4' : 'none'}
        />
      ))}
      <rect x="54" y="34" width="98" height="66" rx="5" fill={card} />
      <path
        d="M60 88 C 75 70, 85 84, 100 66 S 130 58, 146 52 L146 94 L60 94 Z"
        fill={th.primary}
        opacity=".18"
      />
      <path
        d="M60 88 C 75 70, 85 84, 100 66 S 130 58, 146 52"
        fill="none"
        stroke={th.primary}
        strokeWidth="2"
      />
      <path
        d="M60 92 C 80 82, 100 86, 120 74 S 140 70, 146 68"
        fill="none"
        stroke={th.gold}
        strokeWidth="1.5"
      />
      <rect x="158" y="34" width="54" height="66" rx="5" fill={card} />
      <circle cx="185" cy="62" r="15" fill="none" stroke={th.chart[1]} strokeWidth="7" />
      <path d="M185 47 a15 15 0 0 1 13 22" fill="none" stroke={th.primary} strokeWidth="7" />
    </svg>
  );
}

function ProfilePhoto() {
  const { me, t } = useSession();
  const [src, setSrc] = useAvatar(me.id);
  return (
    <div className="row" style={{ marginBottom: 14, gap: 14 }}>
      <Avatar userId={me.id} name={me.fullName} />
      <div className="stack" style={{ gap: 4 }}>
        <b>{t('st.photo')}</b>
        <div className="row">
          <label className="btn sm primary" style={{ cursor: 'pointer' }}>
            {t('p.upload')}
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) =>
                e.target.files?.[0] && setSrc(await resizeImage(e.target.files[0], 160))
              }
            />
          </label>
          {src && (
            <button className="btn sm" onClick={() => setSrc(null)}>
              {t('p.removePhoto')}
            </button>
          )}
        </div>
        <span className="small faint">{t('st.photoHint')}</span>
      </div>
    </div>
  );
}
