"""Dashboard and analytics - every figure is computed from the database with read-only SQL."""
from __future__ import annotations

from .core import Settings
from .db import Db

LATEST_PRED = """
            SELECT DISTINCT ON (m.product_id) m.* FROM ml_predictions m
            WHERE m.superseded = false AND m.actual_total_sales IS NULL
            ORDER BY m.product_id, m.created_at DESC"""


def summary(db: Db) -> dict:
    s = Settings(db)
    critical, soon = s.int("expiry.critical_days"), s.int("expiry.soon_days")
    k = db.one("""
                SELECT count(*) AS "totalProducts",
                       COALESCE(sum(i.quantity), 0) AS "totalQuantity",
                       COALESCE(sum(i.quantity * p.cost_price), 0) AS "inventoryValue",
                       count(*) FILTER (WHERE p.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + %(soon)s) AS "expiringSoon",
                       count(*) FILTER (WHERE p.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + %(critical)s) AS "critical",
                       count(*) FILTER (WHERE p.expiration_date < CURRENT_DATE AND i.quantity > 0) AS "expired",
                       COALESCE(sum(i.quantity * p.cost_price) FILTER (WHERE p.expiration_date < CURRENT_DATE), 0) AS "expiredValue",
                       count(*) FILTER (WHERE p.boycott_status = 'RESTRICTED') AS "boycottRestricted",
                       count(*) FILTER (WHERE p.boycott_status = 'UNDER_REVIEW') AS "boycottUnderReview",
                       count(*) FILTER (WHERE i.quantity <= i.reorder_level) AS "lowStock",
                       bool_or(p.is_synthetic) AS "syntheticData"
                FROM products p LEFT JOIN inventory i ON i.product_id = p.id WHERE p.active""", {"soon": soon, "critical": critical})
    sales = db.one("""
                SELECT COALESCE(sum(revenue) FILTER (WHERE sale_date = CURRENT_DATE), 0) AS "today",
                       COALESCE(sum(revenue) FILTER (WHERE sale_date >= CURRENT_DATE - 6), 0) AS "last7Days",
                       COALESCE(sum(revenue) FILTER (WHERE sale_date >= CURRENT_DATE - 29), 0) AS "last30Days",
                       COALESCE(sum(revenue), 0) AS "allTime",
                       COALESCE(sum(quantity_sold) FILTER (WHERE sale_date >= CURRENT_DATE - 29), 0) AS "units30Days"
                FROM historical_sales""")
    risk = db.one("""
                SELECT count(*) FILTER (WHERE lp.prob_unsold >= 0.5) AS "atRiskProducts",
                       COALESCE(sum(lp.predicted_unsold * p.cost_price), 0) AS "atRiskValue",
                       COALESCE(sum(lp.predicted_unsold), 0) AS "atRiskUnits"
                FROM (""" + LATEST_PRED + """) lp JOIN products p ON p.id = lp.product_id
                  WHERE p.active AND p.expiration_date >= CURRENT_DATE""")
    pending = db.val("SELECT count(*) FROM price_recommendations WHERE status = 'PENDING'")
    loss = float(k["expiredValue"]) + float(risk["atRiskValue"])
    return {**k, "sales": sales, "risk": risk, "estimatedPotentialLoss": round(loss, 2), "pendingRecommendations": pending,
            "thresholds": {"criticalDays": critical, "soonDays": soon}}


def at_risk(db: Db, limit: int) -> list[dict]:
    return db.all("""
                SELECT p.id, p.name, b.name AS brand, p.boycott_status AS "boycottStatus", i.quantity AS stock,
                       p.expiration_date AS "expirationDate", (p.expiration_date - CURRENT_DATE) AS "daysLeft",
                       lp.predicted_total_sales AS "predictedSales", lp.predicted_unsold AS "predictedUnsold",
                       lp.prob_unsold AS "probUnsold", round(lp.predicted_unsold * p.cost_price, 2) AS "valueAtRisk",
                       lp.method
                FROM (""" + LATEST_PRED + """
                ) lp JOIN products p ON p.id = lp.product_id LEFT JOIN brands b ON b.id = p.brand_id
                LEFT JOIN inventory i ON i.product_id = p.id
                WHERE p.active AND p.expiration_date >= CURRENT_DATE AND lp.predicted_unsold > 0
                ORDER BY lp.predicted_unsold * p.cost_price DESC LIMIT %(limit)s""", {"limit": limit})


def pending_recommendations(db: Db, limit: int) -> list[dict]:
    return db.all("""
                SELECT r.id, p.id AS "productId", p.name, p.boycott_status AS "boycottStatus",
                       r.original_price AS "originalPrice", r.recommended_price AS "recommendedPrice",
                       r.recommended_discount_pct AS "discountPct", r.expected_remaining AS "expectedRemaining",
                       r.baseline_remaining AS "baselineRemaining", r.expected_profit AS "expectedProfit"
                FROM price_recommendations r JOIN products p ON p.id = r.product_id
                WHERE r.status = 'PENDING' AND p.boycott_status <> 'RESTRICTED'
                ORDER BY r.created_at DESC LIMIT %(limit)s""", {"limit": limit})


def daily_sales(db: Db, days: int) -> list[dict]:
    return db.all("""
                SELECT d::date AS date, COALESCE(sum(h.revenue), 0) AS revenue, COALESCE(sum(h.quantity_sold), 0) AS units
                FROM generate_series((CURRENT_DATE - (%(days)s - 1))::timestamp, CURRENT_DATE::timestamp, INTERVAL '1 day') d
                LEFT JOIN historical_sales h ON h.sale_date = d::date
                GROUP BY d ORDER BY d""", {"days": days})


