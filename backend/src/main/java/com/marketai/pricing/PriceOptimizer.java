package com.marketai.pricing;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;

/**
 * Selects the discount that maximises expected profit while penalising expected food waste,
 * subject to the configured constraints. Pure logic; the demand numbers come from the ML service.
 *
 * <pre>score = expectedProfit - wastePenaltyWeight * expectedUnsold * unitCost</pre>
 * expectedProfit = expected revenue - cost of the whole remaining batch (the stock is already paid
 * for, so unsold units are a loss). Ties are broken in favour of the smaller discount.
 */
public final class PriceOptimizer {

    public record Constraints(BigDecimal originalPrice, BigDecimal unitCost, BigDecimal minPrice,
                              double costFloorMarginPct, double minDiscountPct, double maxDiscountPct,
                              double stepPct, double wastePenaltyWeight) {
        /** Lowest allowed price: max(configured minimum price, cost x (1 + margin)). */
        public BigDecimal floorPrice() {
            BigDecimal costFloor = unitCost.multiply(BigDecimal.valueOf(1 + costFloorMarginPct / 100.0))
                    .setScale(2, RoundingMode.CEILING);
            return minPrice != null && minPrice.compareTo(costFloor) > 0 ? minPrice : costFloor;
        }
    }

    public record Scenario(double discountPct, BigDecimal price, double expectedSales, double expectedUnsold,
                           double probUnsold, BigDecimal expectedRevenue, BigDecimal expectedProfit) {
    }

    public record Decision(Scenario chosen, Scenario baseline, double score, List<Scenario> feasible) {
        public boolean recommendsDiscount() {
            return chosen.discountPct() > 0;
        }
    }

    private PriceOptimizer() {
    }

    public static BigDecimal priceFor(BigDecimal original, double discountPct) {
        return original.multiply(BigDecimal.valueOf(1 - discountPct / 100.0)).setScale(2, RoundingMode.HALF_UP);
    }

    /** Candidate grid: 0% plus min..max in steps, keeping only prices at or above the floor. */
    public static List<Double> discountGrid(Constraints c) {
        List<Double> grid = new ArrayList<>();
        grid.add(0.0);
        BigDecimal floor = c.floorPrice();
        double start = Math.max(c.minDiscountPct(), c.stepPct());
        for (double d = start; d <= c.maxDiscountPct() + 1e-9; d += c.stepPct()) {
            double rounded = Math.round(d * 100) / 100.0;
            if (priceFor(c.originalPrice(), rounded).compareTo(floor) >= 0) {
                grid.add(rounded);
            }
        }
        return grid;
    }

    public static boolean isFeasible(Scenario s, Constraints c) {
        if (s.discountPct() == 0) return true;
        return s.discountPct() >= c.minDiscountPct() - 1e-9 && s.discountPct() <= c.maxDiscountPct() + 1e-9
                && s.price().compareTo(c.floorPrice()) >= 0;
    }

    public static double score(Scenario s, Constraints c) {
        return s.expectedProfit().doubleValue()
                - c.wastePenaltyWeight() * s.expectedUnsold() * c.unitCost().doubleValue();
    }

    public static Optional<Decision> choose(List<Scenario> scenarios, Constraints c) {
        List<Scenario> feasible = scenarios.stream().filter(s -> isFeasible(s, c))
                .sorted(Comparator.comparingDouble(Scenario::discountPct)).toList();
        if (feasible.isEmpty()) return Optional.empty();
        Scenario baseline = feasible.stream().filter(s -> s.discountPct() == 0).findFirst().orElse(null);
        Scenario best = null;
        double bestScore = Double.NEGATIVE_INFINITY;
        for (Scenario s : feasible) { // ascending discount -> strict '>' keeps the smaller discount on ties
            double sc = score(s, c);
            if (sc > bestScore + 1e-6) {
                best = s;
                bestScore = sc;
            }
        }
        return Optional.of(new Decision(best, baseline, bestScore, feasible));
    }
}
