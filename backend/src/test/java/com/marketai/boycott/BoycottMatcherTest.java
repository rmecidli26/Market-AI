package com.marketai.boycott;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.EnumSet;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class BoycottMatcherTest {
    static final EnumSet<BoycottCategory> DEFAULT_RESTRICTED = EnumSet.of(BoycottCategory.BDS_PRIORITY,
            BoycottCategory.BDS_ORGANIC, BoycottCategory.GRASSROOTS, BoycottCategory.COMMUNITY_REPORTED);

    static BoycottMatcher.Entry entry(long id, String name, BoycottCategory c, VerificationStatus s, boolean active,
                                      List<String> aliases, Map<String, RelationshipType> rels) {
        return new BoycottMatcher.Entry(id, name, c, s, active, aliases, rels, List.of());
    }

    BoycottMatcher matcher;

    @BeforeEach
    void setUp() {
        matcher = new BoycottMatcher(List.of(
                entry(1, "PepsiCo", BoycottCategory.GRASSROOTS, VerificationStatus.VERIFIED, true, List.of("Pepsi Co"),
                        Map.of("Pepsi", RelationshipType.OWNED_BRAND, "Doritos", RelationshipType.OWNED_BRAND)),
                entry(2, "Ülker", BoycottCategory.COMMUNITY_REPORTED, VerificationStatus.VERIFIED, true, List.of("Ulker"),
                        Map.of("Yıldız Holding", RelationshipType.PARENT, "Godiva", RelationshipType.OWNED_BRAND)),
                entry(3, "ETİ", BoycottCategory.UNVERIFIED, VerificationStatus.REJECTED, false, List.of("Eti"), Map.of()),
                entry(4, "Coca-Cola", BoycottCategory.BDS_ORGANIC, VerificationStatus.VERIFIED, true, List.of("Coke"),
                        Map.of("Fanta", RelationshipType.OWNED_BRAND)),
                entry(5, "Google", BoycottCategory.PRESSURE_TARGET, VerificationStatus.VERIFIED, true, List.of(), Map.of()),
                entry(6, "Starbucks", BoycottCategory.GRASSROOTS, VerificationStatus.VERIFIED, true, List.of(), Map.of()),
                entry(7, "NewBrand", BoycottCategory.BDS_PRIORITY, VerificationStatus.PENDING_REVIEW, true, List.of(), Map.of())),
                new BoycottMatcher.Policy(DEFAULT_RESTRICTED, 0.88));
    }

    BoycottStatus status(String brand, String name) {
        return matcher.evaluate(new BoycottMatcher.ProductFacts(brand, null, name, null)).status();
    }

    @Test
    void ulkerIsRestrictedButEtiIsNot() {
        assertThat(status("Ülker", "Ülker Chocolate Wafer")).isEqualTo(BoycottStatus.RESTRICTED);
        assertThat(status("ulker", "wafer")).isEqualTo(BoycottStatus.RESTRICTED);
        // ETİ was investigated and REJECTED: it must never be matched automatically.
        assertThat(status("ETİ", "ETİ Karam Biscuits")).isEqualTo(BoycottStatus.CLEAR);
    }

    @Test
    void matchesSpellingVariantsAliasesAndOwnedBrands() {
        assertThat(status("Coca-Cola", "Coca-Cola 1L")).isEqualTo(BoycottStatus.RESTRICTED);
        assertThat(status("Coca Cola", "x")).isEqualTo(BoycottStatus.RESTRICTED);
        assertThat(status("CocaCola", "x")).isEqualTo(BoycottStatus.RESTRICTED);
        assertThat(status("Coke", "x")).isEqualTo(BoycottStatus.RESTRICTED);
        var fanta = matcher.evaluate(new BoycottMatcher.ProductFacts("Fanta", null, "Fanta Orange", null));
        assertThat(fanta.status()).isEqualTo(BoycottStatus.RESTRICTED);
        assertThat(fanta.match().matchType()).isEqualTo("RELATIONSHIP");
        assertThat(status("Pepsi", "Pepsi 1L")).isEqualTo(BoycottStatus.RESTRICTED);
    }

    @Test
    void parentCompanyFieldIsUsedButParentRelationIsNotInherited() {
        assertThat(matcher.evaluate(new BoycottMatcher.ProductFacts("Godiva Belgium", "Ülker", "x", null)).status())
                .isEqualTo(BoycottStatus.RESTRICTED);
        // Yıldız Holding is Ülker's PARENT: a parent is not automatically a boycott target.
        assertThat(status("Yıldız Holding", "x")).isEqualTo(BoycottStatus.CLEAR);
    }

    @Test
    void uncertainMatchesGoToReview() {
        assertThat(status(null, "Doritos Nacho Cheese 100g")).isEqualTo(BoycottStatus.UNDER_REVIEW); // name only
        assertThat(status("Starbuks", "Cold brew")).isEqualTo(BoycottStatus.UNDER_REVIEW);              // fuzzy
        assertThat(status("NewBrand", "x")).isEqualTo(BoycottStatus.UNDER_REVIEW);                      // pending entry
    }

    @Test
    void unrestrictedCategoriesAreOnlyFlagged() {
        assertThat(status("Google", "Pixel")).isEqualTo(BoycottStatus.FLAGGED);
        assertThat(status("Kənd Süd", "Pasteurized Milk")).isEqualTo(BoycottStatus.CLEAR);
    }

    @Test
    void administratorConfigurationChangesRestriction() {
        var onlyBds = new BoycottMatcher(List.of(entry(2, "Ülker", BoycottCategory.COMMUNITY_REPORTED,
                VerificationStatus.VERIFIED, true, List.of(), Map.of())),
                new BoycottMatcher.Policy(EnumSet.of(BoycottCategory.BDS_PRIORITY), 0.88));
        assertThat(onlyBds.evaluate(new BoycottMatcher.ProductFacts("Ülker", null, "x", null)).status())
                .isEqualTo(BoycottStatus.FLAGGED);
    }

    @Test
    void verifiedBarcodePrefixMatches() {
        var m = new BoycottMatcher(List.of(new BoycottMatcher.Entry(9, "SodaStream", BoycottCategory.BDS_PRIORITY,
                VerificationStatus.VERIFIED, true, List.of(), Map.of(), List.of("7290001"))),
                new BoycottMatcher.Policy(DEFAULT_RESTRICTED, 0.88));
        var r = m.evaluate(new BoycottMatcher.ProductFacts("Unknown", null, "Sparkling maker", "7290001123456"));
        assertThat(r.status()).isEqualTo(BoycottStatus.RESTRICTED);
        assertThat(r.match().matchType()).isEqualTo("BARCODE_PREFIX");
    }

    @Test
    void similarity() {
        assertThat(BoycottMatcher.similarity("starbucks", "starbuks")).isGreaterThan(0.88);
        assertThat(BoycottMatcher.similarity("pepsi", "pepsico")).isLessThan(0.88);
    }
}
