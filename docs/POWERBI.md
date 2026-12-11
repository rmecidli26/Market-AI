# Market AI × Power BI

Market AI embeds Power BI reports with the **"app owns data"** model: the backend signs in to Microsoft Entra ID as a
**service principal**, asks Power BI for a short-lived **embed token** for one report, and gives the browser only
that token and the embed URL. The client secret never leaves the server.

If the configuration is missing, `GET /api/powerbi/status` returns `configured: false` and the *Power BI Analytics*
page shows a setup checklist. **Nothing is faked**: no sample report, no placeholder charts.

## 1. Azure / Power BI setup

1. **App registration**: in Microsoft Entra ID go to *App registrations* › *New registration*. Name it `Market AI Embed`. Note the
   **Directory (tenant) ID** and **Application (client) ID**. Under *Certificates & secrets*, create a **client secret** and copy its value.
2. **Security group (recommended)**: create a security group such as `Market AI Power BI` and add the app's service principal to it.
3. **Tenant setting**: in the Power BI Admin portal, open *Tenant settings* › *Developer settings* and enable
   *Service principals can use Fabric APIs* (older name: *Allow service principals to use Power BI APIs*), limited to the group above.
4. **Workspace**: create a workspace (it needs Premium, Fabric or Embedded capacity for production embedding) and add the
   service principal, or the group, as **Member** or **Admin**. Note the **workspace ID** from the URL (`/groups/<id>/`).
5. **Publish the reports** (see §3) to that workspace and note each **report ID** from its URL (`/reports/<id>/`).
6. **Configure the backend** in `.env`:

```env
POWERBI_TENANT_ID=00000000-0000-0000-0000-000000000000
POWERBI_CLIENT_ID=00000000-0000-0000-0000-000000000000
POWERBI_CLIENT_SECRET=***            # server only
POWERBI_WORKSPACE_ID=00000000-0000-0000-0000-000000000000
POWERBI_REPORTS=executive=<id>,inventory=<id>,expiration=<id>,discount=<id>,boycott=<id>,sales=<id>
POWERBI_RLS_ROLE=                    # optional, see §5
```

Restart the backend. The *Power BI Analytics* page then shows one tab per report.

## 2. How embedding works

| Step | Where | What |
|---|---|---|
| 1 | browser → `GET /api/powerbi/embed/{key}` | Needs the `reports.read` permission (Market AI JWT) |
| 2 | backend → `login.microsoftonline.com/{tenant}/oauth2/v2.0/token` | Client-credentials grant, scope `https://analysis.windows.net/powerbi/api/.default`. The token is cached until shortly before it expires |
| 3 | backend → `GET /groups/{ws}/reports/{id}` | Reads `embedUrl` and `datasetId` |
| 4 | backend → `POST /GenerateToken` | Embed token for that report and dataset (with an RLS identity when configured) |
| 5 | browser | `powerbi-client` embeds the report with `tokenType: Embed`; the page renews the token 2 minutes before it expires |

Errors from Microsoft are returned as `POWERBI_ERROR` / `POWERBI_UNREACHABLE`, and a `POWERBI_ERROR` notification is
raised at most once per hour. **Refresh dataset** (`POST /api/powerbi/refresh/{key}`, `powerbi.manage`) queues a dataset refresh.

## 3. Data model (PostgreSQL views, star schema)

Connect Power BI Desktop to PostgreSQL. Use a **read-only database user** that can only `SELECT` these views:

| View | Grain | Keys |
|---|---|---|
| `dim_product` | product | `product_key`, `category_key`, `discount_group_key`, `boycott_status` |
| `dim_category` | category (2 levels) | `category_key`, `parent_key`, `top_category` |
| `dim_discount_group` | discount group | `discount_group_key` |
| `dim_boycott_status` | status | `boycott_status`, `is_boycott` |
| `dim_date` | day (3 years back, 1 ahead) | `date_key` |
| `fact_inventory` | open batch | `batch_key`, `product_key` |
| `fact_expiration` | batch with an expiry | `batch_key`, `product_key`, `date_key` (= expiry date) |
| `fact_discount` | price change made by the discount engine | `product_key`, `discount_group_key`, `date_key` |
| `fact_sales` | product × day | `product_key`, `date_key` |

