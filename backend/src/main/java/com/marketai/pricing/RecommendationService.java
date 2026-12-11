package com.marketai.pricing;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.marketai.audit.AuditService;
import com.marketai.common.ApiException;
import com.marketai.competitor.CompetitorService;
import com.marketai.ml.MlClient;
import com.marketai.ml.MlPrediction;
import com.marketai.ml.MlPredictionRepository;
import com.marketai.notification.Notification;
import com.marketai.notification.NotificationService;
import com.marketai.product.Product;
import com.marketai.product.ProductRepository;
import com.marketai.security.CurrentUser;
import com.marketai.settings.SettingsService;
import com.marketai.user.RoleName;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Generates, explains and applies AI pricing recommendations. Every rule that blocks discounting
 * (expired, boycott restriction, floor price, discount limits) is enforced here on the server.
 */
@Service
public class RecommendationService {
    private static final Logger log = LoggerFactory.getLogger(RecommendationService.class);
    private static final int HISTORY_DAYS = 180;
    private static final int FORECAST_WINDOW_DAYS = 30;

    private final ProductRepository products;
    private final PriceRecommendationRepository recommendations;
    private final PriceHistoryRepository priceHistory;
    private final MlPredictionRepository predictions;
    private final MlClient ml;
    private final CompetitorService competitors;
    private final SettingsService settings;
    private final NotificationService notifications;
    private final AuditService audit;
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public RecommendationService(ProductRepository products, PriceRecommendationRepository recommendations,
                                 PriceHistoryRepository priceHistory, MlPredictionRepository predictions, MlClient ml,
                                 CompetitorService competitors, SettingsService settings,
                                 NotificationService notifications, AuditService audit, JdbcTemplate jdbc,
                                 ObjectMapper mapper) {
        this.products = products;
        this.recommendations = recommendations;
        this.priceHistory = priceHistory;
        this.predictions = predictions;
        this.ml = ml;
        this.competitors = competitors;
        this.settings = settings;
        this.notifications = notifications;
        this.audit = audit;
        this.jdbc = jdbc;
        this.mapper = mapper;
    }

    public record GenerationSummary(int candidates, int forecasts, int created, int noChangeNeeded,
                                    Map<String, Integer> skipped, String note) {
    }

    // ------------------------------------------------------------------ constraints
    PriceOptimizer.Constraints constraintsFor(Product p) {
        return new PriceOptimizer.Constraints(p.getOriginalPrice(), p.getCostPrice(), p.getMinPrice(),
                settings.getDouble("pricing.cost_floor_margin_pct"), settings.getDouble("pricing.min_discount_pct"),
                settings.getDouble("pricing.max_discount_pct"), settings.getDouble("pricing.discount_step_pct"),
                settings.getDouble("pricing.waste_penalty_weight"));
    }

    Optional<PricingGuard.Block> guard(Product p) {
        return PricingGuard.check(LocalDate.now(), p.getExpirationDate(), p.getBoycottStatus(),
                settings.getBool("boycott.block_under_review"), p.isActive(), p.stock());
    }

    static double currentDiscount(Product p) {
        if (p.getCurrentPrice().compareTo(p.getOriginalPrice()) >= 0) return 0;
        return Math.round((1 - p.getCurrentPrice().doubleValue() / p.getOriginalPrice().doubleValue()) * 10000) / 100.0;
    }

    Map<String, Object> mlProduct(Product p, LocalDate today) {
        List<Map<String, Object>> history = jdbc.queryForList(
                "SELECT sale_date AS date, quantity_sold AS quantity, avg_selling_price AS price, discount_pct "
                        + "FROM historical_sales WHERE product_id = ? AND sale_date >= ? ORDER BY sale_date",
                p.getId(), today.minusDays(HISTORY_DAYS));
        history.forEach(h -> h.put("date", h.get("date").toString()));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("product_id", p.getId());
        m.put("category", p.getCategory().getName());
        m.put("current_stock", p.stock());
        m.put("original_price", p.getOriginalPrice());
        m.put("current_price", p.getCurrentPrice());
        m.put("cost_price", p.getCostPrice());
        m.put("days_to_expiry", p.getExpirationDate() == null ? null : ChronoUnit.DAYS.between(today, p.getExpirationDate()));
        m.put("default_elasticity", p.getCategory().getDefaultElasticity());
        competitors.comparablePackagePrice(p).ifPresent(c -> m.put("competitor_unit_price", c));
        m.put("history", history);
        return m;
    }

