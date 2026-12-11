"""AI price recommendations: generation, explanation, approval and accuracy tracking.

Every rule that blocks discounting (expired, boycott restriction, floor price, discount limits)
is enforced here, on the server.
"""
from __future__ import annotations

import datetime as dt
import json
import logging
from decimal import ROUND_HALF_UP, Decimal

from . import competitors, context, ml_service
from .core import Settings, audit, jdefault, notify
from .db import Db
from .errors import ApiError
from .pricing import Constraints, Scenario, choose, discount_grid, price_for, pricing_block
from .security import AuthUser

log = logging.getLogger(__name__)
FORECAST_WINDOW_DAYS = 30

CANDIDATE_SQL = """
SELECT p.id, p.name, p.original_price, p.current_price, p.cost_price, p.min_price, p.expiration_date, p.boycott_status,
       p.active, p.price_source, p.package_size, p.unit, c.name AS category_name, c.default_elasticity, COALESCE(i.quantity, 0) AS stock
FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN inventory i ON i.product_id = p.id
"""


def _d(v: float, places: str = "0.001") -> Decimal:
    return Decimal(str(v if v == v else 0)).quantize(Decimal(places), ROUND_HALF_UP)


def current_discount(p: dict) -> float:
    if p["current_price"] >= p["original_price"]:
        return 0.0
    return round((1 - float(p["current_price"]) / float(p["original_price"])) * 100, 2)


def constraints(p: dict, s: Settings) -> Constraints:
    return Constraints(p["original_price"], p["cost_price"], p["min_price"], s.float("pricing.cost_floor_margin_pct"),
                       s.float("pricing.min_discount_pct"), s.float("pricing.max_discount_pct"),
                       s.float("pricing.discount_step_pct"), s.float("pricing.waste_penalty_weight"),
                       Decimal(s.get("pricing.floor_step") or "0.01"))


def guard(p: dict, s: Settings, ref: dt.date) -> str | None:
    # a product under an active unified group discount is priced by the group, not individually
    if p.get("price_source") == "GROUP" and s.bool("discount.engine_enabled"):
        return "GROUP_DISCOUNT_ACTIVE"
    return pricing_block(ref, p["expiration_date"], p["boycott_status"], s.bool("boycott.block_under_review"),
                         p["active"], int(p["stock"]))


def _store_prediction(db: Db, p: dict, ref: dt.date, f, discount: float, price) -> None:
    db.exec("""UPDATE ml_predictions SET superseded = TRUE
               WHERE product_id = %(p)s AND NOT superseded AND actual_total_sales IS NULL""", {"p": p["id"]})
    db.exec("""INSERT INTO ml_predictions (product_id, prediction_date, horizon_days, price_used, discount_pct, stock_at_prediction,
                 predicted_daily_sales, predicted_total_sales, predicted_unsold, prob_unsold, method, model_version, explanation)
               VALUES (%(p)s, %(d)s, %(h)s, %(pr)s, %(disc)s, %(st)s, %(daily)s, %(tot)s, %(uns)s, %(prob)s, %(m)s, %(v)s, %(e)s)""",
            {"p": p["id"], "d": ref, "h": f["horizon_days"], "pr": price, "disc": _d(discount, "0.01"), "st": int(p["stock"]),
             "daily": _d(f["daily"]), "tot": _d(f["sales"]), "uns": _d(f["unsold"]), "prob": _d(min(max(f["prob"], 0), 1), "0.0001"),
             "m": f["method"], "v": f["model_version"], "e": f["explanation"]})


