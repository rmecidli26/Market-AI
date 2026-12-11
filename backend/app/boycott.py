"""Boycott database: matching products, admin CRUD, review queue and feed refresh."""
from __future__ import annotations

import json
import logging
import urllib.request
from pathlib import Path

from .boycott_matcher import Entry, Facts, Matcher, Policy, Result
from .config import settings as env
from .core import Settings, audit, notify
from .db import Db
from .errors import ApiError
from .normalize import clean_display_name, normalize
from .schemas import BrandRequest, SourceRequest
from .security import AuthUser

log = logging.getLogger(__name__)


# ================================================================== matching
def build_matcher(db: Db) -> Matcher:
    brands = db.all("SELECT id, brand_name, category, verification_status, active FROM boycott_brands")
    aliases, rels, prefixes = {}, {}, {}
    for r in db.all("SELECT boycott_brand_id AS b, alias FROM boycott_brand_aliases"):
        aliases.setdefault(r["b"], []).append(r["alias"])
    for r in db.all("SELECT boycott_brand_id AS b, related_name, relationship_type FROM boycott_brand_relationships"):
        rels.setdefault(r["b"], {}).setdefault(r["related_name"], r["relationship_type"])
    for r in db.all("SELECT boycott_brand_id AS b, prefix FROM boycott_barcode_prefixes"):
        prefixes.setdefault(r["b"], []).append(r["prefix"])
    entries = [Entry(b["id"], b["brand_name"], b["category"], b["verification_status"], b["active"],
                     tuple(aliases.get(b["id"], [])), rels.get(b["id"], {}), tuple(prefixes.get(b["id"], [])))
               for b in brands]
    s = Settings(db)
    return Matcher(entries, Policy(frozenset(s.restricted_categories()), s.float("boycott.fuzzy_threshold")))


_PRODUCT_FACTS = """SELECT p.id, p.name, p.barcode, p.boycott_status, p.boycott_override, b.name AS brand,
                           b.parent_company FROM products p LEFT JOIN brands b ON b.id = p.brand_id"""


def apply(db: Db, product: dict, matcher: Matcher) -> str:
    r = matcher.evaluate(Facts(product["brand"], product["parent_company"], product["name"], product["barcode"]))
    status = r.status
    override = product["boycott_override"]
    if override == "FORCE_RESTRICTED":
        status = "RESTRICTED"
    elif override == "FORCE_CLEAR":
        status = "CLEAR"
    params = {"id": product["id"], "s": status}
    if r.match:
        db.exec("""UPDATE products SET boycott_status = %(s)s, boycott_brand_id = %(b)s, boycott_match_type = %(t)s,
                   boycott_match_reason = %(why)s, updated_at = now() WHERE id = %(id)s""",
                {**params, "b": r.match.entry.id, "t": r.match.match_type, "why": (r.reason or "")[:600]})
    elif override is None:
        db.exec("""UPDATE products SET boycott_status = %(s)s, boycott_brand_id = NULL, boycott_match_type = NULL,
                   boycott_match_reason = NULL, updated_at = now() WHERE id = %(id)s""", params)
    else:
        db.exec("UPDATE products SET boycott_status = %(s)s, updated_at = now() WHERE id = %(id)s", params)

    # boycott has the highest exclusion priority: a boycott product never keeps a discount, whatever set it
    if status in ("RESTRICTED", "FLAGGED"):
        cur = db.one("SELECT current_price, original_price FROM products WHERE id = %(id)s", {"id": product["id"]})
        if cur and cur["current_price"] < cur["original_price"]:
            db.exec("UPDATE products SET current_price = original_price, price_source = 'MANUAL' WHERE id = %(id)s",
                    {"id": product["id"]})
            db.exec("""INSERT INTO price_history (product_id, old_price, new_price, discount_pct, reason)
                       VALUES (%(id)s, %(o)s, %(n)s, 0, 'BOYCOTT')""",
                    {"id": product["id"], "o": cur["current_price"], "n": cur["original_price"]})

    if status == "UNDER_REVIEW" and r.match:
        created = db.val("""INSERT INTO boycott_match_reviews (product_id, boycott_brand_id, match_type, confidence, matched_text)
                            VALUES (%(p)s, %(b)s, %(t)s, %(c)s, %(m)s)
                            ON CONFLICT (product_id, boycott_brand_id) WHERE status = 'PENDING' DO NOTHING RETURNING id""",
                         {"p": product["id"], "b": r.match.entry.id, "t": r.match.match_type,
                          "c": round(r.match.confidence, 3), "m": (r.match.matched_text or "")[:300]})
        if created:
            notify(db, "BOYCOTT_REVIEW", "WARNING", "ADMIN", product["id"],
                   f"Boycott match needs review: {product['name']}", f"Boykot uyğunluğu yoxlanılmalıdır: {product['name']}",
                   f"{r.reason}. Confirm or dismiss in Boycott Database > Review queue.",
                   f"{r.reason}. Boykot Bazası > Yoxlama növbəsində təsdiqləyin və ya rədd edin.",
                   f"BOYCOTT_REVIEW:{product['id']}:{r.match.entry.id}")
    return status


