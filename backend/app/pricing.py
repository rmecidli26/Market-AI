"""Pricing guard and price optimiser - pure logic, unit tested without a database."""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal


# ------------------------------------------------------------------ guard
# Every product on a boycott list (shown red) is excluded from discounts - restricted category or not.
BOYCOTT_BLOCKED = ("RESTRICTED", "FLAGGED")


def pricing_block(ref: dt.date, expiration: dt.date | None, boycott_status: str, block_under_review: bool,
                  active: bool, stock: int) -> str | None:
    """Reason why AI / dynamic pricing is not allowed for a product, or None."""
    if not active:
        return "INACTIVE"
    if expiration is not None and expiration < ref:
        return "EXPIRED"
    if boycott_status in BOYCOTT_BLOCKED:
        return "BOYCOTT_RESTRICTED"
    if boycott_status == "UNDER_REVIEW" and block_under_review:
        return "BOYCOTT_UNDER_REVIEW"
    if stock <= 0:
        return "NO_STOCK"
    return None


def manual_discount_block(ref: dt.date, expiration: dt.date | None, boycott_status: str,
                          block_under_review: bool) -> str | None:
    """Rules for a manual price below the original price."""
    if expiration is not None and expiration < ref:
        return "EXPIRED"
    if boycott_status in BOYCOTT_BLOCKED:
        return "BOYCOTT_RESTRICTED"
    if boycott_status == "UNDER_REVIEW" and block_under_review:
        return "BOYCOTT_UNDER_REVIEW"
    return None


# ------------------------------------------------------------------ optimiser
@dataclass(frozen=True)
class Constraints:
    original_price: Decimal
    unit_cost: Decimal
    min_price: Decimal | None
    cost_floor_margin_pct: float
    min_discount_pct: float
    max_discount_pct: float
    step_pct: float
    waste_penalty_weight: float
    floor_step: Decimal = Decimal("0.00")

    def floor_price(self) -> Decimal:
        """max(configured minimum price, cost x (1 + margin) + step). With step 0.01 a discounted price is always
        at least one qəpik above the cost price, so the store never sells at a loss."""
        cost_floor = (self.unit_cost * Decimal(str(1 + self.cost_floor_margin_pct / 100))).quantize(
            Decimal("0.01"), ROUND_CEILING) + Decimal(str(self.floor_step))
        return self.min_price if self.min_price is not None and self.min_price > cost_floor else cost_floor


@dataclass(frozen=True)
class Scenario:
    discount_pct: float
    price: Decimal
    expected_sales: float
    expected_unsold: float
    prob_unsold: float
    expected_revenue: Decimal
    expected_profit: Decimal


def price_for(original: Decimal, discount_pct: float) -> Decimal:
    return (original * Decimal(str(1 - discount_pct / 100))).quantize(Decimal("0.01"), ROUND_HALF_UP)


def discount_grid(c: Constraints) -> list[float]:
    """0% plus min..max in steps, keeping only prices at or above the floor."""
    grid = [0.0]
    floor = c.floor_price()
    d = max(c.min_discount_pct, c.step_pct)
    while d <= c.max_discount_pct + 1e-9:
        r = round(d, 2)
        if price_for(c.original_price, r) >= floor:
            grid.append(r)
        d += c.step_pct
    return grid


def feasible(s: Scenario, c: Constraints) -> bool:
    if s.discount_pct == 0:
        return True
    return (c.min_discount_pct - 1e-9 <= s.discount_pct <= c.max_discount_pct + 1e-9) and s.price >= c.floor_price()


def score(s: Scenario, c: Constraints) -> float:
    """Expected profit minus a food-waste penalty for each unit expected to remain unsold."""
    return float(s.expected_profit) - c.waste_penalty_weight * s.expected_unsold * float(c.unit_cost)


@dataclass(frozen=True)
class Decision:
    chosen: Scenario
    baseline: Scenario | None
    score: float


def choose(scenarios: list[Scenario], c: Constraints) -> Decision | None:
    ok = sorted((s for s in scenarios if feasible(s, c)), key=lambda s: s.discount_pct)
    if not ok:
        return None
    best, best_score = None, float("-inf")
    for s in ok:  # ascending discount: strict '>' keeps the smaller discount on ties
        sc = score(s, c)
        if sc > best_score + 1e-6:
            best, best_score = s, sc
    return Decision(best, next((s for s in ok if s.discount_pct == 0), None), best_score)