    // ------------------------------------------------------------------ generation
    @Transactional
    public GenerationSummary generate() {
        LocalDate today = LocalDate.now();
        int candidateDays = settings.getInt("pricing.candidate_days");
        List<Product> window = products.findExpiringBetween(today, today.plusDays(FORECAST_WINDOW_DAYS));
        Map<String, Integer> skipped = new TreeMap<>();

        // 1) Demand forecasts at the current price for every sellable product near expiry,
        //    including boycott-restricted ones (forecasting is allowed; discounting is not).
        List<Product> forecastable = window.stream().filter(p -> p.stock() > 0).toList();
        int forecasts = storeForecasts(forecastable, today);

        // 2) Discount optimisation only for products that pass every pricing guard.
        List<Product> candidates = window.stream()
                .filter(p -> !p.getExpirationDate().isAfter(today.plusDays(candidateDays))).toList();
        List<Map<String, Object>> items = new ArrayList<>();
        Map<Long, Product> byId = new HashMap<>();
        for (Product p : candidates) {
            Optional<PricingGuard.Block> block = guard(p);
            if (block.isPresent()) {
                skipped.merge(block.get().name(), 1, Integer::sum);
                continue;
            }
            PriceOptimizer.Constraints c = constraintsFor(p);
            List<Double> grid = new ArrayList<>(PriceOptimizer.discountGrid(c));
            double cur = currentDiscount(p);
            if (cur > 0 && !grid.contains(cur)) grid.add(cur);
            if (grid.size() <= 1) {
                skipped.merge("FLOOR_PREVENTS_DISCOUNT", 1, Integer::sum);
                continue;
            }
            items.add(Map.of("product", mlProduct(p, today), "discounts", grid));
            byId.put(p.getId(), p);
        }
        int created = 0, noChange = 0;
        boolean syntheticModel = false;
        for (int i = 0; i < items.size(); i += 100) {
            JsonNode res = ml.scenarios(items.subList(i, Math.min(i + 100, items.size())));
            for (JsonNode r : res.path("results")) {
                Product p = byId.get(r.path("product_id").asLong());
                if (p == null) continue;
                Optional<PriceRecommendation> rec = buildRecommendation(p, r.path("scenarios"), today);
                if (rec.isPresent()) {
                    recommendations.findFirstByProduct_IdAndStatus(p.getId(), PriceRecommendation.Status.PENDING)
                            .ifPresent(old -> {
                                old.setStatus(PriceRecommendation.Status.SUPERSEDED);
                                recommendations.saveAndFlush(old);
                            });
                    recommendations.save(rec.get());
                    created++;
                } else {
                    noChange++;
                }
            }
        }
        if (created > 0) {
            notifications.notify(Notification.Type.NEW_RECOMMENDATION, Notification.Severity.INFO, RoleName.MANAGER,
                    null, new NotificationService.Message(created + " new AI price recommendations",
                            created + " yeni AI qiymət tövsiyəsi",
                            "Review and approve them in the AI Recommendation Center.",
                            "AI Tövsiyə Mərkəzində nəzərdən keçirin və təsdiqləyin."), null);
        }
        audit.log("RECOMMENDATIONS_GENERATED", "PRICE_RECOMMENDATION", null,
                Map.of("created", created, "skipped", skipped, "forecasts", forecasts));
        String note = skipped.isEmpty() ? null
                : "Boycott-restricted and expired products are never sent to the optimiser.";
        return new GenerationSummary(candidates.size(), forecasts, created, noChange, skipped, note);
    }

