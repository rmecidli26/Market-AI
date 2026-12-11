package com.marketai.notification;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "notifications")
@Getter
@Setter
public class Notification {
    public enum Type { EXPIRING_SOON, CRITICAL_STOCK, EXPIRED, NEW_RECOMMENDATION, BOYCOTT_UPDATE, BOYCOTT_REVIEW, IMPORT_ERROR, COMPETITOR_PRICE_CHANGE }

    public enum Severity { INFO, WARNING, CRITICAL }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Type type;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Severity severity;
    @Column(name = "target_role")
    private String targetRole;
    @Column(name = "user_id")
    private Long userId;
    @Column(name = "product_id")
    private Long productId;
    @Column(name = "title_en", nullable = false)
    private String titleEn;
    @Column(name = "title_az", nullable = false)
    private String titleAz;
    @Column(name = "message_en", nullable = false)
    private String messageEn;
    @Column(name = "message_az", nullable = false)
    private String messageAz;
    @Column(name = "dedupe_key", unique = true)
    private String dedupeKey;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();
}
