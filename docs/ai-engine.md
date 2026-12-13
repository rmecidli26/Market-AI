# AI engine

Code: `apps/api/src/ai` (TypeScript, runs inside the API). It proposes; a person approves. A price
never changes without an approval, and every proposal stores its full explanation.

1. **Forecast** (`forecast.ts`). Exponentially weighted moving average of daily sales (14-day
   half-life) multiplied by weekday factors, with a low/high interval. Units expected before expiry are
   reduced by "stock ahead": earlier-expiring stock of the same product at the branch (FEFO).
2. **Elasticity**. Log-log slope of price vs. units from sales history, clamped to −6..−0.3. When it
   cannot be estimated, −2 is assumed and the proposal says so.
3. **Fuzzy inference** (`fuzzy.ts`). Mamdani with trapezoid memberships on urgency (days to expiry),
   inventory pressure (stock ÷ forecast), sales velocity, demand and margin room. Rules R1 to R12 give
   a discount intensity, mapped to 5..50% and capped by the category's maximum discount. Rules and
   ranges are versioned per company (`GET/PUT ai/config`, editable in the Discounts page).
4. **Price optimisation** (`optimizer.ts`). For each candidate price (5 qapik steps) expected profit is
   `sold × (p − cost) − unsold × (cost − salvage)`. A discount is proposed only if it beats the
   full-price profit; otherwise no discount (an earlier, now stale proposal is superseded).
5. **Guardrails**. Never a batch expiring today or earlier; below-cost needs `price.approve_below_cost`;
   category caps; transfer to another branch is suggested when it is more profitable (transport cost
   assumed 5 AZN until configured).
6. **Campaigns** group many batches; each batch still gets its own analysed discount.

Fuzzy logic does not predict sales by itself; it is combined with the statistical forecast. With little
history, proposals show low confidence.


## Erkən təkliflər (1 ay qalmış mallar)

AI vaxtına **30 gün və ya az** qalmış partiyaları təhlil edir. Ehtiyat vaxt bitənə qədər proqnoz satışdan xeyli çoxdursa və satış yavaşdırsa (qaydalar `R13`, `R14`), tarixə 1 ay qalmış belə mal üçün də yumşaq (təxminən 10–20%) endirim təklif olunur. Ehtiyat vaxtında satılacaqsa (`R5`), təklif çıxmır. Təklifləri yeniləmək üçün **Endirimlər → AI endirimlər → AI analizini işə sal** basın.