    int storeForecasts(List<Product> list, LocalDate today) {
        if (list.isEmpty()) return 0;
        int n = 0;
        for (int i = 0; i < list.size(); i += 200) {
            List<Product> chunk = list.subList(i, Math.min(i + 200, list.size()));
            JsonNode res = ml.predict(chunk.stream().map(p -> mlProduct(p, today)).toList());
            Map<Long, Product> byId = new HashMap<>();
            chunk.forEach(p -> byId.put(p.getId(), p));
            for (JsonNode f : res.path("predictions")) {
                Product p = byId.get(f.path("product_id").asLong());
                if (p == null) continue;
                predictions.supersedeOpen(p.getId());
                MlPrediction m = new MlPrediction();
                m.setProductId(p.getId());
                m.setPredictionDate(today);
                m.setHorizonDays(f.path("horizon_days").asInt());
                m.setPriceUsed(p.getCurrentPrice());
                m.setDiscountPct(BigDecimal.valueOf(currentDiscount(p)));
                m.setStockAtPrediction(p.stock());
                m.setPredictedDailySales(dec(f.path("expected_daily").asDouble(), 3));
                m.setPredictedTotalSales(dec(f.path("expected_total_sales").asDouble(), 3));
                m.setPredictedUnsold(dec(f.path("expected_unsold").asDouble(), 3));
                m.setProbUnsold(dec(f.path("prob_unsold").asDouble(), 4));
                m.setMethod(f.path("method").asText());
                m.setModelVersion(f.path("model_version").isNull() ? null : f.path("model_version").asText());
                m.setExplanation(f.path("explanation").asText());
                predictions.save(m);
                n++;
            }
        }
        return n;
    }

    Optional<PriceRecommendation> buildRecommendation(Product p, JsonNode scenarioNodes, LocalDate today) {
        PriceOptimizer.Constraints c = constraintsFor(p);
        List<PriceOptimizer.Scenario> scenarios = new ArrayList<>();
        for (JsonNode s : scenarioNodes) {
            scenarios.add(new PriceOptimizer.Scenario(s.path("discount_pct").asDouble(),
                    s.path("price").decimalValue().setScale(2, RoundingMode.HALF_UP),
                    s.path("expected_sales").asDouble(), s.path("expected_unsold").asDouble(),
                    s.path("prob_unsold").asDouble(), dec(s.path("expected_revenue").asDouble(), 2),
                    dec(s.path("expected_profit").asDouble(), 2)));
        }
        Optional<PriceOptimizer.Decision> decision = PriceOptimizer.choose(scenarios, c);
        double cur = currentDiscount(p);
        if (decision.isEmpty() || decision.get().chosen().discountPct() <= cur + 1e-6) return Optional.empty();
        PriceOptimizer.Scenario best = decision.get().chosen();
        PriceOptimizer.Scenario base = scenarios.stream().filter(s -> Math.abs(s.discountPct() - cur) < 1e-6)
                .findFirst().orElse(decision.get().baseline());
        if (base == null) return Optional.empty();
        JsonNode first = scenarioNodes.get(0);
        String method = first.path("method").asText("UNKNOWN");
        String mlWhy = first.path("explanation").asText("");
        int horizon = first.path("horizon_days").asInt();
        BigDecimal competitor = competitors.comparablePackagePrice(p).orElse(null);

        PriceRecommendation r = new PriceRecommendation();
        r.setProduct(p);
        r.setOriginalPrice(p.getOriginalPrice());
        r.setCurrentPrice(p.getCurrentPrice());
        r.setRecommendedPrice(best.price());
        r.setRecommendedDiscountPct(BigDecimal.valueOf(best.discountPct()).setScale(2, RoundingMode.HALF_UP));
        r.setStockAtRecommendation(p.stock());
        r.setDaysToExpiry((int) ChronoUnit.DAYS.between(today, p.getExpirationDate()));
        r.setExpectedSales(dec(best.expectedSales(), 3));
        r.setExpectedRemaining(dec(best.expectedUnsold(), 3));
        r.setExpectedRevenue(best.expectedRevenue());
        r.setExpectedProfit(best.expectedProfit());
        r.setBaselineRevenue(base.expectedRevenue());
        r.setBaselineRemaining(dec(base.expectedUnsold(), 3));
        r.setCompetitorUnitPrice(competitor);
        r.setMethod(method);
        try {
            r.setScenariosJson(mapper.writeValueAsString(scenarioNodes));
        } catch (JsonProcessingException e) {
            r.setScenariosJson("[]");
        }
        String[] ex = explain(p, base, best, horizon, c.floorPrice(), competitor, method, mlWhy);
        r.setExplanationEn(ex[0]);
        r.setExplanationAz(ex[1]);
        return Optional.of(r);
    }

