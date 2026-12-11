-- 0004 Audit log: append-only, hash-chained per company.
CREATE TABLE audit_logs (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id    uuid REFERENCES companies (id),
  branch_id     uuid,
  actor_user_id uuid REFERENCES users (id),
  action        text NOT NULL CHECK (action ~ '^[a-z_]+\.[a-z_]+$'),
  entity_type   text NOT NULL,
  entity_id     text,
  ip            inet,
  user_agent    text,
  before        jsonb,
  after         jsonb,
  metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  prev_hash     bytea,
  hash          bytea NOT NULL,
  FOREIGN KEY (company_id, branch_id) REFERENCES branches (company_id, id)
);
CREATE INDEX audit_logs_company_created_idx ON audit_logs (company_id, created_at DESC);
CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_user_id, created_at DESC);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id);

-- Canonical text of a row, used for the hash. Epoch avoids TimeZone-dependent formatting.
CREATE FUNCTION app.audit_row_text(a audit_logs) RETURNS text
  LANGUAGE sql IMMUTABLE AS
$$
  SELECT concat_ws('|', a.id, a.company_id, a.branch_id, a.actor_user_id, a.action, a.entity_type,
                   a.entity_id, host(a.ip), a.user_agent, a.before::text, a.after::text,
                   a.metadata::text, extract(epoch FROM a.created_at)::text)
$$;

CREATE FUNCTION app.audit_chain() RETURNS trigger
  LANGUAGE plpgsql AS
$$
BEGIN
  -- Serialise writers per company so the chain has no forks.
  PERFORM pg_advisory_xact_lock(hashtextextended('audit:' || coalesce(NEW.company_id::text, 'platform'), 0));
  SELECT hash INTO NEW.prev_hash FROM audit_logs
   WHERE company_id IS NOT DISTINCT FROM NEW.company_id
   ORDER BY id DESC LIMIT 1;
  NEW.hash := sha256(coalesce(NEW.prev_hash, ''::bytea) || convert_to(app.audit_row_text(NEW), 'UTF8'));
  RETURN NEW;
END
$$;
CREATE TRIGGER audit_logs_chain BEFORE INSERT ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION app.audit_chain();

CREATE FUNCTION app.reject_change() RETURNS trigger
  LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501'; END $$;
CREATE TRIGGER audit_logs_no_update_delete BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- Recomputes the chain for one company; returns the first broken row id, or NULL if intact.
CREATE FUNCTION app.verify_audit_chain(p_company uuid) RETURNS bigint
  LANGUAGE plpgsql STABLE AS
$$
DECLARE r audit_logs; expected_prev bytea := NULL;
BEGIN
  FOR r IN SELECT * FROM audit_logs WHERE company_id IS NOT DISTINCT FROM p_company ORDER BY id LOOP
    IF r.prev_hash IS DISTINCT FROM expected_prev
       OR r.hash <> sha256(coalesce(r.prev_hash, ''::bytea) || convert_to(app.audit_row_text(r), 'UTF8')) THEN
      RETURN r.id;
    END IF;
    expected_prev := r.hash;
  END LOOP;
  RETURN NULL;
END
$$;
