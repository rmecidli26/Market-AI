package com.marketai.competitor;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * Integration point for live competitor price sources (authorised retailer APIs, official product
 * feeds). Implementations must only use data the provider is allowed to share. When none is
 * configured, prices come exclusively from manual Excel imports.
 */
public interface CompetitorPriceProvider {
    String id();

    boolean isConfigured();

    List<Record> fetch();

    record Record(String retailerName, String productName, String brand, String barcode, BigDecimal price,
                  String currency, BigDecimal packageSize, String unit, String sourceUrl, Instant checkedAt) {
    }
}
