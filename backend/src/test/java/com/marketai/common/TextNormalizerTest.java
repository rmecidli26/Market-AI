package com.marketai.common;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** Same expectations as tests/test_normalize.py and the SQL market_normalize() function. */
class TextNormalizerTest {
    @Test
    void normalisesAzerbaijaniTurkishAndPunctuation() {
        assertThat(TextNormalizer.normalize("Ülker Çikolatalı")).isEqualTo("ulker cikolatali");
        assertThat(TextNormalizer.normalize("McDonald's")).isEqualTo("mcdonalds");
        assertThat(TextNormalizer.normalize("Coca-Cola")).isEqualTo("coca cola");
        assertThat(TextNormalizer.normalize("RE/MAX")).isEqualTo("re max");
        assertThat(TextNormalizer.normalize("Nestlé")).isEqualTo("nestle");
        assertThat(TextNormalizer.normalize("ETİ")).isEqualTo("eti");
        assertThat(TextNormalizer.normalize("Bağ Meyvə")).isEqualTo("bag meyve");
        assertThat(TextNormalizer.normalize(null)).isEmpty();
        assertThat(TextNormalizer.compact("Coca Cola")).isEqualTo("cocacola");
        assertThat(TextNormalizer.cleanDisplay("  Milk   1L ")).isEqualTo("Milk 1L");
    }
}
