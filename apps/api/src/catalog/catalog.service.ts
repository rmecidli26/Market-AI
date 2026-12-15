import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../common/auth-user';
import { Db, one, rows, scopedBranch, type Tx } from '../common/db.service';

export interface VariantInput {
  groupCode: string;
  groupName?: string;
  brand?: string | null;
  category?: string | null;
  productName: string;
  fullName: string;
  variant?: string | null;
  sku: string;
  barcodes: string[];
  sizeValue?: number | null;
  sizeUnit?: 'ml' | 'l' | 'g' | 'kg' | 'pcs' | null;
  purchasePrice: number;
  costPrice: number;
  sellingPrice: number;
  shelfLifeDays?: number | null;
  imageUrl?: string | null;
  status?: 'active' | 'inactive' | 'discontinued';
}

/** EAN-13 / EAN-8 check digit. Other codes are accepted as internal. */
export function barcodeKind(code: string): 'ean13' | 'ean8' | 'internal' {
  if (/^\d{13}$/.test(code) || /^\d{8}$/.test(code)) {
    const digits = code.split('').map(Number);
    const check = digits.pop()!;
    const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
    if ((10 - (sum % 10)) % 10 !== check)
      throw new BadRequestException(`Barcode ${code} has a wrong check digit`);
    return code.length === 13 ? 'ean13' : 'ean8';
  }
  return 'internal';
}

/**
 * SQL for a variant's picture address in lists. Uploaded photos are stored inline as data URLs, which are
 * too big to repeat in every list row, so lists point at GET /catalog/variants/:id/image instead.
 */
export const imageExpr = (alias: string) =>
  `CASE WHEN ${alias}.image_url LIKE 'data:%' THEN '/api/v1/catalog/variants/' || ${alias}.id || '/image?v=' || substr(md5(${alias}.image_url), 1, 8) ELSE ${alias}.image_url END`;

@Injectable()
export class CatalogService {
  private readonly photoCache = new Map<string, { at: number; url: string | null }>();

