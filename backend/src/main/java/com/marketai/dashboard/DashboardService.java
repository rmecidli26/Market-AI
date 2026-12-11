package com.marketai.dashboard;

import com.marketai.settings.SettingsService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** All dashboard figures are computed from the database with read-only SQL (no hard-coded values). */
@Service
public class DashboardService {
    private final JdbcTemplate jdbc;
    private final SettingsService settings;

    public DashboardService(JdbcTemplate jdbc, SettingsService settings) {
        this.jdbc = jdbc;
        this.settings = settings;
    }

    /** Latest non-superseded forecast per product, used for risk figures. */
    private static final String LATEST_PRED = """
            SELECT DISTINCT ON (m.product_id) m.* FROM ml_predictions m
            WHERE m.superseded = false AND m.actual_total_sales IS NULL
            ORDER BY m.product_id, m.created_at DESC""";

    public Map<String, Object> summary() {
        int critical = settings.getInt("expiry.critical_days");
        int soon = settings.getInt("expiry.soon_days");
        Map<String, Object> k = jdbc.queryForMap("""
                SELECT count(*) AS "totalProducts",
                       COALESCE(sum(i.quantity), 0) AS "totalQuantity",
                       COALESCE(sum(i.quantity * p.cost_price), 0) AS "inventoryValue",
                       count(*) FILTER (WHERE p.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + ?) AS "expiringSoon",
                       count(*) FILTER (WHERE p.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + ?) AS "critical",
                       count(*) FILTER (WHERE p.expiration_date < CURRENT_DATE AND i.quantity > 0) AS "expired",
                       COALESCE(sum(i.quantity * p.cost_price) FILTER (WHERE p.expiration_date < CURRENT_DATE), 0) AS "expiredValue",
                       count(*) FILTER (WHERE p.boycott_status = 'RESTRICTED') AS "boycottRestricted",
                       count(*) FILTER (WHERE p.boycott_status = 'UNDER_REVIEW') AS "boycottUnderReview",
                       count(*) FILTER (WHERE i.quantity <= i.reorder_level) AS "lowStock",
                       bool_or(p.is_synthetic) AS "syntheticData"
                FROM products p LEFT JOIN inventory i ON i.product_id = p.id WHERE p.active""", soon, critical);
        Map<String, Object> sales = jdbc.queryForMap("""
                SELECT COALESCE(sum(revenue) FILTER (WHERE sale_date = CURRENT_DATE), 0) AS "today",
                       COALESCE(sum(revenue) FILTER (WHERE sale_date >= CURRENT_DATE - 6), 0) AS "last7Days",
                       COALESCE(sum(revenue) FILTER (WHERE sale_date >= CURRENT_DATE - 29), 0) AS "last30Days",
                       COALESCE(sum(revenue), 0) AS "allTime",
                       COALESCE(sum(quantity_sold) FILTER (WHERE sale_date >= CURRENT_DATE - 29), 0) AS "units30Days"
                FROM historical_sales""");
        Map<String, Object> risk = jdbc.queryForMap("""
                SELECT count(*) FILTER (WHERE lp.prob_unsold >= 0.5) AS "atRiskProducts",
                       COALESCE(sum(lp.predicted_unsold * p.cost_price), 0) AS "atRiskValue",
                       COALESCE(sum(lp.predicted_unsold), 0) AS "atRiskUnits"
                FROM (""" + LATEST_PRED + ") lp JOIN products p ON p.id = lp.product_id "
                + "WHERE p.active AND p.expiration_date >= CURRENT_DATE");
        Long pending = jdbc.queryForObject("SELECT count(*) FROM price_recommendations WHERE status = 'PENDING'", Long.class);
        Map<String, Object> out = new LinkedHashMap<>(k);
        out.put("sales", sales);
        out.put("risk", risk);
        double lossEstimate = ((Number) k.get("expiredValue")).doubleValue() + ((Number) risk.get("atRiskValue")).doubleValue();
        out.put("estimatedPotentialLoss", Math.round(lossEstimate * 100) / 100.0);
        out.put("pendingRecommendations", pending == null ? 0 : pending);
        out.put("thresholds", Map.of("criticalDays", critical, "soonDays", soon));
        return out;
    }

    public List<Map<String, Object>> atRiskProducts(int limit) {
        return jdbc.queryForList("""
                SELECT p.id, p.name, b.name AS brand, p.boycott_status AS "boycottStatus", i.quantity AS stock,
                       p.expiration_date AS "expirationDate", (p.expiration_date - CURRENT_DATE) AS "daysLeft",
                       lp.predicted_total_sales AS "predictedSales", lp.predicted_unsold AS "predictedUnsold",
                       lp.prob_unsold AS "probUnsold", round(lp.predicted_unsold * p.cost_price, 2) AS "valueAtRisk",
                       lp.method
                FROM (""" + LATEST_PRED + """
                ) lp JOIN products p ON p.id = lp.product_id LEFT JOIN brands b ON b.id = p.brand_id
                LEFT JOIN inventory i ON i.product_id = p.id
                WHERE p.active AND p.expiration_date >= CURRENT_DATE AND lp.predicted_unsold > 0
                ORDER BY lp.predicted_unsold * p.cost_price DESC LIMIT ?""", limit);
    }