def evaluate_product(db: Db, product_id: int, matcher: Matcher | None = None) -> str:
    row = db.one(_PRODUCT_FACTS + " WHERE p.id = %(id)s", {"id": product_id})
    if row is None:
        raise ApiError.not_found("Product")
    return apply(db, row, matcher or build_matcher(db))


def reevaluate_all(db: Db) -> dict[str, int]:
    m = build_matcher(db)
    counts: dict[str, int] = {}
    for row in db.all(_PRODUCT_FACTS):
        s = apply(db, row, m)
        counts[s] = counts.get(s, 0) + 1
    log.info("Boycott re-evaluation: %s", counts)
    return counts


def preview(matcher: Matcher, brand: str | None, name: str | None, barcode: str | None) -> Result:
    return matcher.evaluate(Facts(brand, None, name, barcode))


# ================================================================== queries / DTOs
def _source_dto(r: dict | None) -> dict | None:
    if not r or r.get("id") is None:
        return None
    return {"id": r["id"], "title": r["title"], "url": r["url"], "publisher": r["publisher"],
            "sourceType": r["source_type"], "publishedDate": r["published_date"],
            "accessedDate": r["accessed_date"], "notes": r["notes"]}


def list_brands(db: Db, brand_id: int | None = None) -> list[dict]:
    where = "WHERE bb.id = %(id)s" if brand_id else ""
    rows = db.all(f"""SELECT bb.*, s.id AS s_id, s.title AS s_title, s.url AS s_url, s.publisher AS s_publisher,
                             s.source_type AS s_source_type, s.published_date AS s_published_date,
                             s.accessed_date AS s_accessed_date, s.notes AS s_notes
                      FROM boycott_brands bb LEFT JOIN boycott_sources s ON s.id = bb.primary_source_id {where}
                      ORDER BY bb.brand_name""", {"id": brand_id})
    if not rows:
        return []
    restricted = Settings(db).restricted_categories()
    ids = [r["id"] for r in rows]
    aliases, rels, prefixes, sources = {}, {}, {}, {}
    for a in db.all("SELECT boycott_brand_id AS b, alias FROM boycott_brand_aliases WHERE boycott_brand_id = ANY(%(ids)s) ORDER BY alias", {"ids": ids}):
        aliases.setdefault(a["b"], []).append(a["alias"])
    for r in db.all("""SELECT r.boycott_brand_id AS b, r.related_name, r.relationship_type, s.url FROM boycott_brand_relationships r
                       LEFT JOIN boycott_sources s ON s.id = r.source_id WHERE r.boycott_brand_id = ANY(%(ids)s)
                       ORDER BY r.related_name""", {"ids": ids}):
        rels.setdefault(r["b"], []).append({"name": r["related_name"], "type": r["relationship_type"], "sourceUrl": r["url"]})
    for p in db.all("SELECT boycott_brand_id AS b, prefix, verified_source FROM boycott_barcode_prefixes WHERE boycott_brand_id = ANY(%(ids)s)", {"ids": ids}):
        prefixes.setdefault(p["b"], []).append({"prefix": p["prefix"], "verifiedSource": p["verified_source"]})
    for s in db.all("""SELECT bs.boycott_brand_id AS b, s.* FROM boycott_brand_sources bs JOIN boycott_sources s ON s.id = bs.source_id
                       WHERE bs.boycott_brand_id = ANY(%(ids)s)""", {"ids": ids}):
        sources.setdefault(s["b"], []).append(_source_dto(s))
    out = []
    for r in rows:
        primary = _source_dto({k[2:]: v for k, v in r.items() if k.startswith("s_")})
        out.append({
            "id": r["id"], "brandName": r["brand_name"], "parentCompany": r["parent_company"], "category": r["category"],
            "reason": r["reason"], "evidenceNote": r["evidence_note"], "verificationStatus": r["verification_status"],
            "active": r["active"], "origin": r["origin"], "dateVerified": r["date_verified"], "lastUpdated": r["last_updated"],
            "primarySource": primary, "sources": sources.get(r["id"], []), "aliases": aliases.get(r["id"], []),
            "relationships": rels.get(r["id"], []), "barcodePrefixes": prefixes.get(r["id"], []),
            "restrictsPricing": r["active"] and r["verification_status"] == "VERIFIED" and r["category"] in restricted,
        })
    return out


