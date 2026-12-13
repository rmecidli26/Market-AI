-- Special days chosen in the journal calendar (for example Valentine's Day): the journal for such a day is built
-- from the stock that will be close to expiry on that date, and its cover is designed for the occasion.
CREATE TABLE journal_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies (id),
  event_date  date NOT NULL,
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  theme       text CHECK (theme IS NULL OR theme IN ('classic', 'newyear', 'novruz', 'women', 'eid', 'nature', 'valentine', 'celebration')),
  created_by  uuid REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX journal_events_company_date_idx ON journal_events (company_id, event_date);
SELECT app.enable_tenant_rls('journal_events');
