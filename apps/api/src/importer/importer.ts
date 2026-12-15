import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { CatalogModule } from '../catalog/catalog.module';
import { barcodeKind, CatalogService, type VariantInput } from '../catalog/catalog.service';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { Db, one, rows, type Tx } from '../common/db.service';
import { clearCompanyData } from '../database/clear-data';
import { parse, toQapik, todayBaku } from '../common/http';
import { InventoryModule } from '../inventory/inventory.module';
import { InventoryService } from '../inventory/inventory.service';
import { parseCsv, parseSql, parseXlsx, templateSql, templateXlsx, TEMPLATES, toIsoDate, type ImportKind, type Row } from './parse';

const MAX_ROWS = 20_000;
const KINDS = ['products', 'batches', 'sales', 'prices'] as const;
const PERM: Record<ImportKind, string> = { products: 'catalog.edit', batches: 'batch.edit', sales: 'integration.manage', prices: 'catalog.edit' };

interface Checked {
  line: number;
  data: any;
  error?: string;
  action?: string;
}

@Injectable()
export class ImportService {
  constructor(private readonly db: Db, private readonly catalog: CatalogService, private readonly inventory: InventoryService, private readonly audit: AuditService) {}

  async read(format: 'xlsx' | 'csv' | 'sql', kind: ImportKind, buf: Buffer): Promise<{ rows: Row[]; errors: string[] }> {
    if (format === 'xlsx') return { rows: await parseXlsx(buf).catch(() => { throw new BadRequestException('Could not read this Excel file (.xlsx expected)'); }), errors: [] };
    const text = buf.toString('utf8');
    if (format === 'csv') return { rows: parseCsv(text), errors: [] };
    return parseSql(text, kind);
  }