    public List<Map<String, Object>> pendingRecommendations(int limit) {
        return jdbc.queryForList("""
                SELECT r.id, p.id AS "productId", p.name, p.boycott_status AS "boycottStatus",
                       r.original_price AS "originalPrice", r.recommended_price AS "recommendedPrice",
                       r.recommended_discount_pct AS "discountPct", r.expected_remaining AS "expectedRemaining",
                       r.baseline_remaining AS "baselineRemaining", r.expected_profit AS "expectedProfit"
                FROM price_recommendations r JOIN products p ON p.id = r.product_id
                WHERE r.status = 'PENDING' AND p.boycott_status <> 'RESTRICTED'
                ORDER BY r.created_at DESC LIMIT ?""", limit);
    }

    public List<Map<String, Object>> dailySales(int days) {
        return jdbc.queryForList("""
                SELECT d::date AS date, COALESCE(sum(h.revenue), 0) AS revenue, COALESCE(sum(h.quantity_sold), 0) AS units
                FROM generate_series((CURRENT_DATE - (? - 1))::timestamp, CURRENT_DATE::timestamp, INTERVAL '1 day') d
                LEFT JOIN historical_sales h ON h.sale_date = d::date
                GROUP BY d ORDER BY d""", days);
    }

    public List<Map<String, Object>> periodSales(String period, int count) {
        String trunc = "month".equals(period) ? "month" : "week";
        return jdbc.queryForList("SELECT date_trunc('" + trunc + "', sale_date)::date AS period, sum(revenue) AS revenue, "
                + "sum(quantity_sold) AS units FROM historical_sales WHERE sale_date >= date_trunc('" + trunc
                + "', CURRENT_DATE) - (? * INTERVAL '1 " + trunc + "') GROUP BY 1 ORDER BY 1", count - 1);
    }

    public List<Map<String, Object>> categoryDemandTrend(int weeks) {
        return jdbc.queryForList("""
                SELECT date_trunc('week', h.sale_date)::date AS period, c.name AS category, sum(h.quantity_sold) AS units
                FROM historical_sales h JOIN products p ON p.id = h.product_id JOIN categories c ON c.id = p.category_id
                WHERE h.sale_date >= CURRENT_DATE - (? * 7)
                GROUP BY 1, 2 ORDER BY 1, 2""", weeks);
    }

    public List<Map<String, Object>> inventoryDistribution() {
        return jdbc.queryForList("""
                SELECT c.name AS category, c.name_az AS "categoryAz", COALESCE(sum(i.quantity), 0) AS units,
                       COALESCE(sum(i.quantity * p.cost_price), 0) AS value
                FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN inventory i ON i.product_id = p.id
                WHERE p.active GROUP BY c.name, c.name_az ORDER BY units DESC""");
    }

    public List<Map<String, Object>> expirationRisk() {
        int critical = settings.getInt("expiry.critical_days");
        int soon = settings.getInt("expiry.soon_days");
        return jdbc.queryForList("""
                SELECT bucket, count(*) AS products, COALESCE(sum(qty), 0) AS units, COALESCE(sum(value), 0) AS value FROM (
                  SELECT CASE WHEN p.expiration_date IS NULL THEN 'NO_EXPIRY'
                              WHEN p.expiration_date < CURRENT_DATE THEN 'EXPIRED'
                              WHEN p.expiration_date <= CURRENT_DATE + ? THEN 'CRITICAL'
                              WHEN p.expiration_date <= CURRENT_DATE + ? THEN 'EXPIRING_SOON'
                              ELSE 'SAFE' END AS bucket,
                         i.quantity AS qty, i.quantity * p.cost_price AS value
                  FROM products p LEFT JOIN inventory i ON i.product_id = p.id WHERE p.active) x
                GROUP BY bucket""", critical, soon);
    }

    /** Actual revenue vs. the same units at full (original) price, per month. */
    public List<Map<String, Object>> revenueBeforeAfterDiscount(int months) {
        return jdbc.queryForList("""
                SELECT date_trunc('month', sale_date)::date AS period,
                       round(sum(quantity_sold * original_price), 2) AS "fullPriceRevenue",
                       round(sum(revenue), 2) AS "actualRevenue",
                       round(sum(revenue) FILTER (WHERE discount_pct > 0), 2) AS "discountedRevenue",
                       sum(quantity_sold) FILTER (WHERE discount_pct > 0) AS "discountedUnits"
                FROM historical_sales WHERE sale_date >= date_trunc('month', CURRENT_DATE) - (? * INTERVAL '1 month')
                GROUP BY 1 ORDER BY 1""", months - 1);
    }

    /** Units written off as expired vs. near-expiry units sold thanks to a discount, per month. */
    public List<Map<String, Object>> foodWaste(int months) {
        return jdbc.queryForList("""
                WITH m AS (SELECT generate_series(date_trunc('month', CURRENT_DATE) - (? * INTERVAL '1 month'),
                                                  date_trunc('month', CURRENT_DATE), INTERVAL '1 month')::date AS period)
                SELECT m.period,
                  COALESCE((SELECT -sum(t.quantity_change) FROM inventory_transactions t WHERE t.type = 'EXPIRED_WRITEOFF'
                            AND date_trunc('month', t.created_at)::date = m.period), 0) AS "wastedUnits",
                  COALESCE((SELECT sum(-t.quantity_change * t.unit_cost) FROM inventory_transactions t
                            WHERE t.type = 'EXPIRED_WRITEOFF' AND date_trunc('month', t.created_at)::date = m.period), 0) AS "wastedValue",
                  COALESCE((SELECT sum(h.quantity_sold) FROM historical_sales h WHERE h.discount_pct > 0
                            AND h.days_to_expiry IS NOT NULL AND h.days_to_expiry <= 2
                            AND date_trunc('month', h.sale_date)::date = m.period), 0) AS "rescuedUnits"
                FROM m ORDER BY m.period""", months - 1);
    }
}
