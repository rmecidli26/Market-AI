-- 0011 Operations: campaigns, transfers, approvals, security alerts, notifications, imports, settings.
CREATE TABLE discount_campaigns (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies (id),
  group_id    uuid NOT NULL REFERENCES product_groups (id),
  name        text NOT NULL,
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'active', 'ended', 'rejected')),
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  created_by  uuid REFERENCES users (id),
  approved_by uuid REFERENCES users (id),
  approved_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE TABLE campaign_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies (id),
  campaign_id uuid NOT NULL REFERENCES discount_campaigns (id),
  proposal_id uuid NOT NULL REFERENCES discount_proposals (id),
  batch_id    uuid NOT NULL REFERENCES product_batches (id),
  price       bigint NOT NULL CHECK (price >= 0),
  ends_at     timestamptz NOT NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'ended', 'removed')),
  UNIQUE (campaign_id, batch_id)
);

CREATE TABLE stock_transfer_requests (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL REFERENCES companies (id),
  from_branch_id   uuid NOT NULL,
  to_branch_id     uuid NOT NULL,
  batch_id         uuid NOT NULL REFERENCES product_batches (id),
  variant_id       uuid NOT NULL REFERENCES product_variants (id),
  quantity         integer NOT NULL CHECK (quantity > 0),
  received_qty     integer CHECK (received_qty >= 0),
  transport_cost   bigint NOT NULL DEFAULT 0,
  expected_gain    bigint,
  reason           text,
  source           text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai')),
  status           text NOT NULL DEFAULT 'proposed'
                     CHECK (status IN ('proposed', 'approved', 'in_transit', 'received', 'rejected', 'cancelled')),
  requested_by     uuid REFERENCES users (id),
  approved_by      uuid REFERENCES users (id),
  received_by      uuid REFERENCES users (id),
  received_batch_id uuid REFERENCES product_batches (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, from_branch_id) REFERENCES branches (company_id, id),
  FOREIGN KEY (company_id, to_branch_id) REFERENCES branches (company_id, id),
  CHECK (from_branch_id <> to_branch_id)
);
CREATE TRIGGER stock_transfer_requests_updated_at BEFORE UPDATE ON stock_transfer_requests FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- One inbox for everything that needs a decision. Subject = what is being decided.
CREATE TABLE approval_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid NOT NULL REFERENCES companies (id),
  branch_id     uuid,
  kind          text NOT NULL CHECK (kind IN ('stock_removal', 'discount', 'campaign', 'transfer', 'below_cost_price')),
  subject_id    text,
  payload       jsonb NOT NULL,
  risk_score    integer CHECK (risk_score BETWEEN 0 AND 100),
  risk_factors  jsonb,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by  uuid REFERENCES users (id),
  decided_by    uuid REFERENCES users (id),
  decided_at    timestamptz,
  decision_note text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, branch_id) REFERENCES branches (company_id, id),
  CHECK (decided_by IS NULL OR decided_by IS DISTINCT FROM requested_by)
);
CREATE INDEX approval_requests_pending_idx ON approval_requests (company_id, status, created_at DESC);

CREATE TABLE security_alerts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies (id),
  branch_id   uuid,
  user_id     uuid REFERENCES users (id),
  kind        text NOT NULL,
  severity    text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  title       text NOT NULL,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb,
  approval_id uuid REFERENCES approval_requests (id),
  state       text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'acknowledged', 'closed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, branch_id) REFERENCES branches (company_id, id)
);
CREATE INDEX security_alerts_company_idx ON security_alerts (company_id, state, created_at DESC);

CREATE TABLE notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies (id),
  user_id     uuid NOT NULL REFERENCES users (id),
  kind        text NOT NULL,
  title       text NOT NULL,
  body        text,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE email_outbox (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid REFERENCES companies (id),
  to_address  citext NOT NULL,
  subject     text NOT NULL,
  body        text NOT NULL,
  status      text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'logged_only')),
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);

CREATE TABLE import_jobs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies (id),
  file_name   text NOT NULL,
  format      text NOT NULL CHECK (format IN ('xlsx', 'csv', 'sql')),
  status      text NOT NULL CHECK (status IN ('previewed', 'committed', 'failed')),
  summary     jsonb NOT NULL,
  errors      jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by  uuid REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz
);

CREATE TABLE company_settings (
  company_id             uuid PRIMARY KEY REFERENCES companies (id),
  hq_alert_emails        text[] NOT NULL DEFAULT '{}',
  removal_hold_score     integer NOT NULL DEFAULT 50 CHECK (removal_hold_score BETWEEN 1 AND 100),
  removal_hard_pct       integer NOT NULL DEFAULT 50 CHECK (removal_hard_pct BETWEEN 1 AND 100),
  removal_hard_value     bigint NOT NULL DEFAULT 50000 CHECK (removal_hard_value > 0),
  default_theme          text NOT NULL DEFAULT 'navy-teal',
  updated_at             timestamptz NOT NULL DEFAULT now()
);

SELECT app.enable_tenant_rls('discount_campaigns');
SELECT app.enable_tenant_rls('campaign_items');
SELECT app.enable_tenant_rls('stock_transfer_requests');
SELECT app.enable_tenant_rls('approval_requests');
SELECT app.enable_tenant_rls('security_alerts');
SELECT app.enable_tenant_rls('notifications');
SELECT app.enable_tenant_rls('import_jobs');
SELECT app.enable_tenant_rls('company_settings');
ALTER TABLE email_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY email_outbox_access ON email_outbox
  USING (app.is_platform_admin() OR company_id = app.current_company_id())
  WITH CHECK (app.is_platform_admin() OR company_id = app.current_company_id());