  /** Validates every row against the database without changing anything. */
  private async check(c: Tx, u: AuthUser, kind: ImportKind, input: Row[], forced?: { id: string; code: string }): Promise<Checked[]> {
    const branches = new Map((await rows(c, `SELECT id, code FROM branches WHERE deleted_at IS NULL`)).map((b) => [b.code, b.id]));
    const variantBy = async (r: Row) => {
      if (r.sku) return one(c, `SELECT id, full_name FROM product_variants WHERE sku = $1 AND deleted_at IS NULL`, [String(r.sku).trim()]);
      if (r.barcode) return one(c, `SELECT v.id, v.full_name FROM product_barcodes b JOIN product_variants v ON v.id = b.variant_id WHERE b.barcode = $1 AND v.deleted_at IS NULL`, [String(r.barcode).trim()]);
      return undefined;
    };
    // Tells a product that was never imported from one that was deleted (those are restored on the "Deleted items" page).
    const missingVariant = async (r: Row) => {
      const gone = r.sku ? await one(c, `SELECT 1 FROM product_variants WHERE sku = $1 AND deleted_at IS NOT NULL`, [String(r.sku).trim()]) : undefined;
      return gone
        ? `Product ${String(r.sku).trim()} was deleted. Restore it on the "Deleted items" page (or import it again in the products file) first.`
        : `Product not found (sku ${r.sku ?? '-'}, barcode ${r.barcode ?? '-'}). Import products first.`;
    };
    // A branch chosen on the import page applies to the whole file; the branch_code column then becomes optional.
    const required = TEMPLATES[kind].required.filter((k) => !(forced && k === 'branch_code'));
    const branchOf = (r: Row): string | null => {
      const rowCode = r.branch_code ? String(r.branch_code).trim().toUpperCase() : '';
      if (forced) {
        if (rowCode && rowCode !== forced.code) throw new Error(`branch_code ${rowCode} differs from the selected branch ${forced.code}`);
        return forced.id;
      }
      if (!rowCode) return null;
      const id = branches.get(rowCode);
      if (!id) throw new Error(`Unknown branch_code ${r.branch_code}`);
      return id;
    };
    const out: Checked[] = [];
    const seen = new Set<string>();
    for (const [i, r] of input.entries()) {
      const line = i + 2;
      const missing = required.filter((k) => r[k] === null || r[k] === undefined || r[k] === '');
      if (missing.length) {
        out.push({ line, data: r, error: `Missing: ${missing.join(', ')}` });
        continue;
      }
      try {
        if (kind === 'products') {
          const barcodes = r.barcode ? String(r.barcode).split(/[|;\s]+/).filter(Boolean) : [];
          barcodes.forEach(barcodeKind);
          const sku = String(r.sku).trim();
          if (seen.has(sku)) throw new Error(`SKU ${sku} appears twice in the file`);
          seen.add(sku);
          const unit = r.size_unit ? String(r.size_unit).toLowerCase() : null;
          if (unit && !['ml', 'l', 'g', 'kg', 'pcs'].includes(unit)) throw new Error(`size_unit must be ml, l, g, kg or pcs`);
          const data: VariantInput = {
            groupCode: String(r.group_code).trim().toUpperCase(),
            groupName: r.group_name ? String(r.group_name) : undefined,
            brand: r.brand ? String(r.brand) : null,
            category: r.category ? String(r.category) : null,
            productName: String(r.product_name),
            fullName: String(r.full_name || r.product_name),
            variant: r.variant ? String(r.variant) : null,
            sku,
            barcodes,
            sizeValue: r.size_value ? Number(String(r.size_value).replace(',', '.')) : null,
            sizeUnit: unit as any,
            purchasePrice: r.purchase_price !== null && r.purchase_price !== undefined ? toQapik(r.purchase_price) : 0,
            costPrice: r.cost_price !== null && r.cost_price !== undefined ? toQapik(r.cost_price) : r.purchase_price ? toQapik(r.purchase_price) : 0,
            sellingPrice: toQapik(r.selling_price as any),
            shelfLifeDays: r.shelf_life_days ? Number(r.shelf_life_days) : null,
            imageUrl: r.image_url ? String(r.image_url).trim() : null,
          };
          if (data.imageUrl && !/^https?:\/\/\S{3,500}$/.test(data.imageUrl)) throw new Error('image_url must be a web address starting with http:// or https://');
          if (!/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(data.groupCode)) throw new Error('group_code: letters, digits, - and _ only');
          for (const code of barcodes) {
            const owner = await one(c, `SELECT v.sku FROM product_barcodes b JOIN product_variants v ON v.id = b.variant_id WHERE b.barcode = $1`, [code]);
            if (owner && owner.sku !== sku) throw new Error(`Barcode ${code} belongs to SKU ${owner.sku}`);
          }
          const exists = await one(c, `SELECT 1 FROM product_variants WHERE sku = $1`, [sku]);
          out.push({ line, data, action: exists ? 'update' : 'create' });
        } else if (kind === 'prices') {
          const branchId = branchOf(r);
          const v = await variantBy(r);
          if (!v) throw new Error(await missingVariant(r));
          const validFrom = toIsoDate(r.valid_from);
          if (!validFrom) throw new Error('valid_from is not a date');
          if (validFrom > todayBaku()) throw new Error('valid_from is in the future');
          const price = toQapik(r.price as any);
          if (!(price > 0)) throw new Error('price must be above 0');
          out.push({ line, action: 'insert', data: { variantId: v.id, product: v.full_name, branchId, validFrom, price } });
        } else {
          const branchId = branchOf(r);
          if (!branchId) throw new Error('branch_code is required (or choose a branch on the import page)');
          if (u.scope === 'branch' && branchId !== u.branchId) throw new Error('Not your branch');
          const v = await variantBy(r);
          if (!v) throw new Error(await missingVariant(r));
          const qty = Number(r.quantity);
          if (!Number.isInteger(qty) || qty < 0) throw new Error('quantity must be a whole number ≥ 0');
          if (kind === 'batches') {
            const expiresOn = toIsoDate(r.expires_on);
            if (!expiresOn) throw new Error('expires_on is not a date');
            const manufacturedOn = toIsoDate(r.manufactured_on);
            if (manufacturedOn && manufacturedOn > expiresOn) throw new Error('manufactured_on is after expires_on');
            const lot = String(r.lot_number).trim();
            const cur = await one(c, `SELECT id, quantity_on_hand, status FROM product_batches WHERE branch_id = $1 AND variant_id = $2 AND lot_number = $3 AND expires_on = $4`, [branchId, v.id, lot, expiresOn]);
            if (!cur && expiresOn <= todayBaku()) throw new Error('Batch is already expired; it cannot be received as sellable stock');
            const action = !cur ? 'receive' : qty > cur.quantity_on_hand ? 'receive_more' : qty < cur.quantity_on_hand ? 'decrease (anomaly check)' : 'unchanged';
            out.push({ line, action, data: { branchId, variantId: v.id, product: v.full_name, lotNumber: lot, serialNumber: r.serial_number ? String(r.serial_number) : null, manufacturedOn, expiresOn, quantity: qty, purchasePrice: r.purchase_price ? toQapik(r.purchase_price) : null, batchId: cur?.id ?? null, current: cur?.quantity_on_hand ?? 0 } });
          } else {
            const soldOn = toIsoDate(r.sold_on);
            if (!soldOn) throw new Error('sold_on is not a date');
            if (soldOn > todayBaku()) throw new Error('sold_on is in the future');
            const unitPrice = toQapik(r.unit_price as any);
            const key = `${branchId}|${v.id}|${soldOn}`;
            if (seen.has(key)) throw new Error('The same branch, product and day appears twice in the file');
            seen.add(key);
            const had = await one(c, `SELECT 1 FROM sales_history WHERE branch_id = $1 AND variant_id = $2 AND sold_on = $3 AND source = 'import'`, [branchId, v.id, soldOn]);
            const unitCost = r.unit_cost !== null && r.unit_cost !== undefined && r.unit_cost !== '' ? toQapik(r.unit_cost) : null;
            out.push({ line, action: had ? 'replace' : 'insert', data: { branchId, variantId: v.id, product: v.full_name, soldOn, quantity: qty, unitPrice, revenue: qty * unitPrice, discount: r.discount ? toQapik(r.discount) : 0, unitCost } });
          }
        }
      } catch (e) {
        out.push({ line, data: r, error: (e as Error).message });
      }
    }
    return out;
  }

