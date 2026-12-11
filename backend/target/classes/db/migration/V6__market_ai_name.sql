-- The product name stays "Market AI": rename the store name seeded by V5 (only if it was never changed).
UPDATE app_settings SET setting_value = 'Market AI', updated_at = now()
WHERE setting_key = 'general.store_name' AND setting_value = 'FreshMart';
