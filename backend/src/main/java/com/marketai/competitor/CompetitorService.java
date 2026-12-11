package com.marketai.competitor;

import com.marketai.audit.AuditService;
import com.marketai.common.PageResponse;
import com.marketai.common.TextNormalizer;
import com.marketai.notification.Notification;
import com.marketai.notification.NotificationService;
import com.marketai.product.Product;
import com.marketai.product.ProductRepository;
import com.marketai.settings.SettingsService;
import com.marketai.user.RoleName;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

@Service
public class CompetitorService {
    public enum Freshness { FRESH, STALE, EXPIRED }

    private final CompetitorPriceRepository repo;
    private final ProductRepository products;
    private final SettingsService settings;
    private final NotificationService notifications;
    private final List<CompetitorPriceProvider> providers;
    private final AuditService audit;

    public CompetitorService(CompetitorPriceRepository repo, ProductRepository products, SettingsService settings,
                             NotificationService notifications, List<CompetitorPriceProvider> providers,
                             AuditService audit) {
        this.repo = repo;
        this.products = products;
        this.settings = settings;
        this.notifications = notifications;
        this.providers = providers;
        this.audit = audit;
    }

    public record PriceDto(Long id, String retailerName, String productName, String brand, String barcode,
                           Long productId, BigDecimal price, String currency, BigDecimal packageSize, String unit,
                           BigDecimal unitPrice, String sourceType, String sourceRef, Instant lastCheckedAt,
                           Freshness freshness, boolean synthetic) {
    }

    public record Comparison(Long productId, String productName, BigDecimal ourPrice, BigDecimal ourUnitPrice,
                             String baseUnit, List<PriceDto> competitors, BigDecimal lowestFreshUnitPrice,
                             BigDecimal differencePct, boolean verifiedPriceAvailable, String message) {
    }

    public Freshness freshness(Instant checked) {
        Duration age = Duration.between(checked, Instant.now());
        if (age.toHours() <= settings.getInt("competitor.stale_hours")) return Freshness.FRESH;
        if (age.toDays() <= settings.getInt("competitor.expired_days")) return Freshness.STALE;
        return Freshness.EXPIRED;
    }

    PriceDto toDto(CompetitorPrice c) {
        return new PriceDto(c.getId(), c.getRetailerName(), c.getProductName(), c.getBrand(), c.getBarcode(),
                c.getProductId(), c.getPrice(), c.getCurrency(), c.getPackageSize(), c.getUnit(), c.getUnitPrice(),
                c.getSourceType(), c.getSourceRef(), c.getLastCheckedAt(), freshness(c.getLastCheckedAt()),
                c.isSynthetic());
    }

    public PageResponse<PriceDto> list(int page, int size) {
        return PageResponse.of(repo.findAllByOrderByLastCheckedAtDesc(PageRequest.of(Math.max(page, 0),
                Math.min(Math.max(size, 1), 200))), this::toDto);
    }

    /** Finds the equivalent product: barcode first, then normalised name + brand, comparable units only. */
    Optional<Product> match(String barcode, String productName, String brand, String unit) {
        if (barcode != null && !barcode.isBlank()) {
            Optional<Product> byBarcode = products.findByBarcode(barcode.strip());
            if (byBarcode.isPresent()) return byBarcode;
        }
        String nn = TextNormalizer.normalize(productName);
        String nb = TextNormalizer.normalize(brand);
        Optional<Product> p = nb.isEmpty() ? products.findFirstByNormalizedNameAndBrandIsNullAndActiveTrue(nn)
                : products.findFirstByNormalizedNameAndBrand_NormalizedNameAndActiveTrue(nn, nb);
        return p.filter(x -> unit == null || UnitNormalizer.comparable(x.getUnit(), unit));
    }

