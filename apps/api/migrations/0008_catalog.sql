-- 0008 Catalog: brands, categories, product groups, products, variants, barcodes, suppliers.
CREATE TABLE brands (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id),
  name       text NOT NULL CHECK (length(trim(name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);

CREATE TABLE categories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id),
  parent_id  uuid REFERENCES categories (id),
  name       text NOT NULL,
  max_discount_pct numeric(5,2) NOT NULL DEFAULT 50 CHECK (max_discount_pct BETWEEN 0 AND 90),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (company_id, parent_id, name)
);

CREATE TABLE suppliers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id),
  name       text NOT NULL,
  phone      text,
  email      citext,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);

CREATE TABLE product_groups (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies (id),
  brand_id    uuid REFERENCES brands (id),
  code        text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,39}$'),
  name        text NOT NULL,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  UNIQUE (company_id, code)
);
CREATE TRIGGER product_groups_updated_at BEFORE UPDATE ON product_groups FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE products (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies (id),
  group_id    uuid NOT NULL REFERENCES product_groups (id),
  brand_id    uuid REFERENCES brands (id),
  category_id uuid REFERENCES categories (id),
  name        text NOT NULL,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  UNIQUE (company_id, group_id, name)
);
CREATE TRIGGER products_updated_at BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- The sellable unit. Money is integer qapik (1 AZN = 100 qapik).
CREATE TABLE product_variants (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id           uuid NOT NULL REFERENCES companies (id),
  product_id           uuid NOT NULL REFERENCES products (id),
  sku                  text NOT NULL,
  full_name            text NOT NULL,
  variant              text,
  size_value           numeric(12,3),
  size_unit            text CHECK (size_unit IN ('ml', 'l', 'g', 'kg', 'pcs')),
  purchase_price       bigint NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  cost_price           bigint NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  selling_price        bigint NOT NULL CHECK (selling_price >= 0),
  shelf_life_days      integer CHECK (shelf_life_days > 0),
  image_url            text,
  status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'discontinued')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  deleted_at           timestamptz,
  UNIQUE (company_id, sku)
);
CREATE INDEX product_variants_product_idx ON product_variants (product_id);
CREATE INDEX product_variants_name_idx ON product_variants (company_id, lower(full_name));
CREATE TRIGGER product_variants_updated_at BEFORE UPDATE ON product_variants FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE product_barcodes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id),
  variant_id uuid NOT NULL REFERENCES product_variants (id),
  barcode    text NOT NULL CHECK (barcode ~ '^[0-9A-Za-z-]{4,32}$'),
  kind       text NOT NULL DEFAULT 'ean13' CHECK (kind IN ('ean13', 'ean8', 'upc', 'internal')),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, barcode)
);
CREATE UNIQUE INDEX product_barcodes_one_primary ON product_barcodes (variant_id) WHERE is_primary;

SELECT app.enable_tenant_rls('brands');
SELECT app.enable_tenant_rls('categories');
SELECT app.enable_tenant_rls('suppliers');
SELECT app.enable_tenant_rls('product_groups');
SELECT app.enable_tenant_rls('products');
SELECT app.enable_tenant_rls('product_variants');
SELECT app.enable_tenant_rls('product_barcodes');