def get_brand(db: Db, brand_id: int) -> dict:
    rows = list_brands(db, brand_id)
    if not rows:
        raise ApiError.not_found("Boycott entry")
    return rows[0]


def list_sources(db: Db) -> list[dict]:
    return [_source_dto(r) for r in db.all("SELECT * FROM boycott_sources ORDER BY publisher, title")]


def _resolve_source(db: Db, source_id: int | None, req: SourceRequest | None) -> int | None:
    if source_id is not None:
        if db.val("SELECT id FROM boycott_sources WHERE id = %(id)s", {"id": source_id}) is None:
            raise ApiError.not_found("Source")
        return source_id
    if req is None:
        return None
    existing = db.val("SELECT id FROM boycott_sources WHERE url = %(u)s", {"u": req.url})
    if existing:
        return existing
    return db.val("""INSERT INTO boycott_sources (title, url, publisher, source_type, published_date, accessed_date, notes)
                     VALUES (%(t)s, %(u)s, %(p)s, %(st)s, %(pd)s, CURRENT_DATE, %(n)s) RETURNING id""",
                  {"t": req.title, "u": req.url, "p": req.publisher, "st": req.sourceType, "pd": req.publishedDate,
                   "n": req.notes})


def create_source(db: Db, req: SourceRequest, actor: AuthUser) -> dict:
    if db.val("SELECT id FROM boycott_sources WHERE url = %(u)s", {"u": req.url}):
        raise ApiError.conflict("SOURCE_EXISTS", "A source with this URL already exists")
    sid = _resolve_source(db, None, req)
    audit(db, actor, "BOYCOTT_SOURCE_CREATED", "BOYCOTT_SOURCE", sid, {"url": req.url})
    return _source_dto(db.one("SELECT * FROM boycott_sources WHERE id = %(id)s", {"id": sid}))


