package com.marketai.importexport;

import com.marketai.ml.MlClient;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.*;

/** Builds export tables from the database and renders them to .xlsx through the ML service (OpenPyXL). */
@Service
public class ExportService {
    private final JdbcTemplate jdbc;
    private final MlClient ml;

    public ExportService(JdbcTemplate jdbc, MlClient ml) {
        this.jdbc = jdbc;
        this.ml = ml;
    }

    private static final Map<String, String[]> HEADERS = Map.ofEntries(
            Map.entry("id", new String[]{"ID", "ID"}),
            Map.entry("name", new String[]{"Product", "Məhsul"}),
            Map.entry("brand", new String[]{"Brand", "Brend"}),
            Map.entry("category", new String[]{"Category", "Kateqoriya"}),
            Map.entry("barcode", new String[]{"Barcode", "Barkod"}),
            Map.entry("stock", new String[]{"Stock", "Stok"}),
            Map.entry("cost_price", new String[]{"Cost price", "Maya dəyəri"}),
            Map.entry("original_price", new String[]{"Original price", "İlkin qiymət"}),
            Map.entry("current_price", new String[]{"Current price", "Cari qiymət"}),
            Map.entry("expiration_date", new String[]{"Expiration date", "Son istifadə tarixi"}),
            Map.entry("days_left", new String[]{"Days left", "Qalan gün"}),
            Map.entry("boycott_status", new String[]{"Boycott status", "Boykot statusu"}),
            Map.entry("boycott_reason", new String[]{"Boycott reason", "Boykot səbəbi"}),
            Map.entry("supplier", new String[]{"Supplier", "Təchizatçı"}),
            Map.entry("synthetic", new String[]{"Synthetic demo data", "Sintetik demo məlumat"}),
            Map.entry("sale_number", new String[]{"Sale #", "Satış #"}),
            Map.entry("sold_at", new String[]{"Sold at", "Satış vaxtı"}),
            Map.entry("quantity", new String[]{"Quantity", "Miqdar"}),
            Map.entry("unit_price", new String[]{"Unit price", "Vahid qiyməti"}),
            Map.entry("discount_pct", new String[]{"Discount %", "Endirim %"}),
            Map.entry("line_total", new String[]{"Line total", "Məbləğ"}),
            Map.entry("date", new String[]{"Date", "Tarix"}),
            Map.entry("revenue", new String[]{"Revenue", "Gəlir"}),
            Map.entry("prediction_date", new String[]{"Prediction date", "Proqnoz tarixi"}),
            Map.entry("horizon_days", new String[]{"Horizon (days)", "Müddət (gün)"}),
            Map.entry("predicted_total_sales", new String[]{"Predicted sales", "Proqnoz satış"}),
            Map.entry("predicted_unsold", new String[]{"Predicted unsold", "Proqnoz qalıq"}),
            Map.entry("prob_unsold", new String[]{"P(unsold)", "Satılmama ehtimalı"}),
            Map.entry("method", new String[]{"Method", "Metod"}),
            Map.entry("model_version", new String[]{"Model version", "Model versiyası"}),
            Map.entry("actual_total_sales", new String[]{"Actual sales", "Faktiki satış"}),
            Map.entry("brand_name", new String[]{"Boycott brand", "Boykot brendi"}),
            Map.entry("parent_company", new String[]{"Parent company", "Ana şirkət"}),
            Map.entry("boycott_category", new String[]{"Boycott category", "Boykot kateqoriyası"}),
            Map.entry("reason", new String[]{"Reason", "Səbəb"}),
            Map.entry("verification_status", new String[]{"Verification", "Təsdiq statusu"}),
            Map.entry("active", new String[]{"Active", "Aktiv"}),
            Map.entry("source_title", new String[]{"Source", "Mənbə"}),
            Map.entry("source_url", new String[]{"Source URL", "Mənbə URL"}),
            Map.entry("date_verified", new String[]{"Date verified", "Təsdiq tarixi"}),
            Map.entry("last_updated", new String[]{"Last updated", "Son yenilənmə"}),
            Map.entry("aliases", new String[]{"Alternative names", "Alternativ adlar"}),
            Map.entry("affected_products", new String[]{"Products in store", "Mağazadakı məhsullar"}),
            Map.entry("is_boycott", new String[]{"Restricted", "Məhdudlaşdırılıb"}));

    private List<Map<String, Object>> cols(String lang, String... keys) {
        int i = "az".equals(lang) ? 1 : 0;
        List<Map<String, Object>> out = new ArrayList<>();
        for (String k : keys) out.add(Map.of("key", k, "header", HEADERS.getOrDefault(k, new String[]{k, k})[i]));
        return out;
    }

    private static List<Map<String, Object>> stringify(List<Map<String, Object>> rows) {
        rows.forEach(r -> r.replaceAll((k, v) -> v instanceof java.sql.Date || v instanceof java.sql.Timestamp
                || v instanceof java.time.temporal.Temporal || v instanceof java.time.OffsetDateTime ? v.toString() : v));
        return rows;
    }