def explain(p: dict, base: Scenario, best: Scenario, horizon: int, floor: Decimal, comp, method: str, why: str) -> tuple[str, str]:
    stock = int(p["stock"])
    en = (f"At the current price ({p['current_price']} AZN) about {base.expected_sales:.1f} of {stock} units are expected to sell "
          f"in the {horizon} day(s) before expiry; {base.expected_unsold:.1f} units (risk {base.prob_unsold * 100:.0f}%) would "
          f"remain unsold. A {best.discount_pct:.0f}% discount ({p['original_price']} → {best.price} AZN) is expected to sell "
          f"{best.expected_sales:.1f} units and leave {best.expected_unsold:.1f}, changing expected revenue from "
          f"{base.expected_revenue} to {best.expected_revenue} AZN and the batch result from {base.expected_profit} to "
          f"{best.expected_profit} AZN. Price floor: {floor} AZN. "
          + ("No verified competitor price available." if comp is None
             else f"Lowest verified competitor price for the same package: {comp} AZN.")
          + f" Method: {method}. {why}")
    az = (f"Cari qiymətlə ({p['current_price']} AZN) son istifadə tarixinədək {horizon} gün ərzində {stock} ədəddən təxminən "
          f"{base.expected_sales:.1f} ədədin satılması gözlənilir; {base.expected_unsold:.1f} ədəd (risk "
          f"{base.prob_unsold * 100:.0f}%) satılmamış qala bilər. {best.discount_pct:.0f}% endirimlə ({p['original_price']} → "
          f"{best.price} AZN) {best.expected_sales:.1f} ədəd satış və {best.expected_unsold:.1f} ədəd qalıq gözlənilir; "
          f"gözlənilən gəlir {base.expected_revenue}-dən {best.expected_revenue} AZN-ə, partiyanın nəticəsi "
          f"{base.expected_profit}-dən {best.expected_profit} AZN-ə dəyişir. Minimum qiymət: {floor} AZN. "
          + ("Təsdiqlənmiş rəqib qiyməti yoxdur." if comp is None
             else f"Eyni qablaşma üçün ən aşağı təsdiqlənmiş rəqib qiyməti: {comp} AZN.")
          + f" Metod: {method}.")
    return en, az


def _to_scenario(row: dict) -> Scenario:
    return Scenario(float(row["discount_pct"]), Decimal(str(row["price"])).quantize(Decimal("0.01")),
                    float(row["expected_sales"]), float(row["expected_unsold"]), float(row["prob_unsold"]),
                    _d(row["expected_revenue"], "0.01"), _d(row["expected_profit"], "0.01"))


def generate(db: Db, actor: AuthUser | None) -> dict:
    s = Settings(db)
    ref = dt.date.today()
    candidate_days = s.int("pricing.candidate_days")
    window = db.all(CANDIDATE_SQL + """ WHERE p.active AND p.expiration_date BETWEEN %(r)s AND %(e)s""",
                    {"r": ref, "e": ref + dt.timedelta(days=FORECAST_WINDOW_DAYS)})
    skipped: dict[str, int] = {}
    forecasts = created = no_change = 0
    context.refresh_traffic_from_pos(db)
    ctx = context.forecast_context(db, ref, FORECAST_WINDOW_DAYS + 1)   # weather + expected customers per day
    slots = context.parse_slots(s.get("pricing.time_slots"))
    profile = context.slot_profile(db, slots, ref)                      # traffic share per slot, weekday/weekend

    # 1) forecasts at the current price for every sellable product near expiry - including boycott-restricted
    #    ones (forecasting is allowed; discounting is not)
    for p in window:
        if int(p["stock"]) <= 0:
            continue
        f = ml_service.predict(ml_service.product_input(db, p, competitors.comparable_package_price(db, p), ref, ctx))
        _store_prediction(db, p, ref, {"horizon_days": f.horizon_days, "daily": f.expected_daily, "sales": f.expected_sold,
                                       "unsold": f.expected_unsold, "prob": f.prob_unsold, "method": f.method,
                                       "model_version": f.model_version, "explanation": f.explanation},
                          current_discount(p), p["current_price"])
        forecasts += 1

    # 2) discount optimisation only for products that pass every pricing guard
    candidates = [p for p in window if p["expiration_date"] <= ref + dt.timedelta(days=candidate_days)]
    for p in candidates:
        block = guard(p, s, ref)
        if block:
            skipped[block] = skipped.get(block, 0) + 1
            continue
        c = constraints(p, s)
        grid = discount_grid(c)
        cur = current_discount(p)
        if cur > 0 and cur not in grid:
            grid.append(cur)
        if len(grid) <= 1:
            skipped["FLOOR_PREVENTS_DISCOUNT"] = skipped.get("FLOOR_PREVENTS_DISCOUNT", 0) + 1
            continue
        comp = competitors.comparable_package_price(db, p)
        rows = ml_service.scenarios(ml_service.product_input(db, p, comp, ref, ctx), grid)
        rec = _build(p, rows, c, comp, ref, ctx.get(ref.isoformat()), slots, profile)
        if rec is None:
            no_change += 1
            continue
        db.exec("UPDATE price_recommendations SET status = 'SUPERSEDED' WHERE product_id = %(p)s AND status = 'PENDING'",
                {"p": p["id"]})
        db.exec("""INSERT INTO price_recommendations (product_id, original_price, current_price, recommended_price,
                     recommended_discount_pct, stock_at_recommendation, days_to_expiry, expected_sales, expected_remaining,
                     expected_revenue, expected_profit, baseline_revenue, baseline_remaining, competitor_unit_price,
                     scenarios_json, explanation_en, explanation_az, method, slot_schedule_json, context_json)
                   VALUES (%(product_id)s, %(original_price)s, %(current_price)s, %(recommended_price)s, %(recommended_discount_pct)s,
                     %(stock)s, %(days_to_expiry)s, %(expected_sales)s, %(expected_remaining)s, %(expected_revenue)s,
                     %(expected_profit)s, %(baseline_revenue)s, %(baseline_remaining)s, %(competitor)s, %(scenarios)s,
                     %(en)s, %(az)s, %(method)s, %(slots)s, %(ctx)s)""", rec)
        created += 1
    if created:
        notify(db, "NEW_RECOMMENDATION", "INFO", "MANAGER", None, f"{created} new AI price recommendations",
               f"{created} yeni AI qiymət tövsiyəsi", "Review and approve them in the AI Recommendation Center.",
               "AI Tövsiyə Mərkəzində nəzərdən keçirin və təsdiqləyin.")
    audit(db, actor, "RECOMMENDATIONS_GENERATED", "PRICE_RECOMMENDATION", None,
          {"created": created, "skipped": skipped, "forecasts": forecasts})
    return {"candidates": len(candidates), "forecasts": forecasts, "created": created, "noChangeNeeded": no_change,
            "skipped": skipped,
            "note": "Boycott-restricted and expired products are never sent to the optimiser." if skipped else None}


