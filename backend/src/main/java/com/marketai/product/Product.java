package com.marketai.product;

import com.marketai.boycott.BoycottBrand;
import com.marketai.boycott.BoycottStatus;
import com.marketai.catalog.Brand;
import com.marketai.catalog.Category;
import com.marketai.catalog.Supplier;
import com.marketai.inventory.Inventory;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "products")
@Getter
@Setter
public class Product {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false)
    private String name;
    @Column(name = "normalized_name", nullable = false)
    private String normalizedName;
    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "brand_id")
    private Brand brand;
    @ManyToOne(fetch = FetchType.EAGER, optional = false)
    @JoinColumn(name = "category_id")
    private Category category;
    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "supplier_id")
    private Supplier supplier;
    private String barcode;
    private String description;
    @Column(name = "package_size")
    private BigDecimal packageSize;
    @Column(nullable = false)
    private String unit = "PCS";
    @Column(name = "cost_price", nullable = false)
    private BigDecimal costPrice;
    @Column(name = "original_price", nullable = false)
    private BigDecimal originalPrice;
    @Column(name = "current_price", nullable = false)
    private BigDecimal currentPrice;
    @Column(name = "min_price")
    private BigDecimal minPrice;
    @Column(name = "expiration_date")
    private LocalDate expirationDate;
    @Column(name = "image_url")
    private String imageUrl;

    @Enumerated(EnumType.STRING)
    @Column(name = "boycott_status", nullable = false)
    private BoycottStatus boycottStatus = BoycottStatus.CLEAR;
    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "boycott_brand_id")
    private BoycottBrand boycottBrand;
    @Column(name = "boycott_match_type")
    private String boycottMatchType;
    @Column(name = "boycott_match_reason")
    private String boycottMatchReason;
    @Column(name = "boycott_override")
    private String boycottOverride;

    private boolean active = true;
    @Column(name = "is_synthetic", nullable = false)
    private boolean synthetic;
    @Column(name = "created_by")
    private Long createdBy;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    @OneToOne(mappedBy = "product", fetch = FetchType.LAZY, cascade = CascadeType.ALL)
    private Inventory inventory;

    @PreUpdate
    void touch() {
        updatedAt = Instant.now();
    }

    public int stock() {
        return inventory == null ? 0 : inventory.getQuantity();
    }
}
