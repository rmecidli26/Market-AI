package com.marketai.boycott;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "boycott_match_reviews")
@Getter
@Setter
public class BoycottMatchReview {
    public enum Status { PENDING, CONFIRMED, DISMISSED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "product_id", nullable = false)
    private Long productId;
    @ManyToOne(fetch = FetchType.EAGER, optional = false)
    @JoinColumn(name = "boycott_brand_id")
    private BoycottBrand boycottBrand;
    @Column(name = "match_type", nullable = false)
    private String matchType;
    @Column(nullable = false)
    private BigDecimal confidence;
    @Column(name = "matched_text")
    private String matchedText;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Status status = Status.PENDING;
    @Column(name = "reviewed_by")
    private Long reviewedBy;
    @Column(name = "reviewed_at")
    private Instant reviewedAt;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
}
