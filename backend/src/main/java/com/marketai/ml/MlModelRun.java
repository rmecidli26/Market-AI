package com.marketai.ml;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "ml_model_runs")
@Getter
@Setter
public class MlModelRun {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "model_version", nullable = false, unique = true)
    private String modelVersion;
    @Column(name = "best_model", nullable = false)
    private String bestModel;
    @Column(name = "trained_at", nullable = false)
    private Instant trainedAt = Instant.now();
    @Column(name = "train_rows", nullable = false)
    private int trainRows;
    @Column(name = "test_rows", nullable = false)
    private int testRows;
    private BigDecimal mae;
    private BigDecimal rmse;
    private BigDecimal mape;
    @Column(name = "metrics_json", nullable = false)
    private String metricsJson;
    @Column(name = "data_note", nullable = false)
    private String dataNote;
    @Column(name = "is_active", nullable = false)
    private boolean active = true;
}
