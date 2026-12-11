package com.marketai.boycott;

import com.marketai.notification.Notification;
import com.marketai.notification.NotificationService;
import com.marketai.product.Product;
import com.marketai.product.ProductRepository;
import com.marketai.settings.SettingsService;
import com.marketai.user.RoleName;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.*;
import java.util.stream.Collectors;

/** Applies {@link BoycottMatcher} to products and persists the result on the product row. */
@Service
public class BoycottMatchingService {
    private static final Logger log = LoggerFactory.getLogger(BoycottMatchingService.class);

    private final BoycottBrandRepository brands;
    private final BoycottMatchReviewRepository reviews;
    private final ProductRepository products;
    private final SettingsService settings;
    private final NotificationService notifications;

    public BoycottMatchingService(BoycottBrandRepository brands, BoycottMatchReviewRepository reviews,
                                  ProductRepository products, SettingsService settings,
                                  NotificationService notifications) {
        this.brands = brands;
        this.reviews = reviews;
        this.products = products;
        this.settings = settings;
        this.notifications = notifications;
    }

    /** Builds an immutable matcher snapshot from the current boycott database and settings. */
    @Transactional(readOnly = true)
    public BoycottMatcher matcher() {
        List<BoycottMatcher.Entry> entries = brands.findAllWithAliases().stream().map(b -> new BoycottMatcher.Entry(
                b.getId(), b.getBrandName(), b.getCategory(), b.getVerificationStatus(), b.isActive(),
                b.getAliases().stream().map(BoycottAlias::getAlias).toList(),
                b.getRelationships().stream().collect(Collectors.toMap(BoycottRelationship::getRelatedName,
                        BoycottRelationship::getRelationshipType, (x, y) -> x, LinkedHashMap::new)),
                b.getBarcodePrefixes().stream().map(BoycottBarcodePrefix::getPrefix).toList())).toList();
        Set<BoycottCategory> restricted = settings.restrictedBoycottCategories().stream()
                .map(BoycottCategory::valueOf).collect(Collectors.toCollection(() -> EnumSet.noneOf(BoycottCategory.class)));
        return new BoycottMatcher(entries, new BoycottMatcher.Policy(restricted, settings.getDouble("boycott.fuzzy_threshold")));
    }

    public static BoycottMatcher.ProductFacts facts(Product p) {
        return new BoycottMatcher.ProductFacts(
                p.getBrand() == null ? null : p.getBrand().getName(),
                p.getBrand() == null ? null : p.getBrand().getParentCompany(),
                p.getName(), p.getBarcode());
    }

    /** Evaluate and persist one product (called on create/update/import). */
    @Transactional
    public BoycottStatus evaluate(Product p) {
        return apply(p, matcher());
    }

    @Transactional
    public BoycottStatus apply(Product p, BoycottMatcher matcher) {
        BoycottMatcher.Result r = matcher.evaluate(facts(p));
        BoycottStatus previous = p.getBoycottStatus();
        BoycottStatus status = r.status();
        // An administrator's review decision overrides automatic matching.
        if ("FORCE_RESTRICTED".equals(p.getBoycottOverride())) status = BoycottStatus.RESTRICTED;
        if ("FORCE_CLEAR".equals(p.getBoycottOverride())) status = BoycottStatus.CLEAR;

        p.setBoycottStatus(status);
        if (r.match() != null) {
            p.setBoycottBrand(brands.getReferenceById(r.match().entry().id()));
            p.setBoycottMatchType(r.match().matchType());
            p.setBoycottMatchReason(r.reason() == null ? null : r.reason().length() > 600 ? r.reason().substring(0, 600) : r.reason());
        } else if (p.getBoycottOverride() == null) {
            p.setBoycottBrand(null);
            p.setBoycottMatchType(null);
            p.setBoycottMatchReason(null);
        }
        products.save(p);

        if (status == BoycottStatus.UNDER_REVIEW && r.match() != null && p.getId() != null
                && reviews.findFirstByProductIdAndBoycottBrand_IdAndStatus(p.getId(), r.match().entry().id(),
                BoycottMatchReview.Status.PENDING).isEmpty()) {
            BoycottMatchReview review = new BoycottMatchReview();
            review.setProductId(p.getId());
            review.setBoycottBrand(brands.getReferenceById(r.match().entry().id()));
            review.setMatchType(r.match().matchType());
            review.setConfidence(BigDecimal.valueOf(r.match().confidence()).setScale(3, java.math.RoundingMode.HALF_UP));
            review.setMatchedText(r.match().matchedText());
            reviews.save(review);
            notifications.notify(Notification.Type.BOYCOTT_REVIEW, Notification.Severity.WARNING, RoleName.ADMIN,
                    p.getId(), new NotificationService.Message(
                            "Boycott match needs review: " + p.getName(),
                            "Boykot uyğunluğu yoxlanılmalıdır: " + p.getName(),
                            r.reason() + ". Confirm or dismiss in Boycott Database > Review queue.",
                            r.reason() + ". Boykot Bazası > Yoxlama növbəsində təsdiqləyin və ya rədd edin."),
                    "BOYCOTT_REVIEW:" + p.getId() + ":" + r.match().entry().id());
        }
        if (previous != status) {
            log.info("Product {} boycott status {} -> {}", p.getId(), previous, status);
        }
        return status;
    }

    /** Re-evaluates the whole catalogue (after boycott DB or settings change). */
    @Transactional
    public Map<BoycottStatus, Long> reevaluateAll() {
        BoycottMatcher m = matcher();
        Map<BoycottStatus, Long> counts = new EnumMap<>(BoycottStatus.class);
        for (Product p : products.findAll()) {
            BoycottStatus s = apply(p, m);
            counts.merge(s, 1L, Long::sum);
        }
        log.info("Boycott re-evaluation finished: {}", counts);
        return counts;
    }

    @EventListener
    public void onSettingsChanged(SettingsService.BoycottSettingsChanged e) {
        reevaluateAll();
    }

    /** Preview without persisting (used by the Excel import preview). */
    public BoycottMatcher.Result preview(BoycottMatcher matcher, String brand, String productName, String barcode) {
        return matcher.evaluate(new BoycottMatcher.ProductFacts(brand, null, productName, barcode));
    }
}
