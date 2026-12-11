package com.marketai.product;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

public enum ExpirationStatus {
    SAFE, EXPIRING_SOON, CRITICAL, EXPIRED, NO_EXPIRY;

    /**
     * @param criticalDays days left at or below which the product is CRITICAL (e.g. 2)
     * @param soonDays     days left at or below which the product is EXPIRING_SOON (e.g. 7)
     */
    public static ExpirationStatus of(LocalDate expiration, LocalDate today, int criticalDays, int soonDays) {
        if (expiration == null) return NO_EXPIRY;
        long days = ChronoUnit.DAYS.between(today, expiration);
        if (days < 0) return EXPIRED;
        if (days <= criticalDays) return CRITICAL;
        if (days <= soonDays) return EXPIRING_SOON;
        return SAFE;
    }

    public static Long daysLeft(LocalDate expiration, LocalDate today) {
        return expiration == null ? null : ChronoUnit.DAYS.between(today, expiration);
    }
}
