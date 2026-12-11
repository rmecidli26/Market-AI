package com.marketai.competitor;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "competitor_prices")
@Getter
@Setter
public class CompetitorPrice {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "retailer_name", nullable = false)
    private String retailerName;
    @Column(name = "product_name", nullable = false)
    private String productName;
    @Column(name = "normalized_name", nullable = false)
    private String normalizedName;
    private String brand;
    private String barcode;
    @Column(name = "product_id")
    private Long productId;
    @Column(nullable = false)
    private BigDecimal price;
    @Column(nullable = false)
    private String currency = "AZN";
    @Column(name = "package_size")
    private BigDecimal packageSize;
    private String unit;
    @Column(name = "unit_price")
    private BigDecimal unitPrice;
    @Column(name = "source_type", nullable = false)
    private String sourceType;
    @Column(name = "source_ref", nullable = false)
    private String sourceRef;
    @Column(name = "last_checked_at", nullable = false)
    private Instant lastCheckedAt;
    @Column(name = "is_synthetic", nullable = false)
    private boolean synthetic;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();
}