def _save_brand(db: Db, brand_id: int | None, req: BrandRequest, actor: AuthUser) -> int:
    norm = normalize(req.brandName)
    if not norm:
        raise ApiError.bad("INVALID_NAME", "Brand name is empty after normalisation")
    other = db.val("SELECT id FROM boycott_brands WHERE normalized_name = %(n)s", {"n": norm})
    if other and other != brand_id:
        raise ApiError.conflict("BOYCOTT_BRAND_EXISTS", "A boycott entry for this brand already exists")
    current = db.one("SELECT * FROM boycott_brands WHERE id = %(id)s", {"id": brand_id}) if brand_id else None
    if brand_id and current is None:
        raise ApiError.not_found("Boycott entry")
    source_id = _resolve_source(db, req.primarySourceId, req.newSource) or (current or {}).get("primary_source_id")
    status = req.verificationStatus or (current or {}).get("verification_status") or "PENDING_REVIEW"
    if status == "VERIFIED" and not source_id:
        raise ApiError.bad("SOURCE_REQUIRED", "A VERIFIED entry must cite a source")
    newly_verified = status == "VERIFIED" and (current or {}).get("verification_status") != "VERIFIED"
    p = {"name": clean_display_name(req.brandName), "norm": norm, "parent": clean_display_name(req.parentCompany) or None,
         "cat": req.category, "reason": req.reason.strip(), "ev": req.evidenceNote, "src": source_id, "st": status,
         "active": req.active if req.active is not None else (current or {}).get("active", True),
         "nv": newly_verified, "uid": actor.id, "id": brand_id}
    if brand_id:
        db.exec("""UPDATE boycott_brands SET brand_name=%(name)s, normalized_name=%(norm)s, parent_company=%(parent)s,
                   category=%(cat)s, reason=%(reason)s, evidence_note=%(ev)s, primary_source_id=%(src)s,
                   verification_status=%(st)s, active=%(active)s, last_updated=now(),
                   date_verified = CASE WHEN %(nv)s THEN CURRENT_DATE ELSE date_verified END,
                   verified_by = CASE WHEN %(nv)s THEN %(uid)s ELSE verified_by END WHERE id=%(id)s""", p)
    else:
        brand_id = db.val("""INSERT INTO boycott_brands (brand_name, normalized_name, parent_company, category, reason,
                               evidence_note, primary_source_id, verification_status, active, origin, date_verified, verified_by)
                             VALUES (%(name)s, %(norm)s, %(parent)s, %(cat)s, %(reason)s, %(ev)s, %(src)s, %(st)s, %(active)s,
                               'MANUAL', CASE WHEN %(nv)s THEN CURRENT_DATE END, CASE WHEN %(nv)s THEN %(uid)s END)
                             RETURNING id""", p)
    if source_id:
        db.exec("INSERT INTO boycott_brand_sources VALUES (%(b)s, %(s)s) ON CONFLICT DO NOTHING", {"b": brand_id, "s": source_id})
    if req.aliases is not None:
        db.exec("DELETE FROM boycott_brand_aliases WHERE boycott_brand_id = %(b)s", {"b": brand_id})
        seen = {norm}
        for a in req.aliases:
            na = normalize(a)
            if na and na not in seen:
                seen.add(na)
                db.exec("INSERT INTO boycott_brand_aliases (boycott_brand_id, alias, normalized_alias) VALUES (%(b)s, %(a)s, %(n)s)",
                        {"b": brand_id, "a": clean_display_name(a), "n": na})
    if req.relationships is not None:
        db.exec("DELETE FROM boycott_brand_relationships WHERE boycott_brand_id = %(b)s", {"b": brand_id})
        seen = set()
        for r in req.relationships:
            nr = normalize(r.name)
            if nr and (nr, r.type) not in seen:
                seen.add((nr, r.type))
                db.exec("""INSERT INTO boycott_brand_relationships (boycott_brand_id, related_name, normalized_related, relationship_type)
                           VALUES (%(b)s, %(n)s, %(nn)s, %(t)s)""", {"b": brand_id, "n": clean_display_name(r.name), "nn": nr, "t": r.type})
    if req.barcodePrefixes is not None:
        db.exec("DELETE FROM boycott_barcode_prefixes WHERE boycott_brand_id = %(b)s", {"b": brand_id})
        for pr in req.barcodePrefixes:
            db.exec("INSERT INTO boycott_barcode_prefixes (boycott_brand_id, prefix, verified_source) VALUES (%(b)s, %(p)s, %(s)s)",
                    {"b": brand_id, "p": pr.prefix, "s": pr.verifiedSource})
    return brand_id


