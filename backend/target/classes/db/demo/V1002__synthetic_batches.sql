-- SYNTHETIC demo: opening inventory batches for the demo products (+ a second, later batch for a few of them,
-- so the batch-aware expiry logic can be seen). Not real stock.
INSERT INTO inventory_batches (product_id, batch_code, quantity_initial, quantity_remaining, expiration_date, purchase_date,
                               unit_cost, supplier_id, reference)
SELECT p.id, 'OPEN-' || p.id, i.quantity, i.quantity, p.expiration_date, CURRENT_DATE - 3, p.cost_price, p.supplier_id, 'DEMO'
FROM products p JOIN inventory i ON i.product_id = p.id
WHERE i.quantity > 0 AND NOT EXISTS (SELECT 1 FROM inventory_batches b WHERE b.product_id = p.id);

-- expired croissant: a fresh batch also arrived -> product is NOT fully expired, only the old batch is
WITH x AS (SELECT id FROM products WHERE barcode IN ('2000000000097', '2000000000011', '2000000000189'))
INSERT INTO inventory_batches (product_id, batch_code, quantity_initial, quantity_remaining, expiration_date, purchase_date,
                               unit_cost, reference)
SELECT p.id, 'DEMO-B2-' || p.id, 20, 20, CURRENT_DATE + 9, CURRENT_DATE - 1, p.cost_price, 'DEMO'
FROM products p JOIN x ON x.id = p.id;
UPDATE inventory i SET quantity = s.q FROM (SELECT product_id, sum(quantity_remaining) q FROM inventory_batches GROUP BY 1) s
WHERE s.product_id = i.product_id;
-- the product's shelf expiry = nearest batch that can still be sold
UPDATE products p SET expiration_date = v.e
FROM (SELECT product_id, min(expiration_date) e FROM inventory_batches
      WHERE quantity_remaining > 0 AND expiration_date >= CURRENT_DATE GROUP BY 1) v
WHERE v.product_id = p.id;
