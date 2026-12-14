-- 0022 Markup on newly received, long-dated products (page "Qiymət artımı").
--   markup_pct      the percentage added on top of the product's cost price
--   markup_min_days a product is only eligible while EVERY sellable batch of it still has more than this many
--                   days to expiry (default 60: nothing with 1-2 months left gets a higher price)
ALTER TABLE company_settings
  ADD COLUMN markup_pct numeric(5,2) NOT NULL DEFAULT 20 CHECK (markup_pct BETWEEN 0 AND 300),
  ADD COLUMN markup_min_days integer NOT NULL DEFAULT 60 CHECK (markup_min_days BETWEEN 7 AND 365);