def create_brand(db: Db, req: BrandRequest, actor: AuthUser) -> dict:
    bid = _save_brand(db, None, req, actor)
    audit(db, actor, "BOYCOTT_BRAND_CREATED", "BOYCOTT_BRAND", bid, {"brand": req.brandName, "category": req.category})
    reevaluate_all(db)
    return get_brand(db, bid)


def update_brand(db: Db, brand_id: int, req: BrandRequest, actor: AuthUser) -> dict:
    before = get_brand(db, brand_id)
    _save_brand(db, brand_id, req, actor)
    audit(db, actor, "BOYCOTT_BRAND_UPDATED", "BOYCOTT_BRAND", brand_id,
          {"before": {"category": before["category"], "status": before["verificationStatus"]},
           "after": {"category": req.category, "status": req.verificationStatus}})
    reevaluate_all(db)
    return get_brand(db, brand_id)


def set_status(db: Db, brand_id: int, status: str, actor: AuthUser) -> dict:
    b = db.one("SELECT verification_status, primary_source_id FROM boycott_brands WHERE id = %(id)s", {"id": brand_id})
    if b is None:
        raise ApiError.not_found("Boycott entry")
    if status == "VERIFIED" and not b["primary_source_id"]:
        raise ApiError.bad("SOURCE_REQUIRED", "A VERIFIED entry must cite a source")
    db.exec("""UPDATE boycott_brands SET verification_status = %(s)s, last_updated = now(),
               date_verified = CASE WHEN %(s)s = 'VERIFIED' THEN CURRENT_DATE ELSE date_verified END,
               verified_by = CASE WHEN %(s)s = 'VERIFIED' THEN %(u)s ELSE verified_by END WHERE id = %(id)s""",
            {"s": status, "u": actor.id, "id": brand_id})
    audit(db, actor, "BOYCOTT_BRAND_STATUS", "BOYCOTT_BRAND", brand_id, {"from": b["verification_status"], "to": status})
    reevaluate_all(db)
    return get_brand(db, brand_id)


def delete_brand(db: Db, brand_id: int, actor: AuthUser) -> None:
    name = db.val("SELECT brand_name FROM boycott_brands WHERE id = %(id)s", {"id": brand_id})
    if name is None:
        raise ApiError.not_found("Boycott entry")
    db.exec("UPDATE products SET boycott_override = NULL WHERE boycott_brand_id = %(id)s", {"id": brand_id})
    db.exec("DELETE FROM boycott_brands WHERE id = %(id)s", {"id": brand_id})
    audit(db, actor, "BOYCOTT_BRAND_DELETED", "BOYCOTT_BRAND", brand_id, {"brand": name})
    reevaluate_all(db)


# ================================================================== review queue
def pending_reviews(db: Db) -> list[dict]:
    return db.all("""SELECT r.id, r.product_id AS "productId", p.name AS "productName", br.name AS "productBrand",
                            bb.id AS "boycottBrandId", bb.brand_name AS "boycottBrandName", bb.category, r.match_type AS "matchType",
                            r.confidence::float AS confidence, r.matched_text AS "matchedText", r.created_at AS "createdAt"
                     FROM boycott_match_reviews r JOIN products p ON p.id = r.product_id
                     JOIN boycott_brands bb ON bb.id = r.boycott_brand_id LEFT JOIN brands br ON br.id = p.brand_id
                     WHERE r.status = 'PENDING' ORDER BY r.created_at DESC""")


