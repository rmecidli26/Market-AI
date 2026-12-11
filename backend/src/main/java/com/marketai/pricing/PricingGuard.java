package com.marketai.pricing;

import com.marketai.boycott.BoycottStatus;

import java.time.LocalDate;
import java.util.Optional;

/**
 * Server-side rules that block discounting / dynamic pricing. Enforced when recommendations are
 * generated, when they are approved, and when anyone edits a price manually.
 */
public final class PricingGuard {
    private PricingGuard() {
    }

    public enum Block { EXPIRED, BOYCOTT_RESTRICTED, BOYCOTT_UNDER_REVIEW, INACTIVE, NO_STOCK, NO_EXPIRY_DATE }

    public static Optional<Block> check(LocalDate today, LocalDate expiration, BoycottStatus boycott,
                                        boolean blockUnderReview, boolean active, int stock) {
        if (!active) return Optional.of(Block.INACTIVE);
        if (expiration != null && expiration.isBefore(today)) return Optional.of(Block.EXPIRED);
        if (boycott == BoycottStatus.RESTRICTED) return Optional.of(Block.BOYCOTT_RESTRICTED);
        if (boycott == BoycottStatus.UNDER_REVIEW && blockUnderReview) return Optional.of(Block.BOYCOTT_UNDER_REVIEW);
        if (stock <= 0) return Optional.of(Block.NO_STOCK);
        return Optional.empty();
    }

    /** Rules for a manual price that is lower than the original price (i.e. a discount). */
    public static Optional<Block> checkManualDiscount(LocalDate today, LocalDate expiration, BoycottStatus boycott,
                                                      boolean blockUnderReview) {
        if (expiration != null && expiration.isBefore(today)) return Optional.of(Block.EXPIRED);
        if (boycott == BoycottStatus.RESTRICTED) return Optional.of(Block.BOYCOTT_RESTRICTED);
        if (boycott == BoycottStatus.UNDER_REVIEW && blockUnderReview) return Optional.of(Block.BOYCOTT_UNDER_REVIEW);
        return Optional.empty();
    }
}
