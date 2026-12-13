-- Market names without the "DEMO" labels, so the console shows plain business names.
-- Only rows the demo loader created are touched; the is_demo flag itself stays (it guards the dev scripts).
SELECT set_config('app.platform_admin', 'on', true);

UPDATE companies SET name = 'Market AI' WHERE is_demo AND name LIKE 'DEMO%';
UPDATE branches SET name = regexp_replace(name, '^DEMO\s+', ''), address = replace(address, ' (demo ünvan)', '')
 WHERE name LIKE 'DEMO %' OR address LIKE '%(demo ünvan)';
UPDATE products SET name = regexp_replace(name, '^DEMO\s+', '') WHERE name LIKE 'DEMO %';
UPDATE product_variants SET full_name = regexp_replace(full_name, '^DEMO\s+', '') WHERE full_name LIKE 'DEMO %';
UPDATE users SET full_name = regexp_replace(full_name, '^DEMO\s+', '') WHERE full_name LIKE 'DEMO %';