def decide_review(db: Db, review_id: int, confirm: bool, actor: AuthUser) -> None:
    r = db.one("SELECT * FROM boycott_match_reviews WHERE id = %(id)s", {"id": review_id})
    if r is None:
        raise ApiError.not_found("Review")
    if r["status"] != "PENDING":
        raise ApiError.conflict("ALREADY_DECIDED", "This review was already decided")
    db.exec("UPDATE boycott_match_reviews SET status = %(s)s, reviewed_at = now(), reviewed_by = %(u)s WHERE id = %(id)s",
            {"s": "CONFIRMED" if confirm else "DISMISSED", "u": actor.id, "id": review_id})
    db.exec("UPDATE products SET boycott_override = %(o)s, boycott_brand_id = CASE WHEN %(c)s THEN %(b)s ELSE boycott_brand_id END WHERE id = %(p)s",
            {"o": "FORCE_RESTRICTED" if confirm else "FORCE_CLEAR", "c": confirm, "b": r["boycott_brand_id"], "p": r["product_id"]})
    evaluate_product(db, r["product_id"])
    audit(db, actor, "BOYCOTT_MATCH_CONFIRMED" if confirm else "BOYCOTT_MATCH_DISMISSED", "PRODUCT", r["product_id"],
          {"boycottBrandId": r["boycott_brand_id"], "matchType": r["match_type"]})


def clear_override(db: Db, product_id: int, actor: AuthUser) -> None:
    if db.exec("UPDATE products SET boycott_override = NULL WHERE id = %(id)s", {"id": product_id}) == 0:
        raise ApiError.not_found("Product")
    evaluate_product(db, product_id)
    audit(db, actor, "BOYCOTT_OVERRIDE_CLEARED", "PRODUCT", product_id, {})


# ================================================================== feeds
BUNDLED_FEED = Path(__file__).parent / "data" / "curated-feed.json"


def _feed_providers() -> list[tuple[str, bool]]:
    return [("bundled-curated", BUNDLED_FEED.exists()),
            ("remote-json", env.boycott_feed_url.startswith("https://"))]


def feed_status() -> list[dict]:
    return [{"id": i, "configured": c} for i, c in _feed_providers()]


def _fetch(provider: str) -> dict | None:
    try:
        if provider == "bundled-curated":
            return json.loads(BUNDLED_FEED.read_text(encoding="utf-8"))
        req = urllib.request.Request(env.boycott_feed_url, headers={"User-Agent": "MarketAI-BoycottFeed/1.0"})
        if env.boycott_feed_token:
            req.add_header("Authorization", f"Bearer {env.boycott_feed_token}")
        with urllib.request.urlopen(req, timeout=30) as resp:  # noqa: S310 - HTTPS URL configured by the admin
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        log.warning("Boycott feed %s unavailable: %s", provider, exc)
        return None


