-- 0013 Light "cream" themes from the 2026-12-11 dashboard mockups (Navy Gold, Forest Cream, Teal Cream).
-- Navy Gold becomes the default. Users still on the old default (navy-teal) move to it; anyone who
-- picked another theme keeps it.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_theme_check;
ALTER TABLE users ADD CONSTRAINT users_theme_check
  CHECK (theme IN ('navy-gold', 'forest-cream', 'teal-cream',
                   'navy-teal', 'forest-green', 'slate-blue', 'graphite-sage', 'plum-lavender',
                   'midnight-cyan', 'olive-sand', 'burgundy-rose', 'petrol-mint', 'charcoal-cobalt'));
ALTER TABLE users ALTER COLUMN theme SET DEFAULT 'navy-gold';
UPDATE users SET theme = 'navy-gold' WHERE theme = 'navy-teal';

ALTER TABLE company_settings ALTER COLUMN default_theme SET DEFAULT 'navy-gold';
UPDATE company_settings SET default_theme = 'navy-gold' WHERE default_theme = 'navy-teal';
