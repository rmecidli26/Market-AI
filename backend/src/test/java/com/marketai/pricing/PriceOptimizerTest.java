package com.marketai.pricing;

import com.marketai.boycott.BoycottStatus;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class PriceOptimizerTest {
    static PriceOptimizer.Scenario s(double d, String price, double sold, double unsold, String rev) {
        BigDecimal r = new BigDecimal(rev);
        return new PriceOptimizer.Scenario(d, new BigDecimal(price), sold, unsold, unsold > 0 ? 1 : 0, r,
                r.subtract(new BigDecimal("130.00")));
    }

    // Milk example: 100 units, cost 1.30, original price 2.00
    final List<PriceOptimizer.Scenario> milk = List.of(
            s(0, "2.00", 40.6, 59.4, "81.22"),
            s(10, "1.80", 48.2, 51.8, "86.71"),
            s(20, "1.60", 59.5, 40.5, "95.17"),
            s(30, "1.40", 65.2, 34.8, "91.21"),
            s(40, "1.20", 90, 10, "108.00")); // below the cost floor -> must never be chosen

    PriceOptimizer.Constraints constraints(double min, double max) {
        return new PriceOptimizer.Constraints(new BigDecimal("2.00"), new BigDecimal("1.30"), null, 0, min, max, 5, 0.25);
    }

    @Test
    void choosesBestFeasibleScenarioAndRespectsCostFloor() {
        var d = PriceOptimizer.choose(milk, constraints(5, 50)).orElseThrow();
        assertThat(d.chosen().discountPct()).isEqualTo(20);
        assertThat(d.chosen().price()).isGreaterThanOrEqualTo(new BigDecimal("1.30"));
        assertThat(d.recommendsDiscount()).isTrue();
        assertThat(d.baseline().discountPct()).isZero();
    }

    @Test
    void respectsManagerDiscountLimits() {
        assertThat(PriceOptimizer.choose(milk, constraints(5, 15)).orElseThrow().chosen().discountPct()).isEqualTo(10);
        assertThat(PriceOptimizer.choose(milk, constraints(25, 50)).orElseThrow().chosen().discountPct()).isEqualTo(30);
    }

    @Test
    void gridStopsAtFloorAndMinimumPriceWins() {
        assertThat(PriceOptimizer.discountGrid(constraints(5, 50))).containsExactly(0.0, 5.0, 10.0, 15.0, 20.0, 25.0, 30.0, 35.0);
        var withMin = new PriceOptimizer.Constraints(new BigDecimal("2.00"), new BigDecimal("1.30"),
                new BigDecimal("1.70"), 0, 5, 50, 5, 0.25);
        assertThat(withMin.floorPrice()).isEqualByComparingTo("1.70");
        assertThat(PriceOptimizer.discountGrid(withMin)).containsExactly(0.0, 5.0, 10.0, 15.0);
    }

    @Test
    void tiesKeepTheSmallerDiscount() {
        var flat = List.of(s(0, "2.00", 50, 0, "100.00"), s(10, "1.80", 50, 0, "90.00"));
        assertThat(PriceOptimizer.choose(flat, constraints(5, 50)).orElseThrow().recommendsDiscount()).isFalse();
    }

    @Test
    void guardBlocksExpiredBoycottAndReview() {
        LocalDate today = LocalDate.of(2026, 11, 24);
        assertThat(PricingGuard.check(today, today.minusDays(1), BoycottStatus.CLEAR, true, true, 10))
                .contains(PricingGuard.Block.EXPIRED);
        assertThat(PricingGuard.check(today, today.plusDays(2), BoycottStatus.RESTRICTED, true, true, 10))
                .contains(PricingGuard.Block.BOYCOTT_RESTRICTED);
        assertThat(PricingGuard.check(today, today.plusDays(2), BoycottStatus.UNDER_REVIEW, true, true, 10))
                .contains(PricingGuard.Block.BOYCOTT_UNDER_REVIEW);
        assertThat(PricingGuard.check(today, today.plusDays(2), BoycottStatus.UNDER_REVIEW, false, true, 10)).isEmpty();
        assertThat(PricingGuard.check(today, today, BoycottStatus.CLEAR, true, true, 10)).isEmpty(); // expires today: still sellable
        assertThat(PricingGuard.check(today, today.plusDays(2), BoycottStatus.CLEAR, true, true, 0))
                .contains(PricingGuard.Block.NO_STOCK);
    }
}