  async preview(u: AuthUser, b: { fileName: string; format: 'xlsx' | 'csv' | 'sql'; kind: ImportKind; content: string; branchId?: string | null }) {
    if (!u.permissions.has(PERM[b.kind])) throw new BadRequestException(`Importing ${b.kind} needs ${PERM[b.kind]}`);
    const buf = Buffer.from(b.content, 'base64');
    const { rows: input, errors: parseErrors } = await this.read(b.format, b.kind, buf);
    if (input.length > MAX_ROWS) throw new BadRequestException(`At most ${MAX_ROWS} rows per file`);
    // A wrong kind is the most common mistake: say which kind the file looks like instead of thousands of "Missing" lines.
    const SIGN: Record<ImportKind, [string, string]> = { products: ['group_code', 'Məhsullar'], batches: ['lot_number', 'Partiyalar'], sales: ['sold_on', 'Satışlar'], prices: ['valid_from', 'Qiymət tarixçəsi'] };
    const cols = new Set(Object.keys(input[0] ?? {}));
    if (cols.size && !cols.has(SIGN[b.kind][0])) {
      const looks = (Object.keys(SIGN) as ImportKind[]).find((k) => cols.has(SIGN[k][0]));
      if (looks) throw new BadRequestException(`Bu fayl «${SIGN[looks][1]}» faylına oxşayır (${SIGN[looks][0]} sütunu var), amma «${SIGN[b.kind][1]}» növü seçilib. Yuxarıdan düzgün növü seçin. / This file looks like a ${looks} file but "${b.kind}" is selected.`);
    }
    return this.db.tx(u, async (c) => {
      let forced: { id: string; code: string } | undefined;
      if (b.branchId && b.kind !== 'products') {
        const br = await one(c, `SELECT id, code FROM branches WHERE id = $1 AND deleted_at IS NULL`, [b.branchId]);
        if (!br) throw new BadRequestException('Unknown branch');
        if (u.scope === 'branch' && br.id !== u.branchId) throw new BadRequestException('Not your branch');
        forced = { id: br.id, code: String(br.code).toUpperCase() };
      }
      const checked = await this.check(c, u, b.kind, input, forced);
      const valid = checked.filter((x) => !x.error);
      const errors = [...parseErrors.map((message) => ({ line: 0, message })), ...checked.filter((x) => x.error).map((x) => ({ line: x.line, message: x.error }))];
      const actions = valid.reduce<Record<string, number>>((a, x) => ({ ...a, [x.action!]: (a[x.action!] ?? 0) + 1 }), {});
      const job = await one(
        c,
        `INSERT INTO import_jobs (company_id, file_name, format, status, summary, errors, created_by) VALUES ($1, $2, $3, 'previewed', $4, $5, $6) RETURNING id`,
        [u.companyId, b.fileName.slice(0, 200), b.format, JSON.stringify({ kind: b.kind, total: input.length, valid: valid.length, actions, rows: valid }), JSON.stringify(errors.slice(0, 1000)), u.id],
      );
      const summary =
        b.kind === 'sales' && valid.length
          ? {
              units: valid.reduce((a, r) => a + r.data.quantity, 0),
              revenue: valid.reduce((a, r) => a + r.data.revenue, 0),
              from: valid.reduce((a, r) => (r.data.soldOn < a ? r.data.soldOn : a), valid[0]!.data.soldOn),
              to: valid.reduce((a, r) => (r.data.soldOn > a ? r.data.soldOn : a), valid[0]!.data.soldOn),
              products: new Set(valid.map((r) => r.data.variantId)).size,
              branches: new Set(valid.map((r) => r.data.branchId)).size,
            }
          : null;
      return { jobId: job.id, kind: b.kind, total: input.length, valid: valid.length, invalid: errors.length, actions, summary, errors: errors.slice(0, 200), sample: valid.slice(0, 20) };
    });
  }

