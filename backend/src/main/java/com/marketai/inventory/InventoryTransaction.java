package com.marketai.inventory;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "inventory_transactions")
@Getter
@Setter
public class InventoryTransaction {
    public enum Type { INCOMING, SALE, ADJUSTMENT, EXPIRED_WRITEOFF, RETURN, IMPORT }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "product_id", nullable = false)
    private Long productId;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Type type;
    @Column(name = "quantity_change", nullable = false)
    private int quantityChange;
    @Column(name = "quantity_before", nullable = false)
    private int quantityBefore;
    @Column(name = "quantity_after", nullable = false)
    private int quantityAfter;
    @Column(name = "unit_cost")
    private BigDecimal unitCost;
    private String reference;
    private String note;
    @Column(name = "user_id")
    private Long userId;
    @Column(name = "is_synthetic", nullable = false)
    private boolean synthetic;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
}
