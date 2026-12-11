-- =====================================================================
-- Reference data: roles, categories, settings, normalisation helper.
-- =====================================================================

-- Text normaliser. MUST stay identical to com.marketai.common.TextNormalizer (Java)
-- and app/normalize.py (Python). Covered by tests in all three places.
CREATE OR REPLACE FUNCTION market_normalize(input TEXT) RETURNS TEXT
    LANGUAGE sql IMMUTABLE AS
$$
SELECT btrim(regexp_replace(
        regexp_replace(
                lower(translate(coalesce(input, ''),
                                'ÜüÖöÇçŞşĞğİıƏəÉéÈèÊêËëÂâÄäÀàÁáÃãÎîÏïÍíÌìÔôÓóÒòÕõÛûÚúÙùÑñ',
                                'UuOoCcSsGgIiEeEeEeEeEeAaAaAaAaAaIiIiIiIiOoOoOoOoUuUuUuNn')),
                '[''’`´]', '', 'g'),
        '[^a-z0-9]+', ' ', 'g'))
$$;

INSERT INTO roles (name, description)
VALUES ('ADMIN', 'Full access: users, boycott database, settings, approvals'),
       ('MANAGER', 'Inventory oversight, AI recommendation approval, analytics'),
       ('STAFF', 'Product and stock updates, sales recording');

-- default_elasticity = assumed price elasticity of demand (absolute value) used ONLY by the
-- transparent baseline forecaster when there is not enough history to learn it.
INSERT INTO categories (name, name_az, perishable, default_elasticity)
VALUES ('Dairy', 'Süd məhsulları', TRUE, 1.80),
       ('Bakery', 'Çörək məmulatları', TRUE, 1.30),
       ('Confectionery', 'Şirniyyat', FALSE, 1.10),
       ('Beverages', 'İçkilər', FALSE, 1.40),
       ('Meat & Poultry', 'Ət və quş əti', TRUE, 1.40),
       ('Fruit & Vegetables', 'Meyvə və tərəvəz', TRUE, 1.30),
       ('Frozen', 'Dondurulmuş məhsullar', TRUE, 1.20),
       ('Pantry', 'Ərzaq', FALSE, 0.90),
       ('Snacks', 'Qəlyanaltılar', FALSE, 1.20),
       ('Other', 'Digər', FALSE, 1.00);

INSERT INTO app_settings (setting_key, setting_value, description)
VALUES ('boycott.restricted_categories', 'BDS_PRIORITY,BDS_ORGANIC,GRASSROOTS,COMMUNITY_REPORTED',
        'Boycott categories whose VERIFIED, active entries block dynamic pricing'),
       ('boycott.block_under_review', 'true',
        'Block pricing recommendations for products whose boycott match is UNDER_REVIEW'),
       ('boycott.fuzzy_threshold', '0.88', 'Similarity (0-1) above which a non-exact brand match is sent for review'),
       ('expiry.critical_days', '2', 'Days until expiry at or below which status is CRITICAL'),
       ('expiry.soon_days', '7', 'Days until expiry at or below which status is EXPIRING_SOON'),
       ('pricing.candidate_days', '14', 'Only products expiring within this many days get recommendations'),
       ('pricing.min_discount_pct', '5', 'Smallest non-zero discount the optimiser may recommend'),
       ('pricing.max_discount_pct', '50', 'Largest discount the optimiser may recommend'),
       ('pricing.discount_step_pct', '5', 'Discount grid step evaluated by the optimiser'),
       ('pricing.cost_floor_margin_pct', '0', 'Price floor = cost x (1 + margin%). 0 = never below cost'),
       ('pricing.waste_penalty_weight', '0.25',
        'Extra penalty per unsold unit, as a fraction of unit cost, to favour lower food waste'),
       ('competitor.stale_hours', '48', 'Competitor prices older than this are STALE'),
       ('competitor.expired_days', '7', 'Competitor prices older than this are ignored'),
       ('competitor.change_alert_pct', '10', 'Notify when a competitor price changes by more than this %');
