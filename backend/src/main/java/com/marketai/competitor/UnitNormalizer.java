package com.marketai.competitor;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Optional;

/** Converts package prices into comparable unit prices (per L, per KG or per piece). */
public final class UnitNormalizer {
    private UnitNormalizer() {
    }

    public enum BaseUnit { L, KG, PCS }

    public static Optional<BaseUnit> baseOf(String unit) {
        if (unit == null) return Optional.empty();
        return switch (unit.toUpperCase()) {
            case "L", "ML" -> Optional.of(BaseUnit.L);
            case "KG", "G" -> Optional.of(BaseUnit.KG);
            case "PCS" -> Optional.of(BaseUnit.PCS);
            default -> Optional.empty();
        };
    }

    /** Package quantity expressed in the base unit (500 G -> 0.5 KG). Missing size = 1 unit. */
    public static Optional<BigDecimal> quantityInBase(BigDecimal size, String unit) {
        if (unit == null) return Optional.empty();
        BigDecimal s = size == null ? BigDecimal.ONE : size;
        if (s.signum() <= 0) return Optional.empty();
        return switch (unit.toUpperCase()) {
            case "ML", "G" -> Optional.of(s.divide(BigDecimal.valueOf(1000), 6, RoundingMode.HALF_UP));
            case "L", "KG", "PCS" -> Optional.of(s);
            default -> Optional.empty();
        };
    }

    public static Optional<BigDecimal> unitPrice(BigDecimal price, BigDecimal size, String unit) {
        return quantityInBase(size, unit).map(q -> price.divide(q, 4, RoundingMode.HALF_UP));
    }

    /** True when both packages are measured in the same base unit and can be compared. */
    public static boolean comparable(String unitA, String unitB) {
        return baseOf(unitA).isPresent() && baseOf(unitA).equals(baseOf(unitB));
    }
}