def context_text(today_ctx: dict | None, ref: dt.date) -> tuple[str, str, dict]:
    c = today_ctx or {}
    weekend = ref.isoweekday() >= 6
    info = {"date": ref.isoformat(), "weekend": weekend, "tempC": c.get("temp_c"), "precipMm": c.get("precip_mm"),
            "customersIdx": None if c.get("customers_idx") is None else round(c["customers_idx"], 2)}
    en, az = [("Weekend" if weekend else "Weekday")], [("Həftə sonu" if weekend else "Həftə içi")]
    if info["tempC"] is not None:
        en.append(f"weather {info['tempC']:.0f}°C, rain {info['precipMm'] or 0:.0f} mm")
        az.append(f"hava {info['tempC']:.0f}°C, yağış {info['precipMm'] or 0:.0f} mm")
    else:
        en.append("no weather data (neutral)")
        az.append("hava məlumatı yoxdur (neytral)")
    if info["customersIdx"] is not None:
        en.append(f"expected customers {info['customersIdx'] * 100:.0f}% of normal")
        az.append(f"gözlənilən müştəri sayı normalın {info['customersIdx'] * 100:.0f}%-i")
    return "Context: " + ", ".join(en) + ".", "Şərait: " + ", ".join(az) + ".", info


def _build(p: dict, rows: list[dict], c: Constraints, comp, ref: dt.date, today_ctx=None, slots=None,
           profile=None) -> dict | None:
    scen = [_to_scenario(r) for r in rows]
    decision = choose(scen, c)
    cur = current_discount(p)
    if decision is None or decision.chosen.discount_pct <= cur + 1e-6:
        return None
    best = decision.chosen
    base = next((x for x in scen if abs(x.discount_pct - cur) < 1e-6), decision.baseline)
    if base is None:
        return None
    method = rows[0]["method"]
    en, az = explain(p, base, best, rows[0]["horizon_days"], c.floor_price(), comp, method, rows[0]["explanation"])
    cen, caz, info = context_text(today_ctx, ref)
    schedule = []
    if slots:
        shares = (profile or {}).get(ref.isoweekday() >= 6) or [None] * len(slots)
        schedule = context.slot_schedule(best.discount_pct, Decimal(str(p["original_price"])), c.floor_price(), slots,
                                         shares, c.min_discount_pct, c.max_discount_pct, c.step_pct)
    if schedule:
        busy = max(schedule, key=lambda x: x["trafficShare"] or 0)
        quiet = min(schedule, key=lambda x: x["trafficShare"] or 1)
        en += (f" {cen} Time slots: {quiet['slot']} is the quietest ({quiet['discountPct']:.0f}% off), "
               f"{busy['slot']} the busiest ({busy['discountPct']:.0f}% off).")
        az += (f" {caz} Saat aralıqları: ən sakit {quiet['slot']} ({quiet['discountPct']:.0f}% endirim), "
               f"ən sıx {busy['slot']} ({busy['discountPct']:.0f}% endirim).")
    else:
        en += " " + cen
        az += " " + caz
    return {"product_id": p["id"], "original_price": p["original_price"], "current_price": p["current_price"],
            "recommended_price": best.price, "recommended_discount_pct": _d(best.discount_pct, "0.01"),
            "stock": int(p["stock"]), "days_to_expiry": (p["expiration_date"] - ref).days,
            "expected_sales": _d(best.expected_sales), "expected_remaining": _d(best.expected_unsold),
            "expected_revenue": best.expected_revenue, "expected_profit": best.expected_profit,
            "baseline_revenue": base.expected_revenue, "baseline_remaining": _d(base.expected_unsold),
            "competitor": comp, "scenarios": json.dumps(rows, default=jdefault), "en": en, "az": az, "method": method,
            "slots": json.dumps(schedule, default=jdefault), "ctx": json.dumps(info, default=jdefault)}


