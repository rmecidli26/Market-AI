package com.marketai.product;

import com.marketai.boycott.BoycottStatus;
import com.marketai.common.TextNormalizer;
import jakarta.persistence.criteria.JoinType;
import org.springframework.data.jpa.domain.Specification;

import java.time.LocalDate;

public final class ProductSpecifications {
    private ProductSpecifications() {
    }

    public static Specification<Product> active() {
        return (root, q, cb) -> cb.isTrue(root.get("active"));
    }

    /** Search by normalised name, brand or barcode. Parameters are bound, never concatenated. */
    public static Specification<Product> search(String text) {
        if (text == null || text.isBlank()) return null;
        String norm = "%" + TextNormalizer.normalize(text) + "%";
        String raw = "%" + text.strip() + "%";
        return (root, q, cb) -> {
            var brand = root.join("brand", JoinType.LEFT);
            return cb.or(cb.like(root.get("normalizedName"), norm), cb.like(brand.get("normalizedName"), norm),
                    cb.like(root.get("barcode"), raw));
        };
    }

    public static Specification<Product> category(Long id) {
        return id == null ? null : (root, q, cb) -> cb.equal(root.get("category").get("id"), id);
    }

    public static Specification<Product> boycott(BoycottStatus status) {
        return status == null ? null : (root, q, cb) -> cb.equal(root.get("boycottStatus"), status);
    }

    public static Specification<Product> expiration(ExpirationStatus status, LocalDate today, int critical, int soon) {
        if (status == null) return null;
        return (root, q, cb) -> {
            var exp = root.<LocalDate>get("expirationDate");
            return switch (status) {
                case NO_EXPIRY -> cb.isNull(exp);
                case EXPIRED -> cb.lessThan(exp, today);
                case CRITICAL -> cb.between(exp, today, today.plusDays(critical));
                case EXPIRING_SOON -> cb.between(exp, today.plusDays(critical + 1L), today.plusDays(soon));
                case SAFE -> cb.greaterThan(exp, today.plusDays(soon));
            };
        };
    }
}