    @Transactional
    public CompetitorPrice save(CompetitorPriceProvider.Record r, String sourceType, boolean synthetic) {
        CompetitorPrice c = new CompetitorPrice();
        c.setRetailerName(TextNormalizer.cleanDisplay(r.retailerName()));
        c.setProductName(TextNormalizer.cleanDisplay(r.productName()));
        c.setNormalizedName(TextNormalizer.normalize(r.productName()));
        c.setBrand(TextNormalizer.cleanDisplay(r.brand()));
        c.setBarcode(r.barcode());
        c.setPrice(r.price().setScale(2, RoundingMode.HALF_UP));
        c.setCurrency(r.currency() == null ? "AZN" : r.currency().toUpperCase());
        c.setPackageSize(r.packageSize());
        c.setUnit(r.unit());
        c.setUnitPrice(UnitNormalizer.unitPrice(c.getPrice(), r.packageSize(), r.unit()).orElse(null));
        c.setSourceType(sourceType);
        c.setSourceRef(r.sourceUrl());
        c.setLastCheckedAt(r.checkedAt());
        c.setSynthetic(synthetic);
        match(r.barcode(), r.productName(), r.brand(), r.unit()).ifPresent(p -> c.setProductId(p.getId()));

        repo.findFirstByRetailerNameIgnoreCaseAndNormalizedNameOrderByLastCheckedAtDesc(c.getRetailerName(),
                c.getNormalizedName()).ifPresent(prev -> {
            if (prev.getPrice().signum() > 0 && prev.getCurrency().equals(c.getCurrency())) {
                BigDecimal change = c.getPrice().subtract(prev.getPrice()).abs()
                        .divide(prev.getPrice(), 4, RoundingMode.HALF_UP).multiply(BigDecimal.valueOf(100));
                if (change.doubleValue() >= settings.getDouble("competitor.change_alert_pct")) {
                    String pct = change.setScale(1, RoundingMode.HALF_UP).toPlainString();
                    notifications.notify(Notification.Type.COMPETITOR_PRICE_CHANGE, Notification.Severity.INFO,
                            RoleName.MANAGER, c.getProductId(), new NotificationService.Message(
                                    "Competitor price change: " + c.getProductName(),
                                    "Rəqib qiyməti dəyişdi: " + c.getProductName(),
                                    c.getRetailerName() + ": " + prev.getPrice() + " → " + c.getPrice() + " " + c.getCurrency() + " (" + pct + "%)",
                                    c.getRetailerName() + ": " + prev.getPrice() + " → " + c.getPrice() + " " + c.getCurrency() + " (" + pct + "%)"),
                            "COMP:" + c.getRetailerName() + ":" + c.getNormalizedName() + ":" + c.getLastCheckedAt());
                }
            }
        });
        return repo.save(c);
    }

    /**
     * Lowest FRESH competitor price converted to this product's package size (same base unit and
     * currency only). Empty when no verified price is available - nothing is ever estimated.
     */
    public Optional<BigDecimal> comparablePackagePrice(Product p) {
        Optional<BigDecimal> ourQty = UnitNormalizer.quantityInBase(p.getPackageSize(), p.getUnit());
        if (ourQty.isEmpty()) return Optional.empty();
        return repo.findByProductIdOrderByLastCheckedAtDesc(p.getId()).stream()
                .filter(c -> "AZN".equals(c.getCurrency()) && c.getUnitPrice() != null && !c.isSynthetic())
                .filter(c -> UnitNormalizer.comparable(c.getUnit(), p.getUnit()))
                .filter(c -> freshness(c.getLastCheckedAt()) == Freshness.FRESH)
                .map(CompetitorPrice::getUnitPrice).min(Comparator.naturalOrder())
                .map(u -> u.multiply(ourQty.get()).setScale(2, RoundingMode.HALF_UP));
    }

    @Transactional(readOnly = true)
    public Comparison compare(Product p) {
        List<PriceDto> list = repo.findByProductIdOrderByLastCheckedAtDesc(p.getId()).stream().map(this::toDto).toList();
        BigDecimal ourUnit = UnitNormalizer.unitPrice(p.getCurrentPrice(), p.getPackageSize(), p.getUnit()).orElse(null);
        BigDecimal lowest = list.stream().filter(c -> c.freshness() == Freshness.FRESH && c.unitPrice() != null
                        && "AZN".equals(c.currency()) && UnitNormalizer.comparable(c.unit(), p.getUnit()))
                .map(PriceDto::unitPrice).min(Comparator.naturalOrder()).orElse(null);
        BigDecimal diff = lowest == null || ourUnit == null || lowest.signum() == 0 ? null
                : ourUnit.subtract(lowest).divide(lowest, 4, RoundingMode.HALF_UP).multiply(BigDecimal.valueOf(100))
                .setScale(1, RoundingMode.HALF_UP);
        String base = UnitNormalizer.baseOf(p.getUnit()).map(Enum::name).orElse(null);
        return new Comparison(p.getId(), p.getName(), p.getCurrentPrice(), ourUnit, base, list, lowest, diff,
                lowest != null, lowest == null ? "No verified competitor price available" : null);
    }

    public List<Map<String, Object>> providerStatus() {
        return providers.stream().map(p -> Map.<String, Object>of("id", p.id(), "configured", p.isConfigured())).toList();
    }

    @Transactional
    public Map<String, Object> sync() {
        int saved = 0;
        List<String> used = new ArrayList<>();
        for (CompetitorPriceProvider p : providers) {
            if (!p.isConfigured()) continue;
            used.add(p.id());
            for (CompetitorPriceProvider.Record r : p.fetch()) {
                save(r, "FEED", false);
                saved++;
            }
        }
        audit.log("COMPETITOR_SYNC", "COMPETITOR_PRICE", null, Map.of("providers", used, "saved", saved));
        return Map.of("providers", used, "saved", saved,
                "message", used.isEmpty() ? "No live competitor data provider is configured. Use Excel import." : "OK");
    }

    @Transactional
    public void delete(long id) {
        repo.deleteById(id);
        audit.log("COMPETITOR_PRICE_DELETED", "COMPETITOR_PRICE", id, Map.of());
    }
}