  async commit(u: AuthUser, jobId: string) {
    const job = await this.db.tx(u, (c) => one(c, `SELECT * FROM import_jobs WHERE id = $1 FOR UPDATE`, [jobId]));
    if (!job) throw new NotFoundException();
    if (job.status !== 'previewed') throw new BadRequestException(`Import is ${job.status}`);
    const kind = job.summary.kind as ImportKind;
    if (!u.permissions.has(PERM[kind])) throw new BadRequestException(`Importing ${kind} needs ${PERM[kind]}`);
    const valid: Checked[] = job.summary.rows;
    const result = { applied: 0, held: 0, unchanged: 0, failed: [] as { line: number; message: string }[] };
    if (kind === 'products') {
      for (const r of valid) {
        try {
          await this.db.tx(u, (c) => this.catalog.upsertVariant(c, u, u.companyId!, r.data));
          result.applied++;
        } catch (e) {
          result.failed.push({ line: r.line, message: (e as Error).message });
        }
      }
    } else if (kind === 'batches') {
      for (const r of valid) {
        const d = r.data;
        try {
          const cur = d.batchId ? await this.db.tx(u, (c) => one(c, `SELECT quantity_on_hand FROM product_batches WHERE id = $1`, [d.batchId])) : null;
          const have = cur?.quantity_on_hand ?? 0;
          if (!d.batchId || d.quantity > have) {
            await this.inventory.receive(u, { branchId: d.branchId, variantId: d.variantId, lotNumber: d.lotNumber, serialNumber: d.serialNumber, manufacturedOn: d.manufacturedOn, expiresOn: d.expiresOn, quantity: d.quantity - have, purchasePrice: d.purchasePrice });
            result.applied++;
          } else if (d.quantity < have) {
            const m = await this.inventory.move(u, { batchId: d.batchId, type: 'adjustment', quantity: d.quantity, reasonCode: 'count_correction', note: `Import ${job.file_name} line ${r.line}` });
            if (m.status === 'held') result.held++;
            else result.applied++;
          } else result.unchanged++;
        } catch (e) {
          result.failed.push({ line: r.line, message: (e as Error).message });
        }
      }
    } else if (kind === 'prices') {
      await this.db.tx(u, async (c) => {
        const touched = new Set<string>();
        for (const r of valid) {
          const d = r.data;
          await c.query(
            `INSERT INTO price_history (company_id, branch_id, variant_id, price, source, valid_from, changed_by)
             VALUES ($1, $2, $3, $4, 'import', ($5::date)::timestamp AT TIME ZONE 'Asia/Baku', $6)`,
            [u.companyId, d.branchId, d.variantId, d.price, d.validFrom, u.id],
          );
          touched.add(d.variantId);
          result.applied++;
        }
        for (const variantId of touched) {
          // Re-link the history so each price ends where the next one starts (per branch, or company-wide).
          await c.query(
            `UPDATE price_history p SET valid_to = n.next_from
               FROM (SELECT id, lead(valid_from) OVER (PARTITION BY branch_id ORDER BY valid_from, id) AS next_from
                       FROM price_history WHERE variant_id = $1 AND source <> 'campaign') n
              WHERE p.id = n.id AND p.valid_to IS DISTINCT FROM n.next_from`,
            [variantId],
          );
          // The newest company-wide price is the shelf price.
          await c.query(
            `UPDATE product_variants v SET selling_price = p.price, updated_at = now()
               FROM (SELECT price FROM price_history WHERE variant_id = $1 AND branch_id IS NULL AND source <> 'campaign' ORDER BY valid_from DESC, id DESC LIMIT 1) p
              WHERE v.id = $1 AND v.selling_price <> p.price`,
            [variantId],
          );
        }
      });
    } else {
      await this.db.tx(u, async (c) => {
        for (const r of valid) {
          const d = r.data;
          // Re-uploading a day replaces it (unique per branch, product, day and source), never double counts.
          await c.query(
            `INSERT INTO sales_history (company_id, branch_id, variant_id, sold_on, quantity, unit_price, revenue, discount, unit_cost, source)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9, (SELECT cost_price FROM product_variants WHERE id = $3)), 'import')
             ON CONFLICT (branch_id, variant_id, sold_on, source) WHERE source <> 'pos'
             DO UPDATE SET quantity = EXCLUDED.quantity, unit_price = EXCLUDED.unit_price, revenue = EXCLUDED.revenue, discount = EXCLUDED.discount, unit_cost = EXCLUDED.unit_cost`,
            [u.companyId, d.branchId, d.variantId, d.soldOn, d.quantity, d.unitPrice, d.revenue, d.discount, d.unitCost ?? null],
          );
          result.applied++;
        }
      });
    }
    await this.db.tx(u, async (c) => {
      await c.query(`UPDATE import_jobs SET status = $2, committed_at = now(), summary = summary - 'rows' || $3::jsonb, errors = errors || $4::jsonb WHERE id = $1`, [jobId, result.applied + result.held > 0 || result.unchanged > 0 ? 'committed' : 'failed', JSON.stringify({ result: { applied: result.applied, held: result.held, unchanged: result.unchanged, failed: result.failed.length } }), JSON.stringify(result.failed)]);
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'import.committed', entityType: 'import_job', entityId: jobId, metadata: { kind, file: job.file_name, applied: result.applied, held: result.held, failed: result.failed.length } });
    });
    return result;
  }

  /**
   * Deletes the company's business data for good, so a real market can start from an empty database
   * (for example after the DEMO data was loaded). Users, branches, roles, settings and the audit log stay.
   *   scope 'sales': only the sales history (charts and forecasts become empty);
   *   scope 'all':   catalog, stock and its movements, sales, prices, AI proposals, campaigns, transfers, approvals.
   * The stock ledger is append-only except for this purge (same narrow exception as expired-batch purge, migration 0020):
   * the deleting transaction sets app.purging_batches. Everything runs in one transaction and one audit record keeps the counts.
   */
  clearData(u: AuthUser, scope: 'sales' | 'all') {
    if (!u.permissions.has('company.manage')) throw new BadRequestException('Deleting data needs company.manage');
    return this.db.tx(u, async (c) => {
      const counts = await clearCompanyData(c, u.companyId!, scope);
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'data.cleared', entityType: 'company', entityId: u.companyId, metadata: { scope, counts } });
      return { scope, counts };
    });
  }

  /** Throws away an upload that was checked but never confirmed ("Gözləyir"). Confirmed imports stay as history. */
  async discard(u: AuthUser, jobId: string) {
    return this.db.tx(u, async (c) => {
      const job = await one(c, `SELECT id, status, file_name FROM import_jobs WHERE id = $1 FOR UPDATE`, [jobId]);
      if (!job) throw new NotFoundException();
      if (job.status !== 'previewed') throw new BadRequestException(`Import is ${job.status}`);
      await c.query(`DELETE FROM import_jobs WHERE id = $1`, [jobId]);
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'import.discarded', entityType: 'import_job', entityId: jobId, metadata: { file: job.file_name } });
      return { ok: true };
    });
  }

  jobs(u: AuthUser) {
    return this.db.tx(u, (c) => rows(c, `SELECT j.id, j.file_name, j.format, j.status, j.summary - 'rows' AS summary, jsonb_array_length(j.errors) AS error_count, j.created_at, j.committed_at, us.full_name AS created_name
                                         FROM import_jobs j LEFT JOIN users us ON us.id = j.created_by ORDER BY j.created_at DESC LIMIT 50`));
  }

  /** Excel export of the current stock by batch (for HQ reporting). */
  async exportBatches(u: AuthUser): Promise<Buffer> {
    const ExcelJS = (await import('exceljs')).default;
    const list = await this.inventory.batches(u, {});
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('batches');
    ws.addRow(['branch', 'product', 'sku', 'barcode', 'lot', 'expires_on', 'days_left', 'urgency', 'quantity', 'selling_price_azn', 'status', 'discount_pct']);
    ws.getRow(1).font = { bold: true };
    for (const b of list as any[]) ws.addRow([b.branch_name, b.full_name, b.sku, b.barcode, b.lot_number, b.expires_on instanceof Date ? b.expires_on.toISOString().slice(0, 10) : b.expires_on, b.days_left, b.urgency, b.quantity_on_hand, Number(b.selling_price) / 100, b.status, b.discount_pct ?? '']);
    ws.columns.forEach((c) => (c.width = 16));
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}