### Relationships (all single direction, many → one)

```
fact_inventory[product_key]   → dim_product[product_key]
fact_expiration[product_key]  → dim_product[product_key]
fact_expiration[date_key]     → dim_date[date_key]
fact_discount[product_key]    → dim_product[product_key]
fact_discount[date_key]       → dim_date[date_key]
fact_discount[discount_group_key] → dim_discount_group[discount_group_key]
fact_sales[product_key]       → dim_product[product_key]
fact_sales[date_key]          → dim_date[date_key]
dim_product[category_key]     → dim_category[category_key]
dim_product[discount_group_key] → dim_discount_group[discount_group_key]
dim_product[boycott_status]   → dim_boycott_status[boycott_status]
```

Mark `dim_date` as the date table. `fact_sales[is_synthetic]` marks demo rows: filter `is_synthetic = FALSE` in production
reports, or show it in a slicer so synthetic data is never presented as real.

### DAX measures

```DAX
Total Products   = DISTINCTCOUNT ( dim_product[product_key] )
Stock Units      = SUM ( fact_inventory[units] )
Stock Value      = SUM ( fact_inventory[cost_value] )
Retail Value     = SUM ( fact_inventory[retail_value] )
Expired Units    = CALCULATE ( SUM ( fact_expiration[units] ), fact_expiration[bucket] = "expired" )
Cost at Risk 7d  = CALCULATE ( SUM ( fact_expiration[cost_at_risk] ), fact_expiration[bucket] IN { "1d", "3d", "7d" } )
Revenue          = SUM ( fact_sales[revenue] )
Profit           = SUM ( fact_sales[profit] )
Margin %         = DIVIDE ( [Profit], [Revenue] )
Discounted Revenue = CALCULATE ( [Revenue], fact_sales[discounted] = TRUE )
Discount Share % = DIVIDE ( [Discounted Revenue], [Revenue] )
Boycott Products = CALCULATE ( [Total Products], dim_boycott_status[is_boycott] = TRUE )
Avg Group Discount % = AVERAGE ( dim_discount_group[current_pct] )
Price Changes    = COUNTROWS ( fact_discount )
Revenue LM       = CALCULATE ( [Revenue], DATEADD ( dim_date[date_key], -1, MONTH ) )
Revenue MoM %    = DIVIDE ( [Revenue] - [Revenue LM], [Revenue LM] )
```

### The six reports (keys used in `POWERBI_REPORTS`)

| Key | Content |
|---|---|
| `executive` | KPIs (products, stock value, revenue, profit, margin), revenue trend, expiring value, boycott count |
| `inventory` | Stock by category / product, low stock, stock value vs retail value |
| `expiration` | Buckets (expired, 1/3/7/30 days), cost at risk by category, batch list |
| `discount` | Group % over time, price changes, discounted revenue share |
| `boycott` | Products by boycott status, by category; boycott products are never discounted |
| `sales` | Revenue / units / profit by day, weekday, category; discounted vs full-price |

## 4. Refresh strategy

* **Import mode** (recommended): schedule a refresh in the Power BI service (e.g. every hour from 07:00 to 22:00), using an
  on-premises data gateway if PostgreSQL is not reachable from the cloud. The **Refresh dataset** button triggers an on-demand refresh.
* **DirectQuery**: always current, but every visual queries PostgreSQL. Only use it with a read replica.
* The discount engine runs at startup, daily (`ALERTS_HOUR`) and after every stock, product, setting or import change, so the
  views are current at refresh time.

## 5. Row-level security (optional)

Create a role in Power BI Desktop (e.g. `StoreUser`) with a DAX filter that uses `USERPRINCIPALNAME()`, publish, and set
`POWERBI_RLS_ROLE=StoreUser`. The backend then adds an effective identity, the signed-in Market AI user's e-mail, to
every embed token. Without RLS, every user with `reports.read` sees the whole dataset.

## 6. Security checklist

* The client secret, tenant ID and workspace ID are **only** in the backend environment. They are never in the frontend bundle or the API responses.
* Embed tokens are short-lived and scoped to one report and its dataset.
* `/api/powerbi/*` endpoints check `reports.read` (`powerbi.manage` for refresh) on the server.
* Use a read-only PostgreSQL account for the Power BI connection.
