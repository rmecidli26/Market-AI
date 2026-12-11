package com.marketai.notification;

import com.marketai.pricing.RecommendationService;
import com.marketai.product.ExpirationStatus;
import com.marketai.product.Product;
import com.marketai.product.ProductRepository;
import com.marketai.settings.SettingsService;
import com.marketai.user.RoleName;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;

/** Daily scan for expiry / stock alerts and housekeeping (also run once at startup). */
@Component
public class AlertScheduler {
    private static final Logger log = LoggerFactory.getLogger(AlertScheduler.class);
    private final ProductRepository products;
    private final NotificationService notifications;
    private final SettingsService settings;
    private final RecommendationService recommendations;

    public AlertScheduler(ProductRepository products, NotificationService notifications, SettingsService settings,
                          RecommendationService recommendations) {
        this.products = products;
        this.notifications = notifications;
        this.settings = settings;
        this.recommendations = recommendations;
    }

    @Scheduled(cron = "${app.alerts.cron:0 0 6 * * *}")
    public void daily() {
        scan();
        try {
            int cancelled = recommendations.cancelInvalidPending();
            int evaluated = recommendations.evaluatePastPredictions();
            log.info("Housekeeping: {} invalid recommendations cancelled, {} predictions evaluated", cancelled, evaluated);
        } catch (Exception e) {
            log.warn("Housekeeping failed: {}", e.getMessage());
        }
    }

    @Transactional(readOnly = true)
    public void scan() {
        LocalDate today = LocalDate.now();
        int critical = settings.getInt("expiry.critical_days");
        int soon = settings.getInt("expiry.soon_days");
        for (Product p : products.findExpiringBetween(today, today.plusDays(soon))) {
            if (p.stock() <= 0) continue;
            ExpirationStatus s = ExpirationStatus.of(p.getExpirationDate(), today, critical, soon);
            long days = ExpirationStatus.daysLeft(p.getExpirationDate(), today);
            boolean crit = s == ExpirationStatus.CRITICAL;
            notifications.notify(Notification.Type.EXPIRING_SOON,
                    crit ? Notification.Severity.CRITICAL : Notification.Severity.WARNING, null, p.getId(),
                    new NotificationService.Message(
                            (crit ? "Critical: " : "Expiring soon: ") + p.getName(),
                            (crit ? "Kritik: " : "Son istifadə tarixi yaxınlaşır: ") + p.getName(),
                            p.stock() + " units expire in " + days + " day(s) (" + p.getExpirationDate() + ").",
                            p.stock() + " ədədin son istifadə tarixinə " + days + " gün qalıb (" + p.getExpirationDate() + ")."),
                    "EXP:" + s + ":" + p.getId() + ":" + p.getExpirationDate());
        }
        for (Product p : products.findExpiredWithStock(today)) {
            notifications.notify(Notification.Type.EXPIRED, Notification.Severity.CRITICAL, null, p.getId(),
                    new NotificationService.Message("Expired: " + p.getName(), "Vaxtı keçib: " + p.getName(),
                            p.stock() + " expired units must be removed from sale and written off.",
                            p.stock() + " ədəd vaxtı keçmiş məhsul satışdan çıxarılmalı və silinməlidir."),
                    "EXPIRED:" + p.getId() + ":" + p.getExpirationDate());
        }
        for (Product p : products.findLowStock()) {
            notifications.notify(Notification.Type.CRITICAL_STOCK, Notification.Severity.WARNING, RoleName.STAFF,
                    p.getId(), new NotificationService.Message("Low stock: " + p.getName(), "Az stok: " + p.getName(),
                            "Only " + p.stock() + " left (reorder level " + p.getInventory().getReorderLevel() + ").",
                            "Cəmi " + p.stock() + " ədəd qalıb (minimum səviyyə " + p.getInventory().getReorderLevel() + ")."),
                    "LOWSTOCK:" + p.getId() + ":" + today);
        }
    }
}