# ------------------------------------------------------------------ listing
REC_SELECT = """
SELECT r.*, p.name AS product_name, b.name AS brand_name, c.name AS category_name, p.boycott_status, p.expiration_date
FROM price_recommendations r JOIN products p ON p.id = r.product_id JOIN categories c ON c.id = p.category_id
LEFT JOIN brands b ON b.id = p.brand_id
"""


def to_dto(r: dict) -> dict:
    try:
        scen = json.loads(r["scenarios_json"])
    except (TypeError, ValueError):
        scen = []
    return {"id": r["id"], "productId": r["product_id"], "productName": r["product_name"], "brand": r["brand_name"],
            "category": r["category_name"], "boycottStatus": r["boycott_status"], "stock": r["stock_at_recommendation"],
            "expirationDate": r["expiration_date"], "daysToExpiry": r["days_to_expiry"], "originalPrice": r["original_price"],
            "currentPrice": r["current_price"], "recommendedPrice": r["recommended_price"],
            "recommendedDiscountPct": r["recommended_discount_pct"], "expectedSales": r["expected_sales"],
            "expectedRemaining": r["expected_remaining"], "expectedRevenue": r["expected_revenue"],
            "expectedProfit": r["expected_profit"], "baselineRevenue": r["baseline_revenue"],
            "baselineRemaining": r["baseline_remaining"], "competitorUnitPrice": r["competitor_unit_price"],
            "method": r["method"], "explanationEn": r["explanation_en"], "explanationAz": r["explanation_az"],
            "scenarios": scen, "status": r["status"], "finalDiscountPct": r["final_discount_pct"], "finalPrice": r["final_price"],
            "decidedAt": r["decided_at"], "decisionNote": r["decision_note"], "createdAt": r["created_at"],
            "slotSchedule": _json(r.get("slot_schedule_json"), []), "context": _json(r.get("context_json"), None)}


def _json(v, default):
    try:
        return json.loads(v) if v else default
    except (TypeError, ValueError):
        return default


def list_recs(db: Db, status: str) -> list[dict]:
    if status.upper() == "ALL":
        rows = db.all(REC_SELECT + " ORDER BY r.created_at DESC LIMIT 100")
    else:
        st = status.upper()
        if st not in ("PENDING", "APPROVED", "REJECTED", "MODIFIED", "SUPERSEDED", "CANCELLED"):
            raise ApiError.bad("BAD_REQUEST", "Unknown status")
        # defence in depth: a boycott-restricted product never appears as a pending discount
        extra = " AND p.boycott_status NOT IN ('RESTRICTED', 'FLAGGED')" if st == "PENDING" else ""
        rows = db.all(REC_SELECT + " WHERE r.status = %(s)s" + extra + " ORDER BY r.created_at DESC", {"s": st})
    return [to_dto(r) for r in rows]


