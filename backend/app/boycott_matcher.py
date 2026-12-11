"""Pure boycott matching logic (no database) - unit tested in isolation.

Order of confidence: verified GS1 barcode prefix, exact brand / alternative name, corporate
relationship (owned brand, subsidiary, franchisee), the brand's parent company, fuzzy brand
similarity, product name. Low-confidence matches never restrict automatically: UNDER_REVIEW.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .normalize import normalize

CONFIDENT = 0.90
INHERITING = {"OWNED_BRAND", "SUBSIDIARY", "FRANCHISEE"}
SEVERITY = {"CLEAR": 0, "FLAGGED": 1, "UNDER_REVIEW": 2, "RESTRICTED": 3}


@dataclass(frozen=True)
class Entry:
    id: int
    name: str
    category: str
    status: str  # VERIFIED | PENDING_REVIEW | DISPUTED | REJECTED
    active: bool = True
    aliases: tuple[str, ...] = ()
    relationships: dict[str, str] = field(default_factory=dict)  # related name -> type
    barcode_prefixes: tuple[str, ...] = ()


@dataclass(frozen=True)
class Policy:
    restricted: frozenset[str]
    fuzzy_threshold: float = 0.88


@dataclass(frozen=True)
class Facts:
    brand: str | None = None
    parent_company: str | None = None
    product_name: str | None = None
    barcode: str | None = None


@dataclass(frozen=True)
class Match:
    entry: Entry
    match_type: str
    confidence: float
    matched_text: str | None


@dataclass(frozen=True)
class Result:
    status: str
    match: Match | None = None
    reason: str | None = None


CLEAR = Result("CLEAR")


def levenshtein(a: str, b: str) -> int:
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def similarity(a: str, b: str) -> float:
    if a == b:
        return 1.0
    m = max(len(a), len(b))
    return 1.0 if m == 0 else 1.0 - levenshtein(a, b) / m


def describe(m: Match) -> str:
    e = m.entry
    base = {
        "BARCODE_PREFIX": f"Barcode prefix matches {e.name}",
        "BRAND_EXACT": f"Brand matches {e.name}",
        "RELATIONSHIP": f"'{m.matched_text}' is owned by / linked to {e.name}",
        "PARENT_COMPANY": f"Parent company matches {e.name}",
        "FUZZY_BRAND": f"Brand '{m.matched_text}' is similar ({m.confidence * 100:.0f}%) to {e.name}",
        "PRODUCT_NAME": f"Product name mentions '{m.matched_text}' ({e.name})",
    }.get(m.match_type, f"Matches {e.name}")
    return f"{base} [{e.category}]"


class Matcher:
    def __init__(self, entries: list[Entry], policy: Policy):
        self.entries = [e for e in entries if e.active and e.status != "REJECTED"]
        self.policy = policy

    def classify(self, m: Match) -> Result:
        restricted = m.entry.category in self.policy.restricted
        uncertain_entry = m.entry.status in ("PENDING_REVIEW", "DISPUTED")
        uncertain_match = m.confidence < CONFIDENT
        why = describe(m)
        if not restricted:
            return CLEAR if uncertain_match else Result("FLAGGED", m, why)
        if uncertain_entry or uncertain_match:
            return Result("UNDER_REVIEW", m, why)
        return Result("RESTRICTED", m, why)

    def evaluate(self, facts: Facts) -> Result:
        best = CLEAR
        for m in self.find_matches(facts):
            r = self.classify(m)
            if SEVERITY[r.status] > SEVERITY[best.status] or (
                    r.status == best.status and best.match is not None and m.confidence > best.match.confidence):
                best = r
        return best

    def find_matches(self, f: Facts) -> list[Match]:
        brand = normalize(f.brand)
        brand_c = brand.replace(" ", "")
        parent_c = normalize(f.parent_company).replace(" ", "")
        name = f" {normalize(f.product_name)} "
        barcode = "".join(ch for ch in (f.barcode or "") if ch.isdigit())
        out: list[Match] = []
        for e in self.entries:
            names = {normalize(e.name), *(normalize(a) for a in e.aliases)} - {""}
            compact = {n.replace(" ", "") for n in names}
            if barcode and any(barcode.startswith(p) for p in e.barcode_prefixes):
                out.append(Match(e, "BARCODE_PREFIX", 0.99, barcode))
                continue
            if brand and (brand in names or brand_c in compact):
                out.append(Match(e, "BRAND_EXACT", 1.0, f.brand))
                continue
            rel = next(((k, t) for k, t in e.relationships.items()
                        if brand and t != "PARENT" and normalize(k).replace(" ", "") == brand_c), None)
            if rel:
                out.append(Match(e, "RELATIONSHIP", 0.95 if rel[1] in INHERITING else 0.70, rel[0]))
                continue
            if parent_c and parent_c in compact:
                out.append(Match(e, "PARENT_COMPANY", 0.95, f.parent_company))
                continue
            if len(brand_c) >= 4:
                candidates = list(names) + [normalize(k) for k, t in e.relationships.items() if t != "PARENT"]
                best = max((similarity(brand_c, c.replace(" ", "")) for c in candidates
                            if len(c.replace(" ", "")) >= 4), default=0.0)
                if self.policy.fuzzy_threshold <= best < 1.0:
                    out.append(Match(e, "FUZZY_BRAND", min(best, 0.89), f.brand))
                    continue
            name_candidates = list(names) + [normalize(k) for k, t in e.relationships.items() if t in INHERITING]
            for c in name_candidates:
                if len(c.replace(" ", "")) >= 4 and f" {c} " in name and c.replace(" ", "") != brand_c:
                    out.append(Match(e, "PRODUCT_NAME", 0.75, c))
                    break
        return out