  /**
   * Real photos for kinds of products (milk, eggs, bread...), as web links to Wikipedia's lead pictures.
   * Only links are returned and kept (in memory for a day); no picture is stored anywhere.
   */
  async photoLinks(raw: string): Promise<Record<string, string | null>> {
    const titles = [...new Set(raw.split(',').map((t) => t.trim()).filter((t) => /^[A-Za-z0-9_()%'.-]{2,80}$/.test(t)))].slice(0, 60);
    const out: Record<string, string | null> = {};
    await Promise.all(
      titles.map(async (t) => {
        const hit = this.photoCache.get(t);
        if (hit && Date.now() - hit.at < (hit.url ? 86_400_000 : 600_000)) {
          out[t] = hit.url;
          return;
        }
        let url: string | null = null;
        try {
          const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t)}`, {
            headers: { 'User-Agent': 'MarketAI/1.0 (supermarket console)', Accept: 'application/json' },
            signal: AbortSignal.timeout(5000),
          });
          if (r.ok) {
            const j: any = await r.json();
            const src = j?.thumbnail?.source;
            if (typeof src === 'string' && /^https:\/\/upload\.wikimedia\.org\//.test(src)) url = src;
          }
        } catch {
          /* no internet from the server: the console keeps its drawn icons */
        }
        this.photoCache.set(t, { at: Date.now(), url });
        out[t] = url;
      }),
    );
    return out;
  }

  constructor(
    private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  meta(u: AuthUser) {
    return this.db.tx(u, async (c) => ({
      groups: await rows(
        c,
        `SELECT g.id, g.code, g.name, b.name AS brand,
                                    (SELECT count(*)::int FROM product_variants v JOIN products p ON p.id = v.product_id WHERE p.group_id = g.id AND v.deleted_at IS NULL) AS variants
                               FROM product_groups g LEFT JOIN brands b ON b.id = g.brand_id WHERE g.deleted_at IS NULL ORDER BY g.name`,
      ),
      brands: await rows(c, `SELECT id, name FROM brands ORDER BY name`),
      categories: await rows(
        c,
        `SELECT id, name, parent_id, max_discount_pct::float AS max_discount_pct FROM categories ORDER BY name`,
      ),
      suppliers: await rows(c, `SELECT id, name FROM suppliers ORDER BY name`),
      branches: await rows(
        c,
        `SELECT id, code, name, city FROM branches WHERE deleted_at IS NULL ORDER BY name`,
      ),
    }));
  }

  /** The stored picture as bytes (for uploaded photos) or the external address to redirect to. */
  image(u: AuthUser, id: string) {
    return this.db.tx(u, async (c) => {
      const r = await one(c, `SELECT image_url FROM product_variants WHERE id = $1`, [id]);
      const v: string | null = r?.image_url ?? null;
      if (!v) return null;
      const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(v);
      if (m) return { type: m[1]!, body: Buffer.from(m[2]!, 'base64') };
      return { redirect: v };
    });
  }

  list(
    u: AuthUser,
    q: { q?: string; groupId?: string; categoryId?: string; status?: string; branchId?: string },
  ) {
    const branch = scopedBranch(u, q.branchId);
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT v.id, v.sku, v.full_name, v.variant, v.size_value::float AS size_value, v.size_unit, v.status,
                v.purchase_price, v.cost_price, v.selling_price, ${imageExpr('v')} AS image_url,
                g.id AS group_id, g.code AS group_code, g.name AS group_name, b.name AS brand, cat.name AS category,
                (SELECT name FROM categories top WHERE top.id = cat.parent_id) AS parent_category,
                (SELECT barcode FROM product_barcodes pb WHERE pb.variant_id = v.id ORDER BY is_primary DESC, created_at LIMIT 1) AS barcode,
                coalesce(st.qty, 0)::int AS stock, st.nearest_expiry, coalesce(st.batches, 0)::int AS batches
           FROM product_variants v
           JOIN products p ON p.id = v.product_id
           JOIN product_groups g ON g.id = p.group_id
           LEFT JOIN brands b ON b.id = p.brand_id
           LEFT JOIN categories cat ON cat.id = p.category_id
           LEFT JOIN LATERAL (
             SELECT sum(quantity_on_hand) AS qty, min(expires_on) FILTER (WHERE quantity_on_hand > 0 AND status IN ('active','discounted')) AS nearest_expiry,
                    count(*) FILTER (WHERE quantity_on_hand > 0) AS batches
               FROM product_batches pb WHERE pb.variant_id = v.id AND ($5::uuid IS NULL OR pb.branch_id = $5)
                AND pb.status NOT IN ('written_off')
           ) st ON true
          WHERE v.deleted_at IS NULL
            AND ($1::text IS NULL OR v.full_name ILIKE '%' || $1 || '%' OR v.sku ILIKE $1 || '%'
                 OR EXISTS (SELECT 1 FROM product_barcodes pb WHERE pb.variant_id = v.id AND pb.barcode LIKE $1 || '%'))
            AND ($2::uuid IS NULL OR g.id = $2)
            AND ($3::uuid IS NULL OR p.category_id = $3)
            AND ($4::text IS NULL OR v.status = $4)
          ORDER BY g.name, v.full_name
          LIMIT 500`,
        [q.q || null, q.groupId || null, q.categoryId || null, q.status || null, branch],
      ),
    );
  }

  /** Full product card: identity, codes, prices, stock per branch with every batch (FEFO), history. */
  card(u: AuthUser, id: string) {
    const branch = scopedBranch(u, null);
    return this.db.tx(u, async (c) => {
      const v = await one(
        c,
        `SELECT v.*, v.size_value::float AS size_value, p.name AS product_name, p.description, g.id AS group_id, g.code AS group_code, g.name AS group_name,
                b.name AS brand, cat.name AS category, parent.name AS parent_category, cat.max_discount_pct::float AS max_discount_pct
           FROM product_variants v JOIN products p ON p.id = v.product_id JOIN product_groups g ON g.id = p.group_id
           LEFT JOIN brands b ON b.id = p.brand_id LEFT JOIN categories cat ON cat.id = p.category_id
           LEFT JOIN categories parent ON parent.id = cat.parent_id
          WHERE v.id = $1 AND v.deleted_at IS NULL`,
        [id],
      );
      if (!v) throw new NotFoundException('Product not found');
      const branchFilter = branch ? 'AND pb.branch_id = $2' : '';
      const params = branch ? [id, branch] : [id];
      return {
        variant: v,
        barcodes: await rows(
          c,
          `SELECT id, barcode, kind, is_primary FROM product_barcodes WHERE variant_id = $1 ORDER BY is_primary DESC, created_at`,
          [id],
        ),
        batches: await rows(
          c,
          `SELECT pb.id, pb.lot_number, pb.serial_number, pb.manufactured_on, pb.expires_on, pb.quantity_on_hand, pb.quantity_received,
                  pb.purchase_price, pb.status, pb.blocked_reason, br.id AS branch_id, br.name AS branch_name,
                  (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) AS days_left
             FROM product_batches pb JOIN branches br ON br.id = pb.branch_id
            WHERE pb.variant_id = $1 ${branchFilter}
            ORDER BY br.name, pb.expires_on`,
          params,
        ),
        priceHistory: await rows(
          c,
          `SELECT price, valid_from, valid_to, source FROM price_history WHERE variant_id = $1 ORDER BY valid_from DESC LIMIT 50`,
          [id],
        ),
        proposals: await rows(
          c,
          `SELECT dp.id, dp.batch_id, dp.discount_pct::float AS discount_pct, dp.proposed_price, dp.confidence, dp.status, dp.created_at, pb.lot_number
             FROM discount_proposals dp JOIN product_batches pb ON pb.id = dp.batch_id
            WHERE dp.variant_id = $1 ${branch ? 'AND dp.branch_id = $2' : ''} ORDER BY dp.created_at DESC LIMIT 20`,
          params,
        ),
        movements: await rows(
          c,
          `SELECT sm.id, sm.movement_type, sm.quantity, sm.quantity_before, sm.quantity_after, sm.reason_code, sm.note, sm.created_at,
                  pb.lot_number, br.name AS branch_name, u.account_code, u.full_name AS actor
             FROM stock_movements sm JOIN product_batches pb ON pb.id = sm.batch_id JOIN branches br ON br.id = sm.branch_id
             LEFT JOIN users u ON u.id = sm.actor_user_id
            WHERE sm.variant_id = $1 ${branch ? 'AND sm.branch_id = $2' : ''} ORDER BY sm.created_at DESC LIMIT 50`,
          params,
        ),
        sales30d: await rows(
          c,
          `SELECT sold_on, sum(quantity)::int AS quantity, sum(revenue)::bigint AS revenue FROM sales_history
            WHERE variant_id = $1 ${branch ? 'AND branch_id = $2' : ''} AND sold_on > current_date - 30 GROUP BY sold_on ORDER BY sold_on`,
          params,
        ),
      };
    });
  }

  lookupBarcode(u: AuthUser, code: string) {
    return this.db.tx(u, async (c) => {
      const r = await one(c, `SELECT variant_id FROM product_barcodes WHERE barcode = $1`, [
        code.trim(),
      ]);
      if (!r) throw new NotFoundException('Barcode not found');
      return { variantId: r.variant_id };
    });
  }

  private async ensureNamed(
    c: Tx,
    table: 'brands' | 'categories' | 'suppliers',
    companyId: string,
    name: string | null | undefined,
  ): Promise<string | null> {
    if (!name?.trim()) return null;
    const n = name.trim();
    const found = await one(
      c,
      `SELECT id FROM ${table} WHERE company_id = $1 AND name = $2 ${table === 'categories' ? 'AND parent_id IS NULL' : ''}`,
      [companyId, n],
    );
    if (found) return found.id;
    return (
      await one(c, `INSERT INTO ${table} (company_id, name) VALUES ($1, $2) RETURNING id`, [
        companyId,
        n,
      ])
    ).id;
  }

  /** Creates or updates a variant (and its group, product, brand, category, barcodes) by SKU. */
  async upsertVariant(
    c: Tx,
    u: AuthUser,
    companyId: string,
    i: VariantInput,
  ): Promise<{ id: string; created: boolean }> {
    const brandId = await this.ensureNamed(c, 'brands', companyId, i.brand);
    const categoryId = await this.ensureNamed(c, 'categories', companyId, i.category);
    const groupCode = i.groupCode.trim().toUpperCase();
    let group = await one(c, `SELECT id FROM product_groups WHERE company_id = $1 AND code = $2`, [
      companyId,
      groupCode,
    ]);
    if (!group)
      group = await one(
        c,
        `INSERT INTO product_groups (company_id, brand_id, code, name) VALUES ($1, $2, $3, $4) RETURNING id`,
        [companyId, brandId, groupCode, i.groupName?.trim() || groupCode],
      );
    let product = await one(
      c,
      `SELECT id FROM products WHERE company_id = $1 AND group_id = $2 AND name = $3`,
      [companyId, group.id, i.productName.trim()],
    );
    if (!product)
      product = await one(
        c,
        `INSERT INTO products (company_id, group_id, brand_id, category_id, name) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [companyId, group.id, brandId, categoryId, i.productName.trim()],
      );
    const existing = await one(
      c,
      `SELECT id, selling_price FROM product_variants WHERE company_id = $1 AND sku = $2`,
      [companyId, i.sku.trim()],
    );
    let id: string;
    if (existing) {
      id = existing.id;
      await c.query(
        `UPDATE product_variants SET product_id = $2, full_name = $3, variant = $4, size_value = $5, size_unit = $6, purchase_price = $7,
                cost_price = $8, selling_price = $9, shelf_life_days = $10, image_url = CASE WHEN $11::text = '' THEN NULL ELSE coalesce($11::text, image_url) END, status = CASE WHEN deleted_at IS NOT NULL THEN coalesce($12, 'active') ELSE coalesce($12, status) END, deleted_at = NULL, deleted_by = NULL
          WHERE id = $1`,
        [
          id,
          product.id,
          i.fullName.trim(),
          i.variant ?? null,
          i.sizeValue ?? null,
          i.sizeUnit ?? null,
          i.purchasePrice,
          i.costPrice,
          i.sellingPrice,
          i.shelfLifeDays ?? null,
          i.imageUrl ?? null,
          i.status ?? null,
        ],
      );
      if (Number(existing.selling_price) !== i.sellingPrice) {
        await c.query(
          `UPDATE price_history SET valid_to = now() WHERE variant_id = $1 AND valid_to IS NULL AND branch_id IS NULL`,
          [id],
        );
        await c.query(
          `INSERT INTO price_history (company_id, variant_id, price, source, changed_by) VALUES ($1, $2, $3, 'catalog', $4)`,
          [companyId, id, i.sellingPrice, u.id],
        );
      }
    } else {
      id = (
        await one(
          c,
          `INSERT INTO product_variants (company_id, product_id, sku, full_name, variant, size_value, size_unit, purchase_price, cost_price, selling_price, shelf_life_days, image_url, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, coalesce($13, 'active')) RETURNING id`,
          [
            companyId,
            product.id,
            i.sku.trim(),
            i.fullName.trim(),
            i.variant ?? null,
            i.sizeValue ?? null,
            i.sizeUnit ?? null,
            i.purchasePrice,
            i.costPrice,
            i.sellingPrice,
            i.shelfLifeDays ?? null,
            i.imageUrl || null,
            i.status ?? null,
          ],
        )
      ).id;
      await c.query(
        `INSERT INTO price_history (company_id, variant_id, price, source, changed_by) VALUES ($1, $2, $3, 'catalog', $4)`,
        [companyId, id, i.sellingPrice, u.id],
      );
    }
    for (const [idx, code] of i.barcodes
      .map((b) => b.trim())
      .filter(Boolean)
      .entries()) {
      const kind = barcodeKind(code);
      const owner = await one(
        c,
        `SELECT variant_id FROM product_barcodes WHERE company_id = $1 AND barcode = $2`,
        [companyId, code],
      );
      if (owner && owner.variant_id !== id)
        throw new ConflictException(`Barcode ${code} already belongs to another product`);
      if (!owner) {
        const hasPrimary = await one(
          c,
          `SELECT 1 FROM product_barcodes WHERE variant_id = $1 AND is_primary`,
          [id],
        );
        await c.query(
          `INSERT INTO product_barcodes (company_id, variant_id, barcode, kind, is_primary) VALUES ($1, $2, $3, $4, $5)`,
          [companyId, id, code, kind, !hasPrimary && idx === 0],
        );
      }
    }
    await this.audit.record(c, {
      companyId,
      actorUserId: u.id,
      action: existing ? 'catalog.variant_updated' : 'catalog.variant_created',
      entityType: 'product_variant',
      entityId: id,
      after: { sku: i.sku, fullName: i.fullName, sellingPrice: i.sellingPrice },
    });
    return { id, created: !existing };
  }

  save(u: AuthUser, i: VariantInput) {
    return this.db.tx(u, (c) => this.upsertVariant(c, u, u.companyId!, i));
  }

  /** Soft delete: only when no stock remains anywhere. History stays. */
  remove(u: AuthUser, id: string) {
    return this.db.tx(u, async (c) => {
      const s = await one(
        c,
        `SELECT coalesce(sum(quantity_on_hand),0)::int AS q FROM product_batches WHERE variant_id = $1 AND status NOT IN ('written_off')`,
        [id],
      );
      if (s.q > 0)
        throw new ConflictException(
          `Product still has ${s.q} units in stock. Write off or sell the stock first, or mark it discontinued.`,
        );
      const r = await c.query(
        `UPDATE product_variants SET deleted_at = now(), deleted_by = $2, status = 'discontinued' WHERE id = $1 AND deleted_at IS NULL`,
        [id, u.id],
      );
      if (!r.rowCount) throw new NotFoundException();
      // The product is gone everywhere at once: its open discount offers close too.
      await c.query(
        `UPDATE discount_proposals SET status = 'expired', valid_to = now() WHERE variant_id = $1 AND status IN ('proposed', 'approved')`,
        [id],
      );
      await this.audit.record(c, {
        companyId: u.companyId,
        actorUserId: u.id,
        action: 'catalog.variant_deleted',
        entityType: 'product_variant',
        entityId: id,
      });
      return { ok: true };
    });
  }

  /**
   * The recycle bin: products that were removed, newest first. Read requests hide them everywhere else, so this
   * one lifts the hiding for its own transaction. Nothing is ever deleted from the database.
   */
  deleted(u: AuthUser, q: { q?: string }) {
    return this.db.tx(u, async (c) => {
      await c.query(`SELECT set_config('app.hide_boycott', 'off', true)`);
      const term = (q.q ?? '').trim().slice(0, 80).replace(/[\\%_]/g, '\\$&');
      const items = await rows(
        c,
        `SELECT v.id, v.sku, v.full_name, v.selling_price::bigint AS selling_price, v.deleted_at,
                CASE WHEN v.image_url LIKE 'data:%' THEN NULL ELSE v.image_url END AS image_url,
                br.name AS brand_name, cat.name AS category_name, du.full_name AS deleted_by_name,
                (SELECT count(*)::int FROM sales_history sh WHERE sh.variant_id = v.id) AS sales_rows,
                (SELECT max(sh.sold_on)::text FROM sales_history sh WHERE sh.variant_id = v.id) AS last_sold_on
           FROM product_variants v
           JOIN products p ON p.id = v.product_id
           LEFT JOIN brands br ON br.id = p.brand_id
           LEFT JOIN categories cat ON cat.id = p.category_id
           LEFT JOIN users du ON du.id = v.deleted_by
          WHERE v.company_id = $1 AND v.deleted_at IS NOT NULL
            AND ($2 = '' OR v.full_name ILIKE '%' || $2 || '%' OR v.sku ILIKE '%' || $2 || '%')
          ORDER BY v.deleted_at DESC, v.full_name
          LIMIT 500`,
        [u.companyId, term],
      );
      const total = await one(c, `SELECT count(*)::int AS n FROM product_variants WHERE company_id = $1 AND deleted_at IS NOT NULL`, [u.companyId]);
      return { items, total: total?.n ?? 0 };
    });
  }

  /**
   * Brings removed products back everywhere at once. The AI offers that were closed when the product was removed
   * stay closed; the next AI run makes fresh ones.
   */
  restore(u: AuthUser, ids: string[]) {
    return this.db.tx(u, async (c) => {
      const r = await c.query<{ id: string; sku: string; full_name: string }>(
        `UPDATE product_variants SET deleted_at = NULL, deleted_by = NULL, status = 'active', updated_at = now()
          WHERE company_id = $2 AND id = ANY($1::uuid[]) AND deleted_at IS NOT NULL
          RETURNING id, sku, full_name`,
        [ids, u.companyId],
      );
      for (const v of r.rows) {
        await this.audit.record(c, {
          companyId: u.companyId,
          actorUserId: u.id,
          action: 'catalog.variant_restored',
          entityType: 'product_variant',
          entityId: v.id,
          metadata: { sku: v.sku, name: v.full_name },
        });
      }
      return { restored: r.rowCount ?? 0, requested: ids.length };
    });
  }
}