def _get(db: Db, rec_id: int) -> dict:
    r = db.one(REC_SELECT + " WHERE r.id = %(id)s", {"id": rec_id})
    if r is None:
        raise ApiError.not_found("Recommendation")
    return r


# ------------------------------------------------------------------ decisions
def approve(db: Db, rec_id: int, modified_pct: float | None, note: str | None, actor: AuthUser) -> dict:
    r = _get(db, rec_id)
    if r["status"] != "PENDING":
        raise ApiError.conflict("NOT_PENDING", "Recommendation is no longer pending")
    s = Settings(db)
    ref = dt.date.today()
    p = db.one(CANDIDATE_SQL + " WHERE p.id = %(id)s FOR UPDATE OF p", {"id": r["product_id"]})
    # re-check at approval time: the product may have expired or become boycott-restricted since
    block = guard(p, s, ref)
    if block:
        raise ApiError.conflict("PRICING_RESTRICTED", f"This product can no longer be discounted: {block}")
    c = constraints(p, s)
    discount = float(r["recommended_discount_pct"]) if modified_pct is None else float(modified_pct)
    new_price = price_for(p["original_price"], discount)
    if modified_pct is not None:
        if not c.min_discount_pct - 1e-9 <= discount <= c.max_discount_pct + 1e-9:
            raise ApiError.bad("DISCOUNT_OUT_OF_RANGE",
                               f"Discount must be between {c.min_discount_pct:.0f}% and {c.max_discount_pct:.0f}%")
        if new_price < c.floor_price():
            raise ApiError.bad("BELOW_PRICE_FLOOR", f"Price {new_price} is below the floor {c.floor_price()}")
    db.exec("UPDATE products SET current_price = %(n)s, updated_at = now() WHERE id = %(id)s", {"n": new_price, "id": p["id"]})
    db.exec("""INSERT INTO price_history (product_id, old_price, new_price, discount_pct, reason, recommendation_id, changed_by)
               VALUES (%(p)s, %(o)s, %(n)s, %(d)s, 'RECOMMENDATION', %(r)s, %(u)s)""",
            {"p": p["id"], "o": p["current_price"], "n": new_price, "d": _d(discount, "0.01"), "r": rec_id, "u": actor.id})
    db.exec("""UPDATE price_recommendations SET status = %(s)s, final_discount_pct = %(d)s, final_price = %(n)s,
               decided_by = %(u)s, decided_at = now(), decision_note = %(note)s WHERE id = %(id)s""",
            {"s": "APPROVED" if modified_pct is None else "MODIFIED", "d": _d(discount, "0.01"), "n": new_price,
             "u": actor.id, "note": note, "id": rec_id})
    # store the forecast for the price actually applied, so accuracy can be measured later
    try:
        rows = json.loads(r["scenarios_json"])
        match = next((x for x in rows if abs(float(x["discount_pct"]) - discount) < 1e-6), None)
        if match is None:
            match = ml_service.scenarios(ml_service.product_input(db, p, None, ref), [discount])[0]
        h = int(match["horizon_days"])
        _store_prediction(db, p, ref, {"horizon_days": h, "daily": match["expected_sales"] / h if h else 0,
                                       "sales": match["expected_sales"], "unsold": match["expected_unsold"],
                                       "prob": match["prob_unsold"], "method": match["method"],
                                       "model_version": match.get("model_version"),
                                       "explanation": "Forecast at approved price"}, discount, new_price)
    except Exception as exc:
        log.warning("Could not record applied-price forecast: %s", exc)
    audit(db, actor, "RECOMMENDATION_APPROVED" if modified_pct is None else "RECOMMENDATION_MODIFIED",
          "PRICE_RECOMMENDATION", rec_id, {"product": p["id"], "oldPrice": p["current_price"], "newPrice": new_price})
    return to_dto(_get(db, rec_id))


