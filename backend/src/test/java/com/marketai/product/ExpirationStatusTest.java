package com.marketai.product;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

class ExpirationStatusTest {
    final LocalDate today = LocalDate.of(2026, 11, 24);

    @Test
    void classifiesByDaysLeft() {
        assertThat(ExpirationStatus.of(today.minusDays(1), today, 2, 7)).isEqualTo(ExpirationStatus.EXPIRED);
        assertThat(ExpirationStatus.of(today, today, 2, 7)).isEqualTo(ExpirationStatus.CRITICAL);
        assertThat(ExpirationStatus.of(today.plusDays(2), today, 2, 7)).isEqualTo(ExpirationStatus.CRITICAL);
        assertThat(ExpirationStatus.of(today.plusDays(3), today, 2, 7)).isEqualTo(ExpirationStatus.EXPIRING_SOON);
        assertThat(ExpirationStatus.of(today.plusDays(8), today, 2, 7)).isEqualTo(ExpirationStatus.SAFE);
        assertThat(ExpirationStatus.of(null, today, 2, 7)).isEqualTo(ExpirationStatus.NO_EXPIRY);
        assertThat(ExpirationStatus.daysLeft(today.plusDays(3), today)).isEqualTo(3);
    }
}
