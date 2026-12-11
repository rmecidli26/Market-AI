package com.marketai.product;

import com.marketai.boycott.BoycottBrand;
import com.marketai.boycott.BoycottStatus;
import com.marketai.pricing.PricingGuard;
import com.marketai.settings.SettingsService;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;

@Component
public class ProductMapper {
    private final SettingsService settings;

    public ProductMapper(SettingsService settings) {
        this.settings = settings;
    }

    public record Thresholds(int critical, int soon, boolean blockUnderReview) {
    }

    public Thresholds thresholds() {
        return new Thresholds(settings.getInt("expiry.critical_days"), settings.getInt("expiry.soon_days"),
                settings.getBool("boycott.block_under_review"));
    }

    public ProductDto toDto(Product p) {
        return toDto(p, thresholds(), LocalDate.now());
    }

    public ProductDto toDto(Product p, Thresholds t, LocalDate today) {
        BoycottBrand bb = p.getBoycottBrand();
        ProductDto.BoycottInfo boycott = new ProductDto.BoycottInfo(p.getBoycottStatus(),
                bb == null ? null : bb.getId(), bb == null ? null : bb.getBrandName(),
                bb == null ? null : bb.getCategory(), p.getBoycottMatchType(),
                p.getBoycottStatus() == BoycottStatus.CLEAR ? null : (p.getBoycottMatchReason() != null
                        ? p.getBoycottMatchReason() : bb == null ? null : bb.getReason()),
                bb == null || bb.getPrimarySource() == null ? null : bb.getPrimarySource().getTitle(),
                bb == null || bb.getPrimarySource() == null ? null : bb.getPrimarySource().getUrl(),
                p.getBoycottOverride());
        var block = PricingGuard.checkManualDiscount(today, p.getExpirationDate(), p.getBoycottStatus(), t.blockUnderReview());
        int stock = p.stock();
        int reorder = p.getInventory() == null ? 0 : p.getInventory().getReorderLevel();
        boolean expired = p.getExpirationDate() != null && p.getExpirationDate().isBefore(today);
        BigDecimal discount = p.getOriginalPrice().signum() == 0 ? BigDecimal.ZERO
                : BigDecimal.ONE.subtract(p.getCurrentPrice().divide(p.getOriginalPrice(), 4, RoundingMode.HALF_UP))
                .multiply(BigDecimal.valueOf(100)).setScale(1, RoundingMode.HALF_UP).max(BigDecimal.ZERO);
        return new ProductDto(p.getId(), p.getName(), p.getBrand() == null ? null : p.getBrand().getId(),
                p.getBrand() == null ? null : p.getBrand().getName(),
                p.getBrand() == null ? null : p.getBrand().getParentCompany(),
                p.getCategory().getId(), p.getCategory().getName(), p.getCategory().getNameAz(),
                p.getSupplier() == null ? null : p.getSupplier().getId(),
                p.getSupplier() == null ? null : p.getSupplier().getName(),
                p.getBarcode(), p.getDescription(), p.getPackageSize(), p.getUnit(), p.getCostPrice(),
                p.getOriginalPrice(), p.getCurrentPrice(), p.getMinPrice(), discount, p.getExpirationDate(),
                ExpirationStatus.daysLeft(p.getExpirationDate(), today),
                ExpirationStatus.of(p.getExpirationDate(), today, t.critical(), t.soon()),
                p.getImageUrl(), stock, reorder, stock <= reorder, boycott, block.isPresent(),
                block.map(Enum::name).orElse(null), p.isActive() && !expired && stock > 0, p.isActive(),
                p.isSynthetic(), p.getCreatedAt());
    }
}