    static String[] explain(Product p, PriceOptimizer.Scenario base, PriceOptimizer.Scenario best, int horizon,
                            BigDecimal floor, BigDecimal competitor, String method, String mlWhy) {
        int stock = p.stock();
        String f1 = "%.1f";
        String en = String.format(Locale.ROOT,
                "At the current price (%s AZN) about " + f1 + " of %d units are expected to sell in the %d day(s) before "
                        + "expiry; " + f1 + " units (risk %.0f%%) would remain unsold. A %.0f%% discount (%s → %s AZN) is "
                        + "expected to sell " + f1 + " units and leave " + f1 + ", changing expected revenue from %s to %s AZN "
                        + "and the batch result from %s to %s AZN. Price floor: %s AZN. %s Method: %s. %s",
                p.getCurrentPrice(), base.expectedSales(), stock, horizon, base.expectedUnsold(), base.probUnsold() * 100,
                best.discountPct(), p.getOriginalPrice(), best.price(), best.expectedSales(), best.expectedUnsold(),
                base.expectedRevenue(), best.expectedRevenue(), base.expectedProfit(), best.expectedProfit(), floor,
                competitor == null ? "No verified competitor price available."
                        : "Lowest verified competitor price for the same package: " + competitor + " AZN.",
                method, mlWhy);
        String az = String.format(Locale.ROOT,
                "Cari qiymətlə (%s AZN) son istifadə tarixinədək %d gün ərzində %d ədəddən təxminən " + f1
                        + " ədədin satılması gözlənilir; " + f1 + " ədəd (risk %.0f%%) satılmamış qala bilər. %.0f%% endirimlə "
                        + "(%s → %s AZN) " + f1 + " ədəd satış və " + f1 + " ədəd qalıq gözlənilir; gözlənilən gəlir %s-dən %s AZN-ə, "
                        + "partiyanın nəticəsi %s-dən %s AZN-ə dəyişir. Minimum qiymət: %s AZN. %s Metod: %s.",
                p.getCurrentPrice(), horizon, stock, base.expectedSales(), base.expectedUnsold(), base.probUnsold() * 100,
                best.discountPct(), p.getOriginalPrice(), best.price(), best.expectedSales(), best.expectedUnsold(),
                base.expectedRevenue(), best.expectedRevenue(), base.expectedProfit(), best.expectedProfit(), floor,
                competitor == null ? "Təsdiqlənmiş rəqib qiyməti yoxdur."
                        : "Eyni qablaşma üçün ən aşağı təsdiqlənmiş rəqib qiyməti: " + competitor + " AZN.",
                method);
        return new String[]{en, az};
    }

    // ------------------------------------------------------------------ decisions
    @Transactional
    public PriceRecommendation approve(long id, Double modifiedDiscountPct, String note) {
        PriceRecommendation r = recommendations.findById(id).orElseThrow(() -> ApiException.notFound("Recommendation"));
        if (r.getStatus() != PriceRecommendation.Status.PENDING) {
            throw ApiException.conflict("NOT_PENDING", "Recommendation is no longer pending");
        }
        Product p = products.findById(r.getProduct().getId()).orElseThrow(() -> ApiException.notFound("Product"));
        // Re-check at approval time: the product may have expired or become boycott-restricted since.
        // (Pending recommendations that became invalid are cancelled by the nightly job.)
        Optional<PricingGuard.Block> block = guard(p);
        if (block.isPresent()) {
            throw new ApiException(HttpStatus.CONFLICT, "PRICING_RESTRICTED",
                    "This product can no longer be discounted: " + block.get().name());
        }
        PriceOptimizer.Constraints c = constraintsFor(p);
        double discount = modifiedDiscountPct == null ? r.getRecommendedDiscountPct().doubleValue() : modifiedDiscountPct;
        BigDecimal newPrice = PriceOptimizer.priceFor(p.getOriginalPrice(), discount);
        if (modifiedDiscountPct != null) {
            if (discount < c.minDiscountPct() - 1e-9 || discount > c.maxDiscountPct() + 1e-9) {
                throw ApiException.badRequest("DISCOUNT_OUT_OF_RANGE", String.format(Locale.ROOT,
                        "Discount must be between %.0f%% and %.0f%%", c.minDiscountPct(), c.maxDiscountPct()));
            }
            if (newPrice.compareTo(c.floorPrice()) < 0) {
                throw ApiException.badRequest("BELOW_PRICE_FLOOR", "Price " + newPrice + " is below the floor " + c.floorPrice());
            }
        }
        BigDecimal old = p.getCurrentPrice();
        p.setCurrentPrice(newPrice);
        products.save(p);
        PriceHistory h = new PriceHistory();
        h.setProductId(p.getId());
        h.setOldPrice(old);
        h.setNewPrice(newPrice);
        h.setDiscountPct(BigDecimal.valueOf(discount).setScale(2, RoundingMode.HALF_UP));
        h.setReason("RECOMMENDATION");
        h.setRecommendationId(r.getId());
        h.setChangedBy(CurrentUser.idOrNull());
        priceHistory.save(h);

        r.setStatus(modifiedDiscountPct == null ? PriceRecommendation.Status.APPROVED : PriceRecommendation.Status.MODIFIED);
        r.setFinalDiscountPct(h.getDiscountPct());
        r.setFinalPrice(newPrice);
        r.setDecidedBy(CurrentUser.idOrNull());
        r.setDecidedAt(Instant.now());
        r.setDecisionNote(note);
        recommendations.save(r);
        recordAppliedPrediction(p, r, discount);
        audit.log(modifiedDiscountPct == null ? "RECOMMENDATION_APPROVED" : "RECOMMENDATION_MODIFIED",
                "PRICE_RECOMMENDATION", id, Map.of("product", p.getId(), "oldPrice", old, "newPrice", newPrice));
        return r;
    }