const PreviewSchema = z.object({
  fileName: z.string().min(1).max(200),
  format: z.enum(['xlsx', 'csv', 'sql']),
  kind: z.enum(KINDS),
  content: z.string().min(1).max(30_000_000),
  branchId: z.string().uuid().nullish(),
});

@Controller('import')
export class ImportController {
  constructor(private readonly svc: ImportService) {}

  @Get('templates/:kind/:format')
  @RequirePermissions('catalog.view')
  async template(@Param('kind') kind: string, @Param('format') format: string, @Res() res: Response) {
    if (!(KINDS as readonly string[]).includes(kind)) throw new NotFoundException();
    if (format === 'xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="market-ai-${kind}-template.xlsx"`);
      res.send(await templateXlsx(kind as ImportKind));
    } else if (format === 'sql') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="market-ai-${kind}-template.sql"`);
      res.send(templateSql(kind as ImportKind));
    } else if (format === 'csv') {
      const t = TEMPLATES[kind as ImportKind];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="market-ai-${kind}-template.csv"`);
      res.send(`﻿${t.columns.join(',')}\n${t.columns.map((c) => t.example[c] ?? '').join(',')}\n`);
    } else throw new NotFoundException();
  }

  @Post('preview')
  @HttpCode(200)
  preview(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.preview(u, parse(PreviewSchema, body));
  }

  @Post('jobs/:id/commit')
  @HttpCode(200)
  commit(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.commit(u, id);
  }

  @Delete('jobs/:id')
  discard(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.discard(u, id);
  }

  @Post('clear-data')
  @HttpCode(200)
  @RequirePermissions('company.manage')
  clearData(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ scope: z.enum(['sales', 'all']), confirm: z.string().max(20) }), body);
    // The user types the word SIL (any case, with or without the dotted İ) so a stray click never deletes data.
    if (b.confirm.trim().toLocaleUpperCase('az').replace(/İ/g, 'I') !== 'SIL') throw new BadRequestException('Type SIL to confirm');
    return this.svc.clearData(u, b.scope);
  }

  @Get('jobs')
  @RequirePermissions('catalog.view')
  jobs(@CurrentUser() u: AuthUser) {
    return this.svc.jobs(u);
  }

  @Get('export/batches.xlsx')
  @RequirePermissions('report.view')
  async export(@CurrentUser() u: AuthUser, @Res() res: Response) {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="market-ai-batches-${todayBaku()}.xlsx"`);
    res.send(await this.svc.exportBatches(u));
  }
}

@Module({ imports: [CatalogModule, InventoryModule], controllers: [ImportController], providers: [ImportService] })
export class ImportModule {}
