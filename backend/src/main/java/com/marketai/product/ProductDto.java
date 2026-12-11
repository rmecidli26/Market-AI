package com.marketai.product;

import com.marketai.boycott.BoycottCategory;
import com.marketai.boycott.BoycottStatus;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

public record ProductDto(Long id, String name, Long brandId, String brand, String parentCompany, Long categoryId,
                         String categoryName, String categoryNameAz, Long supplierId, String supplierName,
                         String barcode, String description, BigDecimal packageSize, String unit,
                         BigDecimal costPrice, BigDecimal originalPrice, BigDecimal currentPrice, BigDecimal minPrice,
                         BigDecimal discountPct, LocalDate expirationDate, Long daysToExpiry,
                         ExpirationStatus expirationStatus, String imageUrl, int stock, int reorderLevel,
                         boolean lowStock, BoycottInfo boycott, boolean pricingRestricted, String pricingBlockReason,
                         boolean availableForSale, boolean active, boolean synthetic, Instant createdAt) {

    public record BoycottInfo(BoycottStatus status, Long boycottBrandId, String boycottBrand, BoycottCategory category,
                              String matchType, String reason, String sourceTitle, String sourceUrl, String override) {
    }
}