    /** Store the forecast for the price that was actually applied, so accuracy can be measured later. */
    private void recordAppliedPrediction(Product p, PriceRecommendation r, double discount) {
        try {
            List<Map<String, Object>> rows = mapper.readValue(r.getScenariosJson(), new TypeReference<>() {
            });
            Optional<Map<String, Object>> match = rows.stream()
                    .filter(s -> Math.abs(((Number) s.get("discount_pct")).doubleValue() - discount) < 1e-6).findFirst();
            if (match.isEmpty()) {
                JsonNode res = ml.scenarios(List.of(Map.of("product", mlProduct(p, LocalDate.now()),
                        "discounts", List.of(discount))));
                match = Optional.of(mapper.convertValue(res.path("results").get(0).path("scenarios").get(0),
                        new TypeReference<Map<String, Object>>() {
                        }));
            }
            Map<String, Object> s = match.get();
            predictions.supersedeOpen(p.getId());
            MlPrediction m = new MlPrediction();
            m.setProductId(p.getId());
            m.setPredictionDate(LocalDate.now());
            int horizon = ((Number) s.get("horizon_days")).intValue();
            m.setHorizonDays(horizon);
            m.setPriceUsed(p.getCurrentPrice());
            m.setDiscountPct(BigDecimal.valueOf(discount));
            m.setStockAtPrediction(p.stock());
            double sales = ((Number) s.get("expected_sales")).doubleValue();
            m.setPredictedDailySales(dec(horizon == 0 ? 0 : sales / horizon, 3));
            m.setPredictedTotalSales(dec(sales, 3));
            m.setPredictedUnsold(dec(((Number) s.get("expected_unsold")).doubleValue(), 3));
            m.setProbUnsold(dec(((Number) s.get("prob_unsold")).doubleValue(), 4));
            m.setMethod(String.valueOf(s.get("method")));
            m.setModelVersion(s.get("model_version") == null ? null : String.valueOf(s.get("model_version")));
            m.setExplanation("Forecast at approved price");
            predictions.save(m);
        } catch (Exception e) {
            log.warn("Could not record applied-price forecast for product {}: {}", p.getId(), e.getMessage());
        }
    }

    @Transactional
    public PriceRecommendation reject(long id, String note) {
        PriceRecommendation r = recommendations.findById(id).orElseThrow(() -> ApiException.notFound("Recommendation"));
        if (r.getStatus() != PriceRecommendation.Status.PENDING) {
            throw ApiException.conflict("NOT_PENDING", "Recommendation is no longer pending");
        }
        r.setStatus(PriceRecommendation.Status.REJECTED);
        r.setDecidedBy(CurrentUser.idOrNull());
        r.setDecidedAt(Instant.now());
        r.setDecisionNote(note);
        audit.log("RECOMMENDATION_REJECTED", "PRICE_RECOMMENDATION", id, Map.of("note", String.valueOf(note)));
        return recommendations.save(r);
    }

