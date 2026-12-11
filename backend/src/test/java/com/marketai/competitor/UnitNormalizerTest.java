package com.marketai.competitor;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;

class UnitNormalizerTest {
    @Test
    void comparesEquivalentPackages() {
        assertThat(UnitNormalizer.unitPrice(new BigDecimal("1.00"), new BigDecimal("500"), "G")).hasValueSatisfying(
                v -> assertThat(v).isEqualByComparingTo("2.00"));
        assertThat(UnitNormalizer.unitPrice(new BigDecimal("2.40"), new BigDecimal("1.5"), "L")).hasValueSatisfying(
                v -> assertThat(v).isEqualByComparingTo("1.60"));
        assertThat(UnitNormalizer.comparable("ML", "L")).isTrue();
        assertThat(UnitNormalizer.comparable("G", "L")).isFalse();
        assertThat(UnitNormalizer.quantityInBase(BigDecimal.ZERO, "KG")).isEmpty();
    }
}
