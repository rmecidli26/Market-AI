-- =====================================================================
-- Boycott database seed - researched 2026-11-24 from the sources below.
--
-- Category meanings (mirrors the BDS movement's own taxonomy + extra levels):
--   BDS_PRIORITY       BDS "consumer boycott priority target" (official BDS list)
--   BDS_ORGANIC        Grassroots campaign NOT initiated by BDS but listed by BDS as supported
--   PRESSURE_TARGET    BDS "pressure target" (lobbying etc.; boycott where alternatives exist)
--   GRASSROOTS         Other documented consumer boycott campaigns that are NOT on the BDS list
--   COMMUNITY_REPORTED Boycott lists circulated by communities/social media; claims may be disputed
--   UNVERIFIED         Claim investigated; no reliable evidence of an organised boycott found
--
-- verification_status describes whether the LISTING by the named campaign is documented
-- in the cited source. It is not a judgement on the underlying allegations.
-- Administrators can change which categories restrict pricing (app_settings).
-- =====================================================================

INSERT INTO boycott_sources (title, url, publisher, source_type, published_date, accessed_date, notes)
VALUES ('Guide to BDS Boycott (What to boycott)', 'https://bdsmovement.net/Guide-to-BDS-Boycott',
        'BDS Movement (Palestinian BDS National Committee)', 'OFFICIAL_BDS', DATE '2024-06-12', DATE '2026-11-24',
        'Official list split into consumer priority targets, organic boycott targets, pressure targets and divestment targets. Page shows "Published 6-12-2024".'),
       ('Boycott Carrefour campaign page', 'https://www.bdsmovement.net/boycott-carrefour',
        'BDS Movement', 'OFFICIAL_BDS', NULL, DATE '2026-11-24',
        'Campaign launched by the BNC in December 2022 over the franchise agreement with Electra Consumer Products / Yenot Bitan.'),
       ('PepsiCo completes acquisition of SodaStream International Ltd.',
        'https://www.pepsico.com/newsroom/press-releases/2018/pepsico-completes-acquisition-of-sodastream-international-ltd',
        'PepsiCo', 'CORPORATE_RECORD', DATE '2018-12-05', DATE '2026-11-24',
        'Establishes SodaStream as a PepsiCo subsidiary.'),
       ('Factsheet: Starbucks and the boycott', 'https://www.cjpme.org/fs_241',
        'Canadians for Justice and Peace in the Middle East', 'INDEPENDENT_DATABASE', NULL, DATE '2026-11-24',
        'States Starbucks is not on the official BDS list; describes the consumer boycott and the dispute about its basis.'),
       ('Nestle says its sales are taking a hit due to Israel-linked boycotts',
        'https://invezz.com/news/2024/10/17/nestle-says-its-sales-are-taking-a-hit-due-to-israel-linked-boycotts/',
        'Invezz', 'NEWS_REPORT', DATE '2024-10-17', DATE '2026-11-24',
        'Reports boycott pressure linked to Nestle''s ownership of Israeli food company Osem.'),
       ('Nestle''s Israel activity brings Arab boycott threat', 'https://en.globes.co.il/en/article-1000110805',
        'Globes', 'NEWS_REPORT', NULL, DATE '2026-11-24', 'Documents Nestle''s majority stake in Osem.'),
       ('Ülker Grubuna ''Starbucks'' operasyonu', 'https://www.gazetebirlik.com/ulker-grubuna-starbucks-operasyonu',
        'Yeni Birlik', 'NEWS_REPORT', NULL, DATE '2026-11-24',
        'Social-media boycott calls against Yıldız Holding / Ülker after executives were pictured with the Starbucks CEO; the company disputed the posts and reports winning defamation cases against a boycott account.'),
       ('Superfresh hangi ülkenin, boykot mu?',
        'https://www.gazetebirlik.com/boykot/superfresh-hangi-ulkenin-boykot-mu-israil-mali-mi-israili-destekliyor-mu/903791',
        'Yeni Birlik', 'NEWS_REPORT', NULL, DATE '2026-11-24',
        'Explains that Yıldız Holding brands appear on consumer boycott lists because of the Starbucks association, not because of a direct Israel link.'),
       ('Yıldız Holding (corporate structure)', 'https://en.wikipedia.org/wiki/Yildiz_Holding', 'Wikipedia',
        'CORPORATE_RECORD', NULL, DATE '2026-11-24', 'Ülker, Godiva, McVitie''s/United Biscuits are part of pladis / Yıldız Holding.'),
       ('Eti Boykot Listesinde mi, İsrail ile Bağlantısı Var mı?',
        'https://www.gazetebirlik.com/boykot/eti-boykot-listesinde-mi-israil-ile-baglantisi-var-mi/943320',
        'Yeni Birlik', 'NEWS_REPORT', NULL, DATE '2026-11-24',
        'Reports that there is no organised boycott decision against Eti and no verified listing on an official or widespread boycott list.'),
       ('Palestine boycott list', 'https://www.ethicalconsumer.org/ethical-campaigns-boycotts/palestine-boycott-list',
        'Ethical Consumer', 'INDEPENDENT_DATABASE', NULL, DATE '2026-11-24',
        'Secondary reference that mirrors the BDS levels (priority / connected / broad).');

-- ---------------------------------------------------------------------
-- Helper: insert a boycott brand with its primary source in one statement.
-- ---------------------------------------------------------------------
CREATE TEMP TABLE seed_brands (
    brand_name     TEXT,
    parent_company TEXT,
    category       TEXT,
    status         TEXT,
    active         BOOLEAN,
    source_url     TEXT,
    reason         TEXT,
    evidence_note  TEXT
) ON COMMIT DROP;

INSERT INTO seed_brands VALUES
-- Official BDS consumer priority targets
('Chevron', NULL, 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target: extracts gas claimed by Israel in the East Mediterranean.', NULL),
('Intel', NULL, 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target: Israeli operations cited as supporting the war effort.', NULL),
('Dell', 'Dell Technologies', 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target: supplies servers and services to the Israeli military.', NULL),
('Siemens', NULL, 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target: main contractor for a planned Israel-EU undersea cable connecting settlements.', NULL),
('HP', NULL, 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target (HP Inc. and HPE): technology for Israeli government, military, prison and police systems.', NULL),
('Microsoft', NULL, 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target: Azure cloud and AI services to the Israeli military.', NULL),
('Carrefour', 'Carrefour Group', 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://www.bdsmovement.net/boycott-carrefour',
 'BDS consumer priority target: Israeli franchise with Electra Consumer Products / Yenot Bitan, settlement branch, gifts to soldiers.', NULL),
('AXA', NULL, 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target: investments in arms companies supplying Israel.', NULL),
('Reebok', NULL, 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target: sponsorship of the Israel Football Association, which includes settlement teams.', NULL),
('Disney+', 'The Walt Disney Company', 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target (Disney+ incl. Marvel content).', NULL),
('Teva', 'Teva Pharmaceutical Industries', 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target: Israeli pharmaceutical company.', NULL),
('SodaStream', 'PepsiCo', 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target: displacement of Bedouin citizens in the Naqab and treatment of Palestinian workers.', NULL),
('RE/MAX', NULL, 'BDS_PRIORITY', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS consumer priority target: markets property in Israeli settlements.', NULL),
-- Organic targets supported by BDS
('McDonald''s', NULL, 'BDS_ORGANIC', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'Grassroots boycott supported by BDS (not initiated by it): support / in-kind donations by Israeli franchise.', NULL),
('Coca-Cola', 'The Coca-Cola Company', 'BDS_ORGANIC', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'Grassroots boycott supported by BDS (not initiated by it).', NULL),
('Burger King', 'Restaurant Brands International', 'BDS_ORGANIC', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'Grassroots boycott supported by BDS (not initiated by it).', NULL),
('Papa John''s', NULL, 'BDS_ORGANIC', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'Grassroots boycott supported by BDS (not initiated by it).', NULL),
('Pizza Hut', 'Yum! Brands', 'BDS_ORGANIC', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'Grassroots boycott supported by BDS (not initiated by it).', NULL),
('Domino''s Pizza', NULL, 'BDS_ORGANIC', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'Grassroots boycott supported by BDS (not initiated by it).', NULL),
('Wix', NULL, 'BDS_ORGANIC', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'Grassroots boycott supported by BDS (not initiated by it).', NULL),
-- Pressure targets
('Google', 'Alphabet', 'PRESSURE_TARGET', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS pressure target: Project Nimbus cloud/AI contract.', NULL),
('Amazon', NULL, 'PRESSURE_TARGET', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS pressure target: Project Nimbus cloud/AI contract.', NULL),
('Booking.com', 'Booking Holdings', 'PRESSURE_TARGET', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS pressure target: listed in the UN database; offers rentals in settlements.', NULL),
('Airbnb', NULL, 'PRESSURE_TARGET', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS pressure target: listed in the UN database; offers rentals in settlements.', NULL),
('Expedia', NULL, 'PRESSURE_TARGET', 'VERIFIED', TRUE, 'https://bdsmovement.net/Guide-to-BDS-Boycott',
 'BDS pressure target: listed in the UN database; offers rentals in settlements.', NULL),
-- Grassroots campaigns that are NOT on the BDS list
('Starbucks', NULL, 'GRASSROOTS', 'VERIFIED', TRUE, 'https://www.cjpme.org/fs_241',
 'Widespread consumer boycott since October 2023. Not an official BDS target.',
 'The basis of the boycott is disputed; Starbucks states it does not fund the Israeli government or military.'),
('Nestlé', NULL, 'GRASSROOTS', 'VERIFIED', TRUE,
 'https://invezz.com/news/2024/10/17/nestle-says-its-sales-are-taking-a-hit-due-to-israel-linked-boycotts/',
 'Consumer boycott calls linked to Nestlé''s majority ownership of Israeli food company Osem. Not listed on the BDS consumer priority page.', NULL),
('PepsiCo', NULL, 'GRASSROOTS', 'VERIFIED', TRUE,
 'https://www.pepsico.com/newsroom/press-releases/2018/pepsico-completes-acquisition-of-sodastream-international-ltd',
 'Parent company of BDS priority target SodaStream (acquired Dec 2018). PepsiCo itself is not named on the BDS consumer priority page; boycott calls are grassroots.', NULL),
-- Community-reported (disputed)
('Ülker', 'Yıldız Holding / pladis', 'COMMUNITY_REPORTED', 'VERIFIED', TRUE,
 'https://www.gazetebirlik.com/ulker-grubuna-starbucks-operasyonu',
 'Included on community boycott lists because of Yıldız Holding''s corporate relationships (executives'' meeting with the Starbucks CEO). Not a BDS target.',
 'Disputed: the company rejects the claims and reports winning defamation cases. Ülker is a Turkish brand, not Israeli-owned.'),
-- Investigated, no reliable evidence
('ETİ', 'Eti Gıda', 'UNVERIFIED', 'REJECTED', FALSE,
 'https://www.gazetebirlik.com/boykot/eti-boykot-listesinde-mi-israil-ile-baglantisi-var-mi/943320',
 'Investigated: no organised boycott call and no listing on an official or widespread boycott list was found.',
 'Social-media claims only. Kept as a REJECTED record so it is not re-imported as a match.');

INSERT INTO boycott_brands (brand_name, normalized_name, parent_company, category, reason, evidence_note,
                            primary_source_id, verification_status, active, origin, date_verified)
SELECT s.brand_name, market_normalize(s.brand_name), s.parent_company, s.category, s.reason, s.evidence_note,
       src.id, s.status, s.active, 'SEED', DATE '2026-11-24'
FROM seed_brands s
         JOIN boycott_sources src ON src.url = s.source_url;

INSERT INTO boycott_brand_sources (boycott_brand_id, source_id)
SELECT id, primary_source_id FROM boycott_brands WHERE primary_source_id IS NOT NULL;

-- Extra supporting sources
INSERT INTO boycott_brand_sources (boycott_brand_id, source_id)
SELECT b.id, s.id FROM boycott_brands b, boycott_sources s
WHERE (b.normalized_name = 'nestle' AND s.url = 'https://en.globes.co.il/en/article-1000110805')
   OR (b.normalized_name = 'ulker' AND s.url LIKE 'https://www.gazetebirlik.com/boykot/superfresh%')
   OR (b.normalized_name = 'ulker' AND s.url = 'https://en.wikipedia.org/wiki/Yildiz_Holding')
   OR (b.normalized_name = 'sodastream' AND s.url LIKE 'https://www.pepsico.com/%')
   OR (b.category IN ('BDS_PRIORITY', 'BDS_ORGANIC') AND s.url = 'https://www.ethicalconsumer.org/ethical-campaigns-boycotts/palestine-boycott-list');

-- ---------- Alternative names ----------
CREATE TEMP TABLE seed_aliases (brand TEXT, alias TEXT) ON COMMIT DROP;
INSERT INTO seed_aliases VALUES
('Coca-Cola', 'Coca Cola'), ('Coca-Cola', 'Coke'), ('Coca-Cola', 'Koka-Kola'),
('McDonald''s', 'McDonalds'), ('Burger King', 'BK'),
('HP', 'Hewlett-Packard'), ('HP', 'HP Inc'), ('HP', 'Hewlett Packard Enterprise'), ('HP', 'HPE'),
('Ülker', 'Ulker'), ('Nestlé', 'Nestle'), ('PepsiCo', 'Pepsi Co'),
('Starbucks', 'Starbucks Coffee'), ('Carrefour', 'Carrefour Express'), ('Carrefour', 'Carrefour Market'),
('Disney+', 'Disney Plus'), ('Teva', 'Teva Pharmaceuticals'), ('Domino''s Pizza', 'Dominos'),
('Booking.com', 'Booking Holdings'), ('RE/MAX', 'Remax'), ('Chevron', 'Chevron Corporation'),
('ETİ', 'Eti'), ('ETİ', 'Eti Gida');

INSERT INTO boycott_brand_aliases (boycott_brand_id, alias, normalized_alias)
SELECT b.id, a.alias, market_normalize(a.alias)
FROM seed_aliases a JOIN boycott_brands b ON b.normalized_name = market_normalize(a.brand)
ON CONFLICT DO NOTHING;

-- ---------- Corporate relationships (owned brands / parents / subsidiaries) ----------
CREATE TEMP TABLE seed_rels (brand TEXT, related TEXT, rel_type TEXT, source_url TEXT) ON COMMIT DROP;
INSERT INTO seed_rels VALUES
('Chevron', 'Caltex', 'OWNED_BRAND', 'https://bdsmovement.net/Guide-to-BDS-Boycott'),
('Chevron', 'Texaco', 'OWNED_BRAND', 'https://bdsmovement.net/Guide-to-BDS-Boycott'),
('Dell', 'Alienware', 'OWNED_BRAND', NULL),
('Microsoft', 'Xbox', 'OWNED_BRAND', NULL),
('Disney+', 'Marvel', 'OWNED_BRAND', 'https://bdsmovement.net/Guide-to-BDS-Boycott'),
('SodaStream', 'PepsiCo', 'PARENT', 'https://www.pepsico.com/newsroom/press-releases/2018/pepsico-completes-acquisition-of-sodastream-international-ltd'),
('Carrefour', 'Carrefour Israel', 'FRANCHISEE', 'https://www.bdsmovement.net/boycott-carrefour'),
('Carrefour', 'Electra Consumer Products', 'FRANCHISEE', 'https://www.bdsmovement.net/boycott-carrefour'),
('Carrefour', 'Yenot Bitan', 'FRANCHISEE', 'https://www.bdsmovement.net/boycott-carrefour'),
('Coca-Cola', 'Fanta', 'OWNED_BRAND', NULL),
('Coca-Cola', 'Sprite', 'OWNED_BRAND', NULL),
('Coca-Cola', 'Cappy', 'OWNED_BRAND', NULL),
('Coca-Cola', 'Fuse Tea', 'OWNED_BRAND', NULL),
('Coca-Cola', 'Powerade', 'OWNED_BRAND', NULL),
('Coca-Cola', 'BonAqua', 'OWNED_BRAND', NULL),
('Nestlé', 'Osem', 'SUBSIDIARY', 'https://en.globes.co.il/en/article-1000110805'),
('Nestlé', 'KitKat', 'OWNED_BRAND', NULL),
('Nestlé', 'Nescafé', 'OWNED_BRAND', NULL),
('Nestlé', 'Nesquik', 'OWNED_BRAND', NULL),
('Nestlé', 'Maggi', 'OWNED_BRAND', NULL),
('Nestlé', 'Milo', 'OWNED_BRAND', NULL),
('Nestlé', 'Nestlé Pure Life', 'OWNED_BRAND', NULL),
('PepsiCo', 'Pepsi', 'OWNED_BRAND', NULL),
('PepsiCo', 'Mirinda', 'OWNED_BRAND', NULL),
('PepsiCo', '7UP', 'OWNED_BRAND', NULL),
('PepsiCo', 'Lay''s', 'OWNED_BRAND', NULL),
('PepsiCo', 'Doritos', 'OWNED_BRAND', NULL),
('PepsiCo', 'Cheetos', 'OWNED_BRAND', NULL),
('PepsiCo', 'Ruffles', 'OWNED_BRAND', NULL),
('PepsiCo', 'Quaker', 'OWNED_BRAND', NULL),
('PepsiCo', 'Yedigün', 'OWNED_BRAND', NULL),
('PepsiCo', 'SodaStream', 'SUBSIDIARY', 'https://www.pepsico.com/newsroom/press-releases/2018/pepsico-completes-acquisition-of-sodastream-international-ltd'),
('Ülker', 'Yıldız Holding', 'PARENT', 'https://en.wikipedia.org/wiki/Yildiz_Holding'),
('Ülker', 'pladis', 'PARENT', 'https://en.wikipedia.org/wiki/Yildiz_Holding'),
('Ülker', 'Godiva', 'OWNED_BRAND', 'https://en.wikipedia.org/wiki/Yildiz_Holding'),
('Ülker', 'McVitie''s', 'OWNED_BRAND', 'https://en.wikipedia.org/wiki/Yildiz_Holding'),
('Ülker', 'Biskrem', 'OWNED_BRAND', NULL),
('Ülker', 'Halley', 'OWNED_BRAND', NULL),
('Ülker', 'Albeni', 'OWNED_BRAND', NULL),
('Ülker', 'Superfresh', 'OWNED_BRAND', 'https://www.gazetebirlik.com/boykot/superfresh-hangi-ulkenin-boykot-mu-israil-mali-mi-israili-destekliyor-mu/903791');

INSERT INTO boycott_brand_relationships (boycott_brand_id, related_name, normalized_related, relationship_type, source_id)
SELECT b.id, r.related, market_normalize(r.related), r.rel_type, s.id
FROM seed_rels r
         JOIN boycott_brands b ON b.normalized_name = market_normalize(r.brand)
         LEFT JOIN boycott_sources s ON s.url = r.source_url;
