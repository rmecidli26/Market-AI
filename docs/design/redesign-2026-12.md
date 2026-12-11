# Console redesign (December 2026)

Built from the three dashboard mockups in `mockups/` (Navy Gold, Forest Cream, Teal Cream).
Screenshots of the result with DEMO data are in `screenshots/`.

## Themes

`apps/console/src/lib/themes.ts` is the only place colors are defined. Each theme becomes CSS variables on
`<html>` (`applyTheme`), and `globals.css` uses only those variables. 13 themes:

- Light "cream" (new, from the mockups): Navy Gold (default), Forest Cream, Teal Cream.
- Dark glass (from `theme-mockups.png`): Navy Teal, Forest Green, Slate Blue, Graphite Sage, Plum Lavender,
  Midnight Cyan, Olive Sand, Burgundy Rose, Petrol Mint, Charcoal Cobalt.

Users pick a theme in Settings → Color theme; it is saved per user (`users.theme`, migration 0013).
Migration 0013 moves users still on the old default (navy-teal) to navy-gold.

## Layout

- Sidebar: Dashboard, Companies, Branches, Products (catalog, import/export), Stock management (tasks,
  inventory, expiry), Discounts (AI discounts, profit simulator, campaigns), Transfers (requests,
  approvals), Security, Reports, Settings; Employees at the bottom, then the Market AI card and system status.
- Top bar: search (a page name opens the page, anything else searches products), notifications, profile
  menu (profile, theme, customer site, language, sign out). Profile photo is stored in the browser only.

## Dashboard (`GET /dashboard/summary`, extended)

KPI tiles (total sales, stock on hand, discount offers, protected profit) with change against the previous
period; sales trend (current vs previous period, 7/30/90 days, hover tooltip); sales by product group;
upcoming expiry dates with product pictures; branch performance with change; AI recommendations with
picture, suggested discount and extra profit, opening the simulator; key indicators (sales growth,
sell-through, profit growth at today's cost price, loss reduction from write-offs); security overview for
the last 24 hours (successful sign-ins, security alerts, pending approvals).

## Discount profit simulator

`components/simulator.tsx`, page `/simulator`, and from the dashboard and product page. It loads
`GET /ai/simulate/:batchId` (forecast, elasticity, cost) and evaluates every discount from 0% to the
category maximum with the same formula as `apps/api/src/ai/optimizer.ts`, so the numbers match the AI:
expected sales, unsold units, revenue, profit, waste, and the difference against no discount.

## Product pictures and editing

- Product form: upload a photo (PNG/JPG/WebP, resized in the browser to 480 px, stored inline in
  `product_variants.image_url`) or give an https link; remove it with "Remove photo".
- Lists get `/api/v1/catalog/variants/:id/image` instead of the inline data (`imageExpr` in
  `catalog.service.ts`), so list responses stay small.
- Without a photo, a drawn illustration is chosen from the product name (bottle, oil, milk, bread,
  water, juice, dairy, meat, package). No brand logos are used.
- Barcodes are drawn as EAN-13 / EAN-8 (or Code 128 for other codes) on the product page and form.
