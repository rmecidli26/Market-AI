package com.marketai.settings;

import com.marketai.audit.AuditService;
import com.marketai.common.ApiException;
import com.marketai.security.CurrentUser;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import java.util.function.Predicate;

/** Typed access to app_settings with validation of every writable key. */
@Service
public class SettingsService {
    public static final Set<String> BOYCOTT_CATEGORIES = Set.of("BDS_PRIORITY", "BDS_ORGANIC", "PRESSURE_TARGET",
            "GRASSROOTS", "COMMUNITY_REPORTED", "UNVERIFIED");

    /** Event published when boycott-related settings change (products must be re-evaluated). */
    public record BoycottSettingsChanged() {
    }

    private static final Map<String, Predicate<String>> VALIDATORS = Map.ofEntries(
            Map.entry("boycott.restricted_categories", v -> v.isBlank()
                    || Arrays.stream(v.split(",")).map(String::strip).allMatch(BOYCOTT_CATEGORIES::contains)),
            Map.entry("boycott.block_under_review", v -> v.equals("true") || v.equals("false")),
            Map.entry("boycott.fuzzy_threshold", v -> between(v, 0.5, 1.0)),
            Map.entry("expiry.critical_days", v -> between(v, 0, 60)),
            Map.entry("expiry.soon_days", v -> between(v, 1, 120)),
            Map.entry("pricing.candidate_days", v -> between(v, 1, 120)),
            Map.entry("pricing.min_discount_pct", v -> between(v, 0, 90)),
            Map.entry("pricing.max_discount_pct", v -> between(v, 1, 95)),
            Map.entry("pricing.discount_step_pct", v -> between(v, 1, 25)),
            Map.entry("pricing.cost_floor_margin_pct", v -> between(v, -50, 200)),
            Map.entry("pricing.waste_penalty_weight", v -> between(v, 0, 5)),
            Map.entry("competitor.stale_hours", v -> between(v, 1, 24 * 30)),
            Map.entry("competitor.expired_days", v -> between(v, 1, 365)),
            Map.entry("competitor.change_alert_pct", v -> between(v, 1, 100)));

    /** Keys a MANAGER may change (manager-defined discount limits); everything else is ADMIN-only. */
    public static final Set<String> MANAGER_KEYS = Set.of("pricing.min_discount_pct", "pricing.max_discount_pct",
            "pricing.discount_step_pct", "pricing.candidate_days", "pricing.waste_penalty_weight");

    private final AppSettingRepository repo;
    private final AuditService audit;
    private final ApplicationEventPublisher events;

    public SettingsService(AppSettingRepository repo, AuditService audit, ApplicationEventPublisher events) {
        this.repo = repo;
        this.audit = audit;
        this.events = events;
    }

    private static boolean between(String v, double lo, double hi) {
        try {
            double d = Double.parseDouble(v);
            return d >= lo && d <= hi;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    public String get(String key) {
        return repo.findById(key).map(AppSetting::getValue)
                .orElseThrow(() -> new IllegalStateException("Missing setting " + key));
    }

    public int getInt(String key) {
        return (int) Math.round(Double.parseDouble(get(key)));
    }

    public double getDouble(String key) {
        return Double.parseDouble(get(key));
    }

    public BigDecimal getDecimal(String key) {
        return new BigDecimal(get(key));
    }

    public boolean getBool(String key) {
        return Boolean.parseBoolean(get(key));
    }

    public Set<String> restrictedBoycottCategories() {
        String v = get("boycott.restricted_categories");
        Set<String> out = new HashSet<>();
        for (String s : v.split(",")) {
            if (!s.isBlank()) out.add(s.strip());
        }
        return out;
    }

    public List<AppSetting> all() {
        return repo.findAll().stream().sorted(Comparator.comparing(AppSetting::getKey)).toList();
    }

    @Transactional
    public AppSetting update(String key, String value, boolean isAdmin) {
        AppSetting s = repo.findById(key).orElseThrow(() -> ApiException.notFound("Setting"));
        if (!isAdmin && !MANAGER_KEYS.contains(key)) {
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "FORBIDDEN", "Admin only setting");
        }
        String v = value == null ? "" : value.strip();
        Predicate<String> validator = VALIDATORS.get(key);
        if (validator == null || !validator.test(v)) {
            throw ApiException.badRequest("INVALID_SETTING", "Invalid value for " + key);
        }
        if (key.equals("pricing.min_discount_pct") && Double.parseDouble(v) > getDouble("pricing.max_discount_pct")
                || key.equals("pricing.max_discount_pct") && Double.parseDouble(v) < getDouble("pricing.min_discount_pct")) {
            throw ApiException.badRequest("INVALID_SETTING", "Minimum discount must not exceed maximum discount");
        }
        String old = s.getValue();
        s.setValue(v);
        s.setUpdatedAt(Instant.now());
        s.setUpdatedBy(CurrentUser.idOrNull());
        repo.save(s);
        audit.log("SETTING_UPDATED", "SETTING", key, Map.of("old", old, "new", v));
        if (key.startsWith("boycott.")) {
            events.publishEvent(new BoycottSettingsChanged());
        }
        return s;
    }
}