    private byte[] render(String title, List<Map<String, Object>> columns, List<Map<String, Object>> rows,
                          boolean redBoycott, String lang) {
        Map<String, Object> req = new LinkedHashMap<>();
        req.put("title", title);
        req.put("columns", columns);
        req.put("rows", stringify(rows));
        if (redBoycott) req.put("red_rule", Map.of("column", columns.get(0).get("key").equals("id")
                ? columns.get(1).get("key") : columns.get(0).get("key"), "flag", "is_boycott"));
        boolean synthetic = rows.stream().anyMatch(r -> Boolean.TRUE.equals(r.get("synthetic")));
        String note = synthetic ? ("az".equals(lang)
                ? "Diqqət: bu ixracda SİNTETİK demo məlumatlar var - real supermarket məlumatı deyil."
                : "Note: this export contains SYNTHETIC demonstration data - not real supermarket data.") : null;
        req.put("note", note);
        return ml.export(req);
    }

    public byte[] inventory(String lang) {
        var rows = jdbc.queryForList("""
                SELECT p.id, p.name, b.name AS brand, c.name AS category, p.barcode, i.quantity AS stock,
                       p.cost_price, p.original_price, p.current_price, p.expiration_date,
                       (p.expiration_date - CURRENT_DATE) AS days_left, p.boycott_status,
                       CASE WHEN p.boycott_status <> 'CLEAR' THEN p.boycott_match_reason END AS boycott_reason,
                       s.name AS supplier, p.is_synthetic AS synthetic, (p.boycott_status = 'RESTRICTED') AS is_boycott
                FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN brands b ON b.id = p.brand_id
                LEFT JOIN inventory i ON i.product_id = p.id LEFT JOIN suppliers s ON s.id = p.supplier_id
                WHERE p.active ORDER BY p.expiration_date NULLS LAST, p.name""");
        return render("Inventory", cols(lang, "id", "name", "brand", "category", "barcode", "stock", "cost_price",
                "original_price", "current_price", "expiration_date", "days_left", "boycott_status", "boycott_reason",
                "supplier", "synthetic"), rows, true, lang);
    }

    public byte[] sales(String lang, LocalDate from, LocalDate to) {
        var rows = jdbc.queryForList("""
                SELECT h.sale_date AS date, p.name, b.name AS brand, c.name AS category, h.quantity_sold AS quantity,
                       h.avg_selling_price AS unit_price, h.discount_pct, h.revenue, h.is_synthetic AS synthetic,
                       (p.boycott_status = 'RESTRICTED') AS is_boycott
                FROM historical_sales h JOIN products p ON p.id = h.product_id JOIN categories c ON c.id = p.category_id
                LEFT JOIN brands b ON b.id = p.brand_id
                WHERE h.sale_date BETWEEN ? AND ? ORDER BY h.sale_date DESC, p.name""", from, to);
        return render("Sales", cols(lang, "date", "name", "brand", "category", "quantity", "unit_price",
                "discount_pct", "revenue", "synthetic"), rows, false, lang);
    }

    public byte[] predictions(String lang) {
        var rows = jdbc.queryForList("""
                SELECT p.name, m.prediction_date, m.horizon_days, m.price_used AS current_price,
                       m.discount_pct, m.stock_at_prediction AS stock, m.predicted_total_sales, m.predicted_unsold,
                       m.prob_unsold, m.method, m.model_version, m.actual_total_sales, p.boycott_status,
                       (p.boycott_status = 'RESTRICTED') AS is_boycott
                FROM ml_predictions m JOIN products p ON p.id = m.product_id
                WHERE m.superseded = false OR m.actual_total_sales IS NOT NULL
                ORDER BY m.created_at DESC LIMIT 5000""");
        return render("AI predictions", cols(lang, "name", "prediction_date", "horizon_days", "current_price",
                "discount_pct", "stock", "predicted_total_sales", "predicted_unsold", "prob_unsold", "method",
                "model_version", "actual_total_sales", "boycott_status"), rows, true, lang);
    }

    public byte[] boycott(String lang) {
        var rows = jdbc.queryForList("""
                SELECT bb.brand_name, bb.parent_company, bb.category AS boycott_category, bb.reason,
                       bb.verification_status, bb.active, s.title AS source_title, s.url AS source_url,
                       bb.date_verified, bb.last_updated,
                       (SELECT string_agg(a.alias, ', ') FROM boycott_brand_aliases a WHERE a.boycott_brand_id = bb.id) AS aliases,
                       (SELECT count(*) FROM products p WHERE p.boycott_brand_id = bb.id AND p.active) AS affected_products,
                       FALSE AS is_boycott
                FROM boycott_brands bb LEFT JOIN boycott_sources s ON s.id = bb.primary_source_id
                ORDER BY bb.category, bb.brand_name""");
        return render("Boycott database", cols(lang, "brand_name", "parent_company", "boycott_category", "reason",
                "verification_status", "active", "source_title", "source_url", "date_verified", "last_updated",
                "aliases", "affected_products"), rows, false, lang);
    }
}
