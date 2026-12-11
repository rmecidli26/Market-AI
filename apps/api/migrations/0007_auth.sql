-- 0007 Authentication: sessions, OTP codes, login history, per-user UI preferences.

-- Helper used by every later migration: enable and force tenant row-level security on a table
-- that has a company_id column.
CREATE FUNCTION app.enable_tenant_rls(tbl regclass) RETURNS void
  LANGUAGE plpgsql AS
$$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', tbl);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s USING (app.is_platform_admin() OR company_id = app.current_company_id())'
    ' WITH CHECK (app.is_platform_admin() OR company_id = app.current_company_id())', tbl);
END
$$;

ALTER TABLE users ADD COLUMN theme text NOT NULL DEFAULT 'navy-teal'
  CHECK (theme IN ('navy-teal', 'forest-green', 'slate-blue', 'graphite-sage', 'plum-lavender',
                   'midnight-cyan', 'olive-sand', 'burgundy-rose', 'petrol-mint', 'charcoal-cobalt'));
ALTER TABLE users ADD COLUMN password_changed_at timestamptz;

CREATE TABLE user_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users (id),
  company_id    uuid REFERENCES companies (id),
  token_hash    bytea NOT NULL UNIQUE,
  state         text NOT NULL CHECK (state IN ('otp_pending', 'active', 'revoked', 'expired')),
  ip            inet,
  user_agent    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  activated_at  timestamptz,
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  revoke_reason text
);
CREATE INDEX user_sessions_user_idx ON user_sessions (user_id, created_at DESC);

CREATE TABLE otp_verifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id),
  session_id  uuid NOT NULL REFERENCES user_sessions (id),
  code_hash   bytea NOT NULL,
  attempts    integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz,
  voided_at   timestamptz
);
CREATE INDEX otp_user_created_idx ON otp_verifications (user_id, created_at DESC);

CREATE TABLE login_events (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid REFERENCES users (id),
  company_id  uuid REFERENCES companies (id),
  identifier  text NOT NULL,
  event       text NOT NULL CHECK (event IN ('password_ok', 'password_fail', 'unknown_account', 'locked',
                                             'otp_sent', 'otp_ok', 'otp_fail', 'otp_void', 'otp_rate_limited',
                                             'logout', 'disabled_account')),
  ip          inet,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_events_user_idx ON login_events (user_id, created_at DESC);
CREATE INDEX login_events_company_idx ON login_events (company_id, created_at DESC);

-- Auth tables are read and written by the auth service in platform context (before a tenant is
-- known). Tenants may read their own company's rows.
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY user_sessions_access ON user_sessions
  USING (app.is_platform_admin() OR company_id = app.current_company_id())
  WITH CHECK (app.is_platform_admin());
ALTER TABLE otp_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE otp_verifications FORCE ROW LEVEL SECURITY;
CREATE POLICY otp_platform_only ON otp_verifications
  USING (app.is_platform_admin()) WITH CHECK (app.is_platform_admin());
ALTER TABLE login_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_events FORCE ROW LEVEL SECURITY;
CREATE POLICY login_events_read ON login_events FOR SELECT
  USING (app.is_platform_admin() OR company_id = app.current_company_id());
CREATE POLICY login_events_insert ON login_events FOR INSERT
  WITH CHECK (app.is_platform_admin());
CREATE TRIGGER login_events_no_update_delete BEFORE UPDATE OR DELETE ON login_events
  FOR EACH ROW EXECUTE FUNCTION app.reject_change();
