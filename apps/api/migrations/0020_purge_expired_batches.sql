-- 0020 Admin purge of expired batches.
-- The stock ledger stays append-only (no UPDATE, no TRUNCATE, no DELETE) with ONE narrow exception: rows of a
-- batch may be deleted while the purge transaction has set app.purging_batches = 'on'. Only the purge service
-- method does that, after checking permissions, and it writes an audit record that keeps a summary.
CREATE FUNCTION app.reject_stock_movement_change() RETURNS trigger
  LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.purging_batches', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501';
END
$$;

DROP TRIGGER stock_movements_no_update_delete ON stock_movements;
CREATE TRIGGER stock_movements_no_update_delete BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION app.reject_stock_movement_change();

CREATE POLICY stock_movements_purge ON stock_movements FOR DELETE
  USING (company_id = app.current_company_id() AND current_setting('app.purging_batches', true) = 'on');