def reject(db: Db, rec_id: int, note: str | None, actor: AuthUser) -> dict:
    r = _get(db, rec_id)
    if r["status"] != "PENDING":
        raise ApiError.conflict("NOT_PENDING", "Recommendation is no longer pending")
    db.exec("""UPDATE price_recommendations SET status = 'REJECTED', decided_by = %(u)s, decided_at = now(),
               decision_note = %(n)s WHERE id = %(id)s""", {"u": actor.id, "n": note, "id": rec_id})
    audit(db, actor, "RECOMMENDATION_REJECTED", "PRICE_RECOMMENDATION", rec_id, {"note": note})
    return to_dto(_get(db, rec_id))


def reset_price(db: Db, product_id: int, actor: AuthUser) -> None:
    p = db.one("SELECT original_price, current_price FROM products WHERE id = %(id)s", {"id": product_id})
    if p is None:
        raise ApiError.not_found("Product")
    if p["current_price"] == p["original_price"]:
        return
    db.exec("""INSERT INTO price_history (product_id, old_price, new_price, reason, changed_by)
               VALUES (%(p)s, %(o)s, %(n)s, 'RESET', %(u)s)""",
            {"p": product_id, "o": p["current_price"], "n": p["original_price"], "u": actor.id})
    db.exec("UPDATE products SET current_price = original_price, updated_at = now() WHERE id = %(id)s", {"id": product_id})
    audit(db, actor, "PRICE_RESET", "PRODUCT", product_id, {"price": p["original_price"]})


def cancel_invalid_pending(db: Db) -> int:
    s, ref, n = Settings(db), dt.date.today(), 0
    for r in db.all("""SELECT r.id, p.expiration_date, p.boycott_status, p.active, COALESCE(i.quantity, 0) AS stock
                       FROM price_recommendations r JOIN products p ON p.id = r.product_id
                       LEFT JOIN inventory i ON i.product_id = p.id WHERE r.status = 'PENDING'"""):
        block = guard(r, s, ref)
        if block:
            db.exec("UPDATE price_recommendations SET status = 'CANCELLED', decision_note = %(n)s WHERE id = %(id)s",
                    {"n": f"Cancelled automatically: {block}", "id": r["id"]})
            n += 1
    return n


# ------------------------------------------------------------------ accuracy
def evaluate_past_predictions(db: Db) -> int:
    """Fills actual sales (capped by stock) for predictions whose window has fully passed."""
    return db.exec("""
        UPDATE ml_predictions m SET evaluated_at = now(), actual_total_sales = LEAST(m.stock_at_prediction, (
            SELECT COALESCE(sum(h.quantity_sold), 0) FROM historical_sales h WHERE h.product_id = m.product_id
            AND h.sale_date BETWEEN m.prediction_date AND m.prediction_date + m.horizon_days - 1))
        WHERE NOT m.superseded AND m.actual_total_sales IS NULL AND m.horizon_days > 0
          AND m.prediction_date + m.horizon_days - 1 < CURRENT_DATE""")


def accuracy(db: Db) -> dict:
    evaluate_past_predictions(db)
    summary = db.all("""SELECT method, count(*) AS n, round(avg(abs(predicted_total_sales - actual_total_sales)), 3)::float AS mae,
                               round(sqrt(avg(power(predicted_total_sales - actual_total_sales, 2))), 3)::float AS rmse,
                               round(avg(CASE WHEN actual_total_sales > 0 THEN abs(predicted_total_sales - actual_total_sales)
                                   / actual_total_sales * 100 END), 2)::float AS mape,
                               round(avg(predicted_total_sales - actual_total_sales), 3)::float AS bias
                        FROM ml_predictions WHERE actual_total_sales IS NOT NULL GROUP BY method ORDER BY method""")
    recent = db.all("""SELECT m.id, m.product_id AS "productId", p.name AS "productName", p.boycott_status AS "boycottStatus",
                              m.prediction_date AS "predictionDate", m.horizon_days AS "horizonDays", m.method,
                              m.predicted_total_sales AS predicted, m.actual_total_sales AS actual
                       FROM ml_predictions m JOIN products p ON p.id = m.product_id
                       WHERE m.actual_total_sales IS NOT NULL ORDER BY m.evaluated_at DESC LIMIT 200""")
    open_n = db.val("SELECT count(*) FROM ml_predictions WHERE actual_total_sales IS NULL AND NOT superseded")
    return {"summary": summary, "recent": recent, "openPredictions": open_n}
