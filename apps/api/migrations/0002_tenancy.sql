-- 0002 Tenancy: companies and branches.
CREATE TABLE companies (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code             text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  name             text NOT NULL CHECK (length(trim(name)) > 0),
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  default_currency char(3) NOT NULL DEFAULT 'AZN',
  default_locale   text NOT NULL DEFAULT 'az' CHECK (default_locale IN ('az', 'en', 'ru')),
  timezone         text NOT NULL DEFAULT 'Asia/Baku',
  settings         jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_demo          boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);
CREATE TRIGGER companies_updated_at BEFORE UPDATE ON companies
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE branches (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id),
  code       text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  name       text NOT NULL CHECK (length(trim(name)) > 0),
  address    text,
  city       text,
  latitude   numeric(9, 6) CHECK (latitude BETWEEN -90 AND 90),
  longitude  numeric(9, 6) CHECK (longitude BETWEEN -180 AND 180),
  is_public  boolean NOT NULL DEFAULT true,
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (company_id, code),
  UNIQUE (company_id, id) -- target for composite foreign keys that pin a branch to its company
);
CREATE INDEX branches_company_idx ON branches (company_id) WHERE deleted_at IS NULL;
CREATE TRIGGER branches_updated_at BEFORE UPDATE ON branches
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
