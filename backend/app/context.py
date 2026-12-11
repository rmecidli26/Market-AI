"""Store context for pricing: weather (Open-Meteo or uploaded), customer traffic (POS or uploaded) and
time-of-day slots. Everything here is computed from recorded data; nothing is invented.
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import math
import urllib.parse
import urllib.request
from decimal import ROUND_CEILING, Decimal

import pandas as pd

from .core import Settings
from .db import Db

log = logging.getLogger(__name__)
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
DAILY_VARS = "temperature_2m_max,temperature_2m_min,precipitation_sum"


# ------------------------------------------------------------------ weather (Open-Meteo, free, no API key)
def _get_json(url: str, params: dict) -> dict:
    with urllib.request.urlopen(url + "?" + urllib.parse.urlencode(params), timeout=8) as r:  # noqa: S310 (fixed https host)
        return json.loads(r.read().decode())


def _store_weather(db: Db, data: dict, source: str) -> int:
    d = data.get("daily") or {}
    n = 0
    for day, tmax, tmin, rain in zip(d.get("time", []), d.get("temperature_2m_max", []), d.get("temperature_2m_min", []),
                                     d.get("precipitation_sum", [])):
        if tmax is None or tmin is None:
            continue
        n += db.exec("""INSERT INTO daily_context (context_date, temp_c, precip_mm, source)
                        VALUES (%(d)s, %(t)s, %(p)s, %(s)s)
                        ON CONFLICT (context_date) DO UPDATE SET temp_c = EXCLUDED.temp_c, precip_mm = EXCLUDED.precip_mm,
                          updated_at = now()
                        WHERE daily_context.source NOT IN ('IMPORT', 'MANUAL') OR daily_context.temp_c IS NULL""",
                     {"d": day, "t": round((tmax + tmin) / 2, 1), "p": rain or 0, "s": source})
    return n


def refresh_weather(db: Db, backfill_days: int = 400) -> dict:
    """16-day forecast + real past weather for days that have sales but no weather yet."""
    s = Settings(db)
    if not s.bool("weather.enabled"):
        return {"enabled": False}
    loc = {"latitude": s.get("store.latitude"), "longitude": s.get("store.longitude"), "timezone": "auto",
           "daily": DAILY_VARS}
    out = {"enabled": True, "forecastDays": 0, "historyDays": 0, "error": None}
    try:
        out["forecastDays"] = _store_weather(db, _get_json(FORECAST_URL, {**loc, "forecast_days": 16}), "OPEN_METEO")
        gap = db.one("""SELECT min(h.sale_date) AS a, max(h.sale_date) AS b FROM historical_sales h
                        LEFT JOIN daily_context x ON x.context_date = h.sale_date
                        WHERE NOT h.is_synthetic AND x.temp_c IS NULL AND h.sale_date >= CURRENT_DATE - %(n)s""",
                     {"n": backfill_days})
        if gap and gap["a"]:
            end = min(gap["b"], dt.date.today() - dt.timedelta(days=2))  # the archive lags a few days
            if end >= gap["a"]:
                out["historyDays"] = _store_weather(db, _get_json(ARCHIVE_URL, {**loc, "start_date": gap["a"].isoformat(),
                                                                                "end_date": end.isoformat()}), "OPEN_METEO")
    except Exception as exc:  # offline or blocked: the model then uses neutral weather values
        out["error"] = str(exc)
        log.warning("Weather refresh failed: %s", exc)
    return out


# ------------------------------------------------------------------ customer traffic from the till
def refresh_traffic_from_pos(db: Db, days: int = 60) -> int:
    """Counts receipts per hour from recorded sales (real POS data) into hourly_traffic / daily_context."""
    n = db.exec("""INSERT INTO hourly_traffic (traffic_date, hour, customers, source)
                   SELECT sold_at::date, EXTRACT(HOUR FROM sold_at)::int, count(*), 'POS'
                   FROM sales WHERE sold_at >= CURRENT_DATE - %(n)s GROUP BY 1, 2
                   ON CONFLICT (traffic_date, hour) DO UPDATE SET customers = EXCLUDED.customers
                   WHERE hourly_traffic.source = 'POS'""", {"n": days})
    db.exec("""INSERT INTO daily_context (context_date, customers, source)
               SELECT traffic_date, sum(customers), 'POS' FROM hourly_traffic
               WHERE source = 'POS' AND traffic_date >= CURRENT_DATE - %(n)s GROUP BY 1
               ON CONFLICT (context_date) DO UPDATE SET customers = EXCLUDED.customers, updated_at = now()
               WHERE daily_context.source IN ('POS', 'OPEN_METEO')""", {"n": days})
    return n


# ------------------------------------------------------------------ features for the model
def context_frame(db: Db) -> pd.DataFrame:
    """date -> temp_c, precip_mm, customers_idx (customers / trailing 28-day mean, past days only)."""
    rows = db.all("SELECT context_date, temp_c, precip_mm, customers FROM daily_context ORDER BY context_date")
    if not rows:
        return pd.DataFrame(columns=["sale_date", "temp_c", "precip_mm", "customers_idx"])
    df = pd.DataFrame(rows).rename(columns={"context_date": "sale_date"})
    df["sale_date"] = pd.to_datetime(df["sale_date"])
    for c in ("temp_c", "precip_mm", "customers"):
        df[c] = pd.to_numeric(df[c], errors="coerce").astype(float)
    base = df["customers"].shift(1).rolling(28, min_periods=7).mean()
    df["customers_idx"] = (df["customers"] / base).clip(0.2, 3.0)
    return df[["sale_date", "temp_c", "precip_mm", "customers_idx"]]


def forecast_context(db: Db, start: dt.date, days: int) -> dict:
    """Expected context per future day: stored weather forecast + typical customers for that weekday."""
    weather = {r["context_date"]: r for r in db.all(
        "SELECT context_date, temp_c, precip_mm FROM daily_context WHERE context_date BETWEEN %(a)s AND %(b)s",
        {"a": start, "b": start + dt.timedelta(days=days)})}
    hist = db.all("""SELECT EXTRACT(ISODOW FROM context_date)::int AS dow, avg(customers)::float AS c
                     FROM daily_context WHERE customers IS NOT NULL AND context_date >= %(a)s AND context_date < %(b)s
                     GROUP BY 1""", {"a": start - dt.timedelta(days=56), "b": start})
    level = db.val("""SELECT avg(customers)::float FROM daily_context WHERE customers IS NOT NULL
                      AND context_date >= %(a)s AND context_date < %(b)s""", {"a": start - dt.timedelta(days=28), "b": start})
    by_dow = {r["dow"]: r["c"] for r in hist}
    out = {}
    for i in range(days + 1):
        day = start + dt.timedelta(days=i)
        w = weather.get(day) or {}
        c = by_dow.get(day.isoweekday())
        out[day.isoformat()] = {"temp_c": None if w.get("temp_c") is None else float(w["temp_c"]),
                                "precip_mm": None if w.get("precip_mm") is None else float(w["precip_mm"]),
                                "customers_idx": (c / level) if c and level else None}
    return out


# ------------------------------------------------------------------ time-of-day slots
def parse_slots(spec: str) -> list[tuple[int, int]]:
    slots = []
    for part in (spec or "").split(","):
        try:
            a, b = (int(x) for x in part.strip().split("-"))
            if 0 <= a < b <= 24:
                slots.append((a, b))
        except ValueError:
            continue
    return slots or [(8, 12), (12, 16), (16, 20), (20, 23)]


def slot_profile(db: Db, slots: list[tuple[int, int]], ref: dt.date) -> dict:
    """Share of customers per slot, separately for weekdays and weekends (last 8 weeks)."""
    rows = db.all("""SELECT (EXTRACT(ISODOW FROM traffic_date) >= 6) AS weekend, hour, sum(customers)::float AS c
                     FROM hourly_traffic WHERE traffic_date >= %(a)s AND traffic_date < %(b)s GROUP BY 1, 2""",
                  {"a": ref - dt.timedelta(days=56), "b": ref})
    prof = {}
    for weekend in (False, True):
        hours = {r["hour"]: r["c"] for r in rows if r["weekend"] == weekend}
        total = sum(sum(hours.get(h, 0) for h in range(a, b)) for a, b in slots)
        prof[weekend] = [(sum(hours.get(h, 0) for h in range(a, b)) / total) if total else None for a, b in slots]
    return prof


def slot_schedule(discount_pct: float, original_price: Decimal, floor: Decimal, slots: list[tuple[int, int]],
                  shares: list[float | None], min_pct: float, max_pct: float, step: float) -> list[dict]:
    """Spreads the day's recommended discount over time slots: busy slots get a smaller discount, quiet slots a
    larger one (sqrt of the traffic ratio), always on the discount grid, within the limits and above the floor."""
    if discount_pct <= 0:
        return []
    known = [s for s in shares if s]
    avg = (sum(known) / len(known)) if known else None
    out = []
    for (a, b), share in zip(slots, shares):
        d = discount_pct
        if share and avg:
            d = discount_pct * math.sqrt(avg / share)
        d = max(min_pct, min(max_pct, round(d / step) * step if step else d))
        price = (original_price * Decimal(str(1 - d / 100))).quantize(Decimal("0.01"), ROUND_CEILING)
        while price < floor and d > 0:  # never at or below the cost floor
            d = max(0.0, d - (step or 1))
            price = (original_price * Decimal(str(1 - d / 100))).quantize(Decimal("0.01"), ROUND_CEILING)
        out.append({"slot": f"{a:02d}:00-{b:02d}:00", "trafficShare": None if share is None else round(share, 3),
                    "discountPct": round(d, 1), "price": price})
    return out
