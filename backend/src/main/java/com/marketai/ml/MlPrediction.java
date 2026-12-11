package com.marketai.ml;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "ml_predictions")
@Getter
@Setter
public class MlPrediction {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "product_id", nullable = false)
    private Long productId;
    @Column(name = "prediction_date", nullable = false)
    private LocalDate predictionDate;
    @Column(name = "horizon_days", nullable = false)
    private int horizonDays;
    @Column(name = "price_used", nullable = false)
    private BigDecimal priceUsed;
    @Column(name = "discount_pct", nullable = false)
    private BigDecimal discountPct;
    @Column(name = "stock_at_prediction", nullable = false)
    private int stockAtPrediction;
    @Column(name = "predicted_daily_sales", nullable = false)
    private BigDecimal predictedDailySales;
    @Column(name = "predicted_total_sales", nullable = false)
    private BigDecimal predictedTotalSales;
    @Column(name = "predicted_unsold", nullable = false)
    private BigDecimal predictedUnsold;
    @Column(name = "prob_unsold", nullable = false)
    private BigDecimal probUnsold;
    @Column(nullable = false)
    private String method;
    @Column(name = "model_version")
    private String modelVersion;
    private String explanation;
    private boolean superseded;
    @Column(name = "actual_total_sales")
    private BigDecimal actualTotalSales;
    @Column(name = "evaluated_at")
    private Instant evaluatedAt;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();
}