    @Transactional
    public void resetPrice(long productId) {
        Product p = products.findById(productId).orElseThrow(() -> ApiException.notFound("Product"));
        if (p.getCurrentPrice().compareTo(p.getOriginalPrice()) == 0) return;
        PriceHistory h = new PriceHistory();
        h.setProductId(productId);
        h.setOldPrice(p.getCurrentPrice());
        h.setNewPrice(p.getOriginalPrice());
        h.setReason("RESET");
        h.setChangedBy(CurrentUser.idOrNull());
        priceHistory.save(h);
        p.setCurrentPrice(p.getOriginalPrice());
        products.save(p);
        audit.log("PRICE_RESET", "PRODUCT", productId, Map.of("price", p.getOriginalPrice()));
    }

    /** Cancels pending recommendations that became invalid (expired / boycott restricted). */
    @Transactional
    public int cancelInvalidPending() {
        int n = 0;
        for (PriceRecommendation r : recommendations.findByStatusInOrderByCreatedAtDesc(
                List.of(PriceRecommendation.Status.PENDING))) {
            Optional<PricingGuard.Block> b = guard(r.getProduct());
            if (b.isPresent()) {
                r.setStatus(PriceRecommendation.Status.CANCELLED);
                r.setDecisionNote("Cancelled automatically: " + b.get().name());
                recommendations.save(r);
                n++;
            }
        }
        return n;
    }

    // ------------------------------------------------------------------ accuracy
    /** Fills actual sales for predictions whose window has fully passed. */
    @Transactional
    public int evaluatePastPredictions() {
        LocalDate today = LocalDate.now();
        int n = 0;
        for (MlPrediction m : predictions.findOpen()) {
            if (m.getHorizonDays() <= 0) continue;
            LocalDate end = m.getPredictionDate().plusDays(m.getHorizonDays() - 1L);
            if (!end.isBefore(today)) continue;
            BigDecimal actual = jdbc.queryForObject("SELECT COALESCE(SUM(quantity_sold), 0) FROM historical_sales "
                    + "WHERE product_id = ? AND sale_date BETWEEN ? AND ?", BigDecimal.class, m.getProductId(),
                    m.getPredictionDate(), end);
            BigDecimal capped = actual.min(BigDecimal.valueOf(m.getStockAtPrediction()));
            m.setActualTotalSales(capped);
            m.setEvaluatedAt(Instant.now());
            predictions.save(m);
            n++;
        }
        return n;
    }

    public Map<String, Object> accuracy() {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT m.id, m.product_id AS \"productId\", p.name AS \"productName\", p.boycott_status AS \"boycottStatus\", "
                        + "m.prediction_date AS \"predictionDate\", m.horizon_days AS \"horizonDays\", m.method, "
                        + "m.predicted_total_sales AS predicted, m.actual_total_sales AS actual "
                        + "FROM ml_predictions m JOIN products p ON p.id = m.product_id "
                        + "WHERE m.actual_total_sales IS NOT NULL ORDER BY m.evaluated_at DESC LIMIT 200");
        List<Map<String, Object>> byMethod = jdbc.queryForList(
                "SELECT method, count(*) AS n, round(avg(abs(predicted_total_sales - actual_total_sales)), 3) AS mae, "
                        + "round(sqrt(avg(power(predicted_total_sales - actual_total_sales, 2))), 3) AS rmse, "
                        + "round(avg(CASE WHEN actual_total_sales > 0 THEN abs(predicted_total_sales - actual_total_sales) "
                        + "/ actual_total_sales * 100 END), 2) AS mape, "
                        + "round(avg(predicted_total_sales - actual_total_sales), 3) AS bias "
                        + "FROM ml_predictions WHERE actual_total_sales IS NOT NULL GROUP BY method ORDER BY method");
        Long open = jdbc.queryForObject("SELECT count(*) FROM ml_predictions WHERE actual_total_sales IS NULL "
                + "AND superseded = false", Long.class);
        return Map.of("summary", byMethod, "recent", rows, "openPredictions", open == null ? 0 : open);
    }

    private static BigDecimal dec(double v, int scale) {
        if (Double.isNaN(v) || Double.isInfinite(v)) v = 0;
        return BigDecimal.valueOf(v).setScale(scale, RoundingMode.HALF_UP);
    }
}