def refresh_feeds(db: Db, actor: AuthUser | None) -> list[dict]:
    """New entries arrive as PENDING_REVIEW; differences to reviewed entries are reported, not overwritten."""
    from .core import BOYCOTT_CATEGORIES
    results, total_added, all_changed = [], 0, []
    for provider, configured in _feed_providers():
        doc = _fetch(provider) if configured else None
        if not doc or not isinstance(doc.get("entries"), list):
            results.append({"provider": provider, "available": False, "added": 0, "unchanged": 0, "changed": [], "invalid": []})
            continue
        added = unchanged = 0
        changed, invalid = [], []
        for e in doc["entries"]:
            name = str(e.get("brand_name", "")).strip()
            norm = normalize(name)
            src = e.get("source") or {}
            url = str(src.get("url", ""))
            if not norm or e.get("category") not in BOYCOTT_CATEGORIES or not url.startswith(("http://", "https://")) \
                    or not str(e.get("reason", "")).strip():
                invalid.append(name or "?")  # every entry must cite a source and a reason
                continue
            existing = db.one("SELECT brand_name, category FROM boycott_brands WHERE normalized_name = %(n)s", {"n": norm})
            if existing:
                if existing["category"] != e["category"]:
                    changed.append(f"{existing['brand_name']}: {existing['category']} -> {e['category']}")
                else:
                    unchanged += 1
                continue
            st = src.get("source_type") if src.get("source_type") in (
                "OFFICIAL_BDS", "CAMPAIGN_PUBLICATION", "INDEPENDENT_DATABASE", "NEWS_REPORT", "COMPANY_STATEMENT",
                "CORPORATE_RECORD", "COMMUNITY", "OTHER") else "OTHER"
            source_id = db.val("SELECT id FROM boycott_sources WHERE url = %(u)s", {"u": url}) or db.val(
                """INSERT INTO boycott_sources (title, url, publisher, source_type, accessed_date)
                   VALUES (%(t)s, %(u)s, %(p)s, %(st)s, CURRENT_DATE) RETURNING id""",
                {"t": src.get("title") or url, "u": url, "p": src.get("publisher") or "Unknown", "st": st})
            bid = db.val("""INSERT INTO boycott_brands (brand_name, normalized_name, parent_company, category, reason,
                              evidence_note, primary_source_id, verification_status, origin)
                            VALUES (%(n)s, %(nn)s, %(pc)s, %(c)s, %(r)s, %(ev)s, %(s)s, 'PENDING_REVIEW', 'FEED') RETURNING id""",
                         {"n": name, "nn": norm, "pc": e.get("parent_company"), "c": e["category"], "r": e["reason"],
                          "ev": e.get("evidence_note"), "s": source_id})
            db.exec("INSERT INTO boycott_brand_sources VALUES (%(b)s, %(s)s) ON CONFLICT DO NOTHING", {"b": bid, "s": source_id})
            for a in e.get("aliases") or []:
                na = normalize(a)
                if na and na != norm:
                    db.exec("""INSERT INTO boycott_brand_aliases (boycott_brand_id, alias, normalized_alias)
                               VALUES (%(b)s, %(a)s, %(n)s) ON CONFLICT DO NOTHING""", {"b": bid, "a": a, "n": na})
            for r in e.get("relationships") or []:
                nr = normalize(r.get("name"))
                if nr and r.get("type") in ("PARENT", "SUBSIDIARY", "OWNED_BRAND", "FRANCHISEE", "SHAREHOLDING"):
                    db.exec("""INSERT INTO boycott_brand_relationships (boycott_brand_id, related_name, normalized_related, relationship_type)
                               VALUES (%(b)s, %(n)s, %(nn)s, %(t)s) ON CONFLICT DO NOTHING""",
                            {"b": bid, "n": r["name"], "nn": nr, "t": r["type"]})
            added += 1
        total_added += added
        all_changed += changed
        results.append({"provider": provider, "available": True, "added": added, "unchanged": unchanged,
                        "changed": changed, "invalid": invalid})
    if total_added or all_changed:
        summary = "; ".join(all_changed[:10])
        notify(db, "BOYCOTT_UPDATE", "INFO", "ADMIN", None, "Boycott database update", "Boykot bazası yeniləməsi",
               f"{total_added} new entries pending review; {len(all_changed)} entries differ: {summary}",
               f"{total_added} yeni qeyd yoxlanılmanı gözləyir; {len(all_changed)} qeyd fərqlənir: {summary}")
        reevaluate_all(db)
    audit(db, actor, "BOYCOTT_FEED_REFRESH", "BOYCOTT_BRAND", None, {"results": results})
    return results


def policy(db: Db) -> dict:
    from .core import BOYCOTT_CATEGORIES
    s = Settings(db)
    return {"restrictedCategories": sorted(s.restricted_categories()), "blockUnderReview": s.bool("boycott.block_under_review"),
            "allCategories": list(BOYCOTT_CATEGORIES)}
