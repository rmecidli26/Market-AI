-- 0009 Inventory: batches, branch settings, append-only stock ledger.
CREATE TABLE product_batches (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        uuid NOT NULL REFERENCES companies (id),
  branch_id         uuid NOT NULL,
  variant_id        uuid NOT NULL REFERENCES product_variants (id),
  supplier_id       uuid REFERENCES suppliers (id),
  lot_number        text NOT NULL,
  serial_number     text,
  manufactured_on   date,
  expires_on        date NOT NULL,
  received_at       timestamptz NOT NULL DEFAULT now(),
  purchase_price    bigint NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  quantity_received integer NOT NULL CHECK (quantity_received >= 0),
  quantity_on_hand  integer NOT NULL CHECK (quantity_on_hand >= 0),
  status            text NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active', 'discounted', 'blocked', 'expired', 'depleted', 'written_off')),
  blocked_reason    text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, branch_id) REFERENCES branches (company_id, id),
  CHECK (manufactured_on IS NULL OR manufactured_on <= expires_on),
  UNIQUE (branch_id, variant_id, lot_number, expires_on)
);
CREATE INDEX product_batches_expiry_idx ON product_batches (branch_id, expires_on) WHERE quantity_on_hand > 0;
CREATE INDEX product_batches_variant_idx ON product_batches (variant_id, branch_id, expires_on);
CREATE TRIGGER product_batches_updated_at BEFORE UPDATE ON product_batches FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE branch_inventory (
  company_id      uuid NOT NULL REFERENCES companies (id),
  branch_id       uuid NOT NULL,
  variant_id      uuid NOT NULL REFERENCES product_variants (id),
  min_stock       integer NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  shelf_location  text,
  local_price     bigint CHECK (local_price >= 0),
  listed_online   boolean NOT NULL DEFAULT true,
  PRIMARY KEY (branch_id, variant_id),
  FOREIGN KEY (company_id, branch_id) REFERENCES branches (company_id, id)
);

CREATE TABLE stock_movements (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id      uuid NOT NULL REFERENCES companies (id),
  branch_id       uuid NOT NULL,
  batch_id        uuid NOT NULL REFERENCES product_batches (id),
  variant_id      uuid NOT NULL REFERENCES product_variants (id),
  movement_type   text NOT NULL CHECK (movement_type IN ('receipt', 'sale', 'return', 'adjustment', 'write_off',
                                                         'removal', 'transfer_out', 'transfer_in', 'reversal', 'expiry_block')),
  quantity        integer NOT NULL CHECK (quantity <> 0 OR movement_type = 'expiry_block'),
  quantity_before integer NOT NULL,
  quantity_after  integer NOT NULL CHECK (quantity_after >= 0),
  reason_code     text,
  note            text,
  actor_user_id   uuid REFERENCES users (id),
  approval_id     uuid,
  transfer_id     uuid,
  reverses_id     bigint REFERENCES stock_movements (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, branch_id) REFERENCES branches (company_id, id),
  CHECK (quantity_after = quantity_before + quantity)
);
CREATE INDEX stock_movements_batch_idx ON stock_movements (batch_id, created_at DESC);
CREATE INDEX stock_movements_branch_idx ON stock_movements (branch_id, created_at DESC);
CREATE INDEX stock_movements_actor_idx ON stock_movements (actor_user_id, created_at DESC);
CREATE TRIGGER stock_movements_no_update_delete BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER stock_movements_no_truncate BEFORE TRUNCATE ON stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- Batches that may be sold or offered: never expired, blocked, depleted or written off.
CREATE VIEW sellable_batches WITH (security_invoker = true) AS
  SELECT * FROM product_batches
   WHERE expires_on > (now() AT TIME ZONE 'Asia/Baku')::date
     AND status IN ('active', 'discounted')
     AND quantity_on_hand > 0;

SELECT app.enable_tenant_rls('product_batches');
SELECT app.enable_tenant_rls('branch_inventory');
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY stock_movements_read ON stock_movements FOR SELECT
  USING (app.is_platform_admin() OR company_id = app.current_company_id());
CREATE POLICY stock_movements_insert ON stock_movements FOR INSERT
  WITH CHECK (app.is_platform_admin() OR company_id = app.current_company_id());
