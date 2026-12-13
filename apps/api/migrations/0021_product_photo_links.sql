-- Real product photos as web links (no files are stored in the database).
-- Only products that have no photo yet are touched, and only when the name clearly matches the exact brand and product.
-- Source: Open Food Facts (openfoodfacts.org), photos by its contributors, licence CC BY-SA 3.0.
SELECT set_config('app.platform_admin', 'on', true);

UPDATE product_variants SET image_url = 'https://images.openfoodfacts.org/images/products/544/900/013/3724/front_en.54.400.jpg'
 WHERE image_url IS NULL AND full_name ~* 'coca[- ]?cola.*zero|zero.*coca[- ]?cola';

UPDATE product_variants SET image_url = 'https://images.openfoodfacts.org/images/products/544/900/000/0996/front_en.1129.400.jpg'
 WHERE image_url IS NULL AND full_name ~* 'coca[- ]?cola' AND full_name !~* 'zero' AND full_name ~* '(banka|\mcan\M)';

UPDATE product_variants SET image_url = 'https://images.openfoodfacts.org/images/products/807/680/954/0513/front_it.28.400.jpg'
 WHERE image_url IS NULL AND full_name ~* 'barilla.*fusilli';

UPDATE product_variants SET image_url = 'https://images.openfoodfacts.org/images/products/871/039/852/5918/front_en.54.400.jpg'
 WHERE image_url IS NULL AND full_name ~* 'lay.?s.*paprika';

UPDATE product_variants SET image_url = 'https://images.openfoodfacts.org/images/products/590/025/906/8002/front_en.34.400.jpg'
 WHERE image_url IS NULL AND full_name ~* 'cheetos';
