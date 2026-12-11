-- 0003 Access: permissions, roles, users, per-user grants.
CREATE TABLE permissions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE CHECK (code ~ '^[a-z_]+\.[a-z_]+$'),
  module      text NOT NULL,
  description text NOT NULL
);

-- company_id NULL = system role shared by all companies (the four built-in roles).
CREATE TABLE roles (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES companies (id),
  code       text NOT NULL CHECK (code ~ '^[a-z_]+$'),
  name       text NOT NULL,
  scope      text NOT NULL CHECK (scope IN ('platform', 'company', 'branch')),
  is_system  boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (company_id, code),
  CHECK (NOT is_system OR company_id IS NULL)
);
CREATE TRIGGER roles_updated_at BEFORE UPDATE ON roles
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE role_permissions (
  role_id       uuid NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permissions (id),
  PRIMARY KEY (role_id, permission_id)
);

CREATE SEQUENCE account_code_seq START 100001;

CREATE TABLE users (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_code       text NOT NULL UNIQUE DEFAULT ('MA-' || nextval('account_code_seq')::text),
  company_id         uuid REFERENCES companies (id),
  branch_id          uuid,
  role_id            uuid NOT NULL REFERENCES roles (id),
  full_name          text NOT NULL CHECK (length(trim(full_name)) > 0),
  email              citext NOT NULL UNIQUE CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  password_hash      text, -- Argon2id, set in Phase 3; NULL until the user sets a password
  status             text NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'active', 'locked', 'disabled')),
  failed_login_count integer NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until       timestamptz,
  last_login_at      timestamptz,
  preferred_locale   text CHECK (preferred_locale IN ('az', 'en', 'ru')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz,
  -- A branch can only be assigned together with its own company.
  FOREIGN KEY (company_id, branch_id) REFERENCES branches (company_id, id),
  CHECK (branch_id IS NULL OR company_id IS NOT NULL)
);
CREATE INDEX users_company_idx ON users (company_id) WHERE deleted_at IS NULL;
CREATE INDEX users_branch_idx ON users (branch_id) WHERE deleted_at IS NULL;
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- The role's scope must match how the user is attached:
-- platform roles have no company, company roles have a company, branch roles have a branch.
CREATE FUNCTION app.check_user_role_scope() RETURNS trigger
  LANGUAGE plpgsql AS
$$
DECLARE r_scope text; r_company uuid;
BEGIN
  SELECT scope, company_id INTO r_scope, r_company FROM roles WHERE id = NEW.role_id;
  IF r_company IS NOT NULL AND r_company IS DISTINCT FROM NEW.company_id THEN
    RAISE EXCEPTION 'role % belongs to another company', NEW.role_id USING ERRCODE = '23514';
  END IF;
  IF r_scope = 'platform' AND NEW.company_id IS NOT NULL THEN
    RAISE EXCEPTION 'platform role cannot be attached to a company' USING ERRCODE = '23514';
  ELSIF r_scope = 'company' AND (NEW.company_id IS NULL OR NEW.branch_id IS NOT NULL) THEN
    RAISE EXCEPTION 'company role needs a company and no branch' USING ERRCODE = '23514';
  ELSIF r_scope = 'branch' AND NEW.branch_id IS NULL THEN
    RAISE EXCEPTION 'branch role needs a branch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER users_role_scope BEFORE INSERT OR UPDATE OF role_id, company_id, branch_id ON users
  FOR EACH ROW EXECUTE FUNCTION app.check_user_role_scope();

-- Per-account grants or denials on top of the role, optionally limited to one branch.
CREATE TABLE user_permissions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users (id),
  company_id    uuid NOT NULL REFERENCES companies (id),
  permission_id uuid NOT NULL REFERENCES permissions (id),
  branch_id     uuid,
  effect        text NOT NULL CHECK (effect IN ('grant', 'deny')),
  granted_by    uuid REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, branch_id) REFERENCES branches (company_id, id),
  UNIQUE NULLS NOT DISTINCT (user_id, permission_id, branch_id)
);