def period_sales(db: Db, period: str, count: int) -> list[dict]:
    trunc = "month" if period == "month" else "week"  # constant, never user input
    return db.all(f"""SELECT date_trunc('{trunc}', sale_date)::date AS period, sum(revenue) AS revenue,
                      sum(quantity_sold) AS units FROM historical_sales
                      WHERE sale_date >= date_trunc('{trunc}', CURRENT_DATE) - (%(n)s * INTERVAL '1 {trunc}')
                      GROUP BY 1 ORDER BY 1""", {"n": count - 1})


def demand_trend(db: Db, weeks: int) -> list[dict]:
    return db.all("""
                SELECT date_trunc('week', h.sale_date)::date AS period, c.name AS category, sum(h.quantity_sold) AS units
                FROM historical_sales h JOIN products p ON p.id = h.product_id JOIN categories c ON c.id = p.category_id
                WHERE h.sale_date >= CURRENT_DATE - (%(weeks)s * 7)
                GROUP BY 1, 2 ORDER BY 1, 2""", {"weeks": weeks})


def inventory_distribution(db: Db) -> list[dict]:
    return db.all("""
                SELECT c.name AS category, c.name_az AS "categoryAz", COALESCE(sum(i.quantity), 0) AS units,
                       COALESCE(sum(i.quantity * p.cost_price), 0) AS value
                FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN inventory i ON i.product_id = p.id
                WHERE p.active GROUP BY c.name, c.name_az ORDER BY units DESC""")


def expiration_risk(db: Db) -> list[dict]:
    s = Settings(db)
    return db.all("""
                SELECT bucket, count(*) AS products, COALESCE(sum(qty), 0) AS units, COALESCE(sum(value), 0) AS value FROM (
                  SELECT CASE WHEN p.expiration_date IS NULL THEN 'NO_EXPIRY'
                              WHEN p.expiration_date < CURRENT_DATE THEN 'EXPIRED'
                              WHEN p.expiration_date <= CURRENT_DATE + %(critical)s THEN 'CRITICAL'
                              WHEN p.expiration_date <= CURRENT_DATE + %(soon)s THEN 'EXPIRING_SOON'
                              ELSE 'SAFE' END AS bucket,
                         i.quantity AS qty, i.quantity * p.cost_price AS value
                  FROM products p LEFT JOIN inventory i ON i.product_id = p.id WHERE p.active) x
                GROUP BY bucket""",
                  {"critical": s.int("expiry.critical_days"), "soon": s.int("expiry.soon_days")})


def revenue_discount(db: Db, months: int) -> list[dict]:
    return db.all("""
                SELECT date_trunc('month', sale_date)::date AS period,
                       round(sum(quantity_sold * original_price), 2) AS "fullPriceRevenue",
                       round(sum(revenue), 2) AS "actualRevenue",
                       round(sum(revenue) FILTER (WHERE discount_pct > 0), 2) AS "discountedRevenue",
                       sum(quantity_sold) FILTER (WHERE discount_pct > 0) AS "discountedUnits"
                FROM historical_sales WHERE sale_date >= date_trunc('month', CURRENT_DATE) - (%(n)s * INTERVAL '1 month')
                GROUP BY 1 ORDER BY 1""", {"n": months - 1})


def food_waste(db: Db, months: int) -> list[dict]:
    return db.all("""
                WITH m AS (SELECT generate_series(date_trunc('month', CURRENT_DATE) - (%(n)s * INTERVAL '1 month'),
                                                  date_trunc('month', CURRENT_DATE), INTERVAL '1 month')::date AS period)
                SELECT m.period,
                  COALESCE((SELECT -sum(t.quantity_change) FROM inventory_transactions t WHERE t.type = 'EXPIRED_WRITEOFF'
                            AND date_trunc('month', t.created_at)::date = m.period), 0) AS "wastedUnits",
                  COALESCE((SELECT sum(-t.quantity_change * t.unit_cost) FROM inventory_transactions t
                            WHERE t.type = 'EXPIRED_WRITEOFF' AND date_trunc('month', t.created_at)::date = m.period), 0) AS "wastedValue",
                  COALESCE((SELECT sum(h.quantity_sold) FROM historical_sales h WHERE h.discount_pct > 0
                            AND h.days_to_expiry IS NOT NULL AND h.days_to_expiry <= 2
                            AND date_trunc('month', h.sale_date)::date = m.period), 0) AS "rescuedUnits"
                FROM m ORDER BY m.period""", {"n": months - 1})


def dashboard(db: Db) -> dict:
    return {"summary": summary(db), "atRisk": at_risk(db, 10), "recommendations": pending_recommendations(db, 5),
            "dailySales": daily_sales(db, 30), "inventoryDistribution": inventory_distribution(db),
            "expirationRisk": expiration_risk(db)}


def analytics(db: Db, months: int) -> dict:
    m = max(1, min(months, 36))
    return {"weeklySales": period_sales(db, "week", 16), "monthlySales": period_sales(db, "month", m),
            "demandTrend": demand_trend(db, 16), "revenueDiscount": revenue_discount(db, m), "foodWaste": food_waste(db, m),
            "dailySales": daily_sales(db, 90)}
