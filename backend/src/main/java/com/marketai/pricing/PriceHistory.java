package com.marketai.pricing;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "price_history")
@Getter
@Setter
public class PriceHistory {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "product_id", nullable = false)
    private Long productId;
    @Column(name = "old_price", nullable = false)
    private BigDecimal oldPrice;
    @Column(name = "new_price", nullable = false)
    private BigDecimal newPrice;
    @Column(name = "discount_pct", nullable = false)
    private BigDecimal discountPct = BigDecimal.ZERO;
    @Column(nullable = false)
    private String reason;
    @Column(name = "recommendation_id")
    private Long recommendationId;
    @Column(name = "changed_by")
    private Long changedBy;
    @Column(name = "changed_at", nullable = false)
    private Instant changedAt = Instant.now();
}
