package com.marketai.pricing;

import com.marketai.product.Product;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "price_recommendations")
@Getter
@Setter
public class PriceRecommendation {
    public enum Status { PENDING, APPROVED, REJECTED, MODIFIED, SUPERSEDED, CANCELLED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.EAGER, optional = false)
    @JoinColumn(name = "product_id")
    private Product product;
    @Column(name = "prediction_id")
    private Long predictionId;
    @Column(name = "original_price", nullable = false)
    private BigDecimal originalPrice;
    @Column(name = "current_price", nullable = false)
    private BigDecimal currentPrice;
    @Column(name = "recommended_price", nullable = false)
    private BigDecimal recommendedPrice;
    @Column(name = "recommended_discount_pct", nullable = false)
    private BigDecimal recommendedDiscountPct;
    @Column(name = "stock_at_recommendation", nullable = false)
    private int stockAtRecommendation;
    @Column(name = "days_to_expiry", nullable = false)
    private int daysToExpiry;
    @Column(name = "expected_sales", nullable = false)
    private BigDecimal expectedSales;
    @Column(name = "expected_remaining", nullable = false)
    private BigDecimal expectedRemaining;
    @Column(name = "expected_revenue", nullable = false)
    private BigDecimal expectedRevenue;
    @Column(name = "expected_profit", nullable = false)
    private BigDecimal expectedProfit;
    @Column(name = "baseline_revenue", nullable = false)
    private BigDecimal baselineRevenue;
    @Column(name = "baseline_remaining", nullable = false)
    private BigDecimal baselineRemaining;
    @Column(name = "competitor_unit_price")
    private BigDecimal competitorUnitPrice;
    @Column(name = "scenarios_json", nullable = false)
    private String scenariosJson;
    @Column(name = "explanation_en", nullable = false)
    private String explanationEn;
    @Column(name = "explanation_az", nullable = false)
    private String explanationAz;
    @Column(nullable = false)
    private String method;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Status status = Status.PENDING;
    @Column(name = "final_discount_pct")
    private BigDecimal finalDiscountPct;
    @Column(name = "final_price")
    private BigDecimal finalPrice;
    @Column(name = "decided_by")
    private Long decidedBy;
    @Column(name = "decided_at")
    private Instant decidedAt;
    @Column(name = "decision_note")
    private String decisionNote;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();
}
