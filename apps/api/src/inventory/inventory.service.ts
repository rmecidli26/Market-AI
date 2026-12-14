import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../common/auth-user';
import { assertBranchAccess, Db, one, rows, scopedBranch, type Tx } from '../common/db.service';
import { todayBaku } from '../common/http';
import { NotifyService } from '../notify/notify.service';
import { scoreRemoval, type AnomalyResult } from './anomaly';

export type DecreaseType = 'removal' | 'write_off' | 'adjustment';

export interface MovementRequest {
  batchId: string;
  type: 'removal' | 'write_off' | 'adjustment' | 'return';
  /** removal / write_off / return: units; adjustment: the counted quantity that should be on hand. */
  quantity: number;
  reasonCode?: string | null;
  note?: string | null;
}

export interface ReceiptRequest {
  branchId: string;
  variantId: string;
  lotNumber: string;
  serialNumber?: string | null;
  manufacturedOn?: string | null;
  expiresOn: string;
  quantity: number;
  purchasePrice?: number | null;
  supplierId?: string | null;
}

export function urgency(daysLeft: number): 'expired' | 'critical' | 'high' | 'medium' | 'low' | 'very_low' {
  if (daysLeft <= 0) return 'expired';
  if (daysLeft <= 2) return 'critical';
  if (daysLeft <= 5) return 'high';
  if (daysLeft <= 10) return 'medium';
  if (daysLeft <= 21) return 'low';
  return 'very_low';
}

@Injectable()
export class InventoryService {
  constructor(private readonly db: Db, private readonly audit: AuditService, private readonly notify: NotifyService) {}

  batches(u: AuthUser, q: { branchId?: string; status?: string; within?: string; q?: string; variantId?: string }) {
    const branch = scopedBranch(u, q.branchId);
    return this.db.tx(u, async (c) =>
      (
        await rows(
          c,
          `SELECT pb.id, pb.lot_number, pb.serial_number, pb.manufactured_on, pb.expires_on, pb.quantity_on_hand, pb.quantity_received,
                  pb.purchase_price, pb.status, pb.blocked_reason, pb.branch_id, br.name AS branch_name, br.code AS branch_code,
                  v.id AS variant_id, v.full_name, v.sku, v.selling_price, v.cost_price, g.name AS group_name,
                  (SELECT barcode FROM product_barcodes x WHERE x.variant_id = v.id ORDER BY is_primary DESC LIMIT 1) AS barcode,
                  (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) AS days_left,
                  (SELECT dp.discount_pct::float FROM discount_proposals dp WHERE dp.batch_id = pb.id AND dp.status IN ('proposed','approved') ORDER BY dp.created_at DESC LIMIT 1) AS discount_pct,
                  (SELECT dp.status FROM discount_proposals dp WHERE dp.batch_id = pb.id AND dp.status IN ('proposed','approved') ORDER BY dp.created_at DESC LIMIT 1) AS proposal_status
             FROM product_batches pb JOIN branches br ON br.id = pb.branch_id
             JOIN product_variants v ON v.id = pb.variant_id JOIN products p ON p.id = v.product_id JOIN product_groups g ON g.id = p.group_id
            WHERE v.deleted_at IS NULL AND ($1::uuid IS NULL OR pb.branch_id = $1)
              AND ($2::text IS NULL OR pb.status = $2)
              AND ($3::int IS NULL OR (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) <= $3)
              AND ($4::text IS NULL OR v.full_name ILIKE '%' || $4 || '%' OR pb.lot_number ILIKE $4 || '%' OR v.sku ILIKE $4 || '%'
                   OR EXISTS (SELECT 1 FROM product_barcodes x WHERE x.variant_id = v.id AND x.barcode LIKE $4 || '%'))
              AND ($5::uuid IS NULL OR pb.variant_id = $5)
              AND (pb.quantity_on_hand > 0 OR $2::text IS NOT NULL)
            ORDER BY pb.expires_on, v.full_name
            LIMIT 1000`,
          [branch, q.status || null, q.within ? Number(q.within) : null, q.q || null, q.variantId || null],
        )
      ).map((b) => ({ ...b, urgency: urgency(b.days_left) })),
    );
  }

  movements(u: AuthUser, q: { branchId?: string; batchId?: string; type?: string; limit?: string }) {
    const branch = scopedBranch(u, q.branchId);
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT sm.id, sm.movement_type, sm.quantity, sm.quantity_before, sm.quantity_after, sm.reason_code, sm.note, sm.created_at,
                sm.approval_id, sm.transfer_id, sm.reverses_id, pb.lot_number, pb.expires_on, v.full_name, br.name AS branch_name,
                u.account_code, u.full_name AS actor
           FROM stock_movements sm JOIN product_batches pb ON pb.id = sm.batch_id JOIN product_variants v ON v.id = sm.variant_id
           JOIN branches br ON br.id = sm.branch_id LEFT JOIN users u ON u.id = sm.actor_user_id
          WHERE ($1::uuid IS NULL OR sm.branch_id = $1) AND ($2::uuid IS NULL OR sm.batch_id = $2) AND ($3::text IS NULL OR sm.movement_type = $3)
          ORDER BY sm.id DESC LIMIT $4`,
        [branch, q.batchId || null, q.type || null, Math.min(500, Number(q.limit) || 200)],
      ),
    );
  }

  /** Writes one ledger row and the new batch quantity in the caller's transaction, with the batch row locked. */
  async applyMovement(
    c: Tx,
    m: { companyId: string; batchId: string; type: string; delta: number; actor: string | null; reasonCode?: string | null; note?: string | null; approvalId?: string | null; transferId?: string | null; reversesId?: number | null },
  ): Promise<{ movementId: number; before: number; after: number }> {
    const b = await one(c, `SELECT id, branch_id, variant_id, quantity_on_hand, status FROM product_batches WHERE id = $1 FOR UPDATE`, [m.batchId]);
    if (!b) throw new NotFoundException('Batch not found');
    const after = b.quantity_on_hand + m.delta;
    if (after < 0) throw new ConflictException(`Only ${b.quantity_on_hand} units on hand`);
    const status = after === 0 && ['active', 'discounted'].includes(b.status) ? 'depleted' : after > 0 && b.status === 'depleted' ? 'active' : b.status;
    await c.query(`UPDATE product_batches SET quantity_on_hand = $2, status = $3 WHERE id = $1`, [b.id, after, m.type === 'write_off' && after === 0 ? 'written_off' : status]);
    const mv = await one(
      c,
      `INSERT INTO stock_movements (company_id, branch_id, batch_id, variant_id, movement_type, quantity, quantity_before, quantity_after, reason_code, note, actor_user_id, approval_id, transfer_id, reverses_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
      [m.companyId, b.branch_id, b.id, b.variant_id, m.type, m.delta, b.quantity_on_hand, after, m.reasonCode ?? null, m.note ?? null, m.actor, m.approvalId ?? null, m.transferId ?? null, m.reversesId ?? null],
    );
    return { movementId: Number(mv.id), before: b.quantity_on_hand, after };
  }

  receive(u: AuthUser, r: ReceiptRequest) {
    assertBranchAccess(u, r.branchId);
    if (r.expiresOn <= todayBaku()) throw new BadRequestException('This batch is already expired and cannot be received as sellable stock');
    if (r.manufacturedOn && r.manufacturedOn > r.expiresOn) throw new BadRequestException('Manufacture date is after expiry date');
    return this.db.tx(u, async (c) => {
      const v = await one(c, `SELECT id, purchase_price FROM product_variants WHERE id = $1 AND deleted_at IS NULL`, [r.variantId]);
      if (!v) throw new NotFoundException('Product not found');
      let batch = await one(c, `SELECT id FROM product_batches WHERE branch_id = $1 AND variant_id = $2 AND lot_number = $3 AND expires_on = $4`, [r.branchId, r.variantId, r.lotNumber, r.expiresOn]);
      if (!batch) {
        batch = await one(
          c,
          `INSERT INTO product_batches (company_id, branch_id, variant_id, supplier_id, lot_number, serial_number, manufactured_on, expires_on, purchase_price, quantity_received, quantity_on_hand)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, 0) RETURNING id`,
          [u.companyId, r.branchId, r.variantId, r.supplierId ?? null, r.lotNumber, r.serialNumber ?? null, r.manufacturedOn ?? null, r.expiresOn, r.purchasePrice ?? v.purchase_price],
        );
      }
      await c.query(`UPDATE product_batches SET quantity_received = quantity_received + $2 WHERE id = $1`, [batch.id, r.quantity]);
      const mv = await this.applyMovement(c, { companyId: u.companyId!, batchId: batch.id, type: 'receipt', delta: r.quantity, actor: u.id, reasonCode: 'receipt' });
      await this.audit.record(c, { companyId: u.companyId, branchId: r.branchId, actorUserId: u.id, action: 'stock.received', entityType: 'product_batch', entityId: batch.id, after: { lot: r.lotNumber, expiresOn: r.expiresOn, quantity: r.quantity } });
      return { batchId: batch.id, ...mv };
    });
  }

  private async anomalyInputs(c: Tx, u: AuthUser, b: any, qty: number, reasonCode: string | null, note: string | null): Promise<AnomalyResult> {
    const s = (await one(c, `SELECT removal_hold_score, removal_hard_pct, removal_hard_value FROM company_settings WHERE company_id = $1`, [b.company_id])) ?? { removal_hold_score: 50, removal_hard_pct: 50, removal_hard_value: 50000 };
    const hist = await rows<{ q: number }>(
      c,
      `SELECT -sm.quantity AS q FROM stock_movements sm JOIN product_variants v ON v.id = sm.variant_id JOIN products p ON p.id = v.product_id
        WHERE sm.branch_id = $1 AND sm.movement_type IN ('removal','write_off','adjustment') AND sm.quantity < 0
          AND p.category_id IS NOT DISTINCT FROM $2 AND sm.created_at > now() - interval '90 days'`,
      [b.branch_id, b.category_id],
    );
    const avgs = await one(
      c,
      `SELECT avg(-sm.quantity) FILTER (WHERE sm.actor_user_id = $2)::float AS user_avg,
              avg(-sm.quantity) FILTER (WHERE sm.actor_user_id <> $2 AND u.role_id = (SELECT role_id FROM users WHERE id = $2))::float AS peer_avg
         FROM stock_movements sm JOIN users u ON u.id = sm.actor_user_id
        WHERE sm.branch_id = $1 AND sm.movement_type IN ('removal','write_off','adjustment') AND sm.quantity < 0 AND sm.created_at > now() - interval '90 days'`,
      [b.branch_id, u.id],
    );
    const recent = await one(c, `SELECT count(*)::int AS n FROM stock_movements WHERE branch_id = $1 AND variant_id = $2 AND movement_type IN ('removal','write_off') AND created_at > now() - interval '24 hours'`, [b.branch_id, b.variant_id]);
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baku', hour: '2-digit', hour12: false }).format(new Date()));
    return scoreRemoval({
      quantity: qty, batchQuantity: b.quantity_on_hand, unitCost: Number(b.cost_price || b.purchase_price), daysLeft: b.days_left,
      reasonCode, note, branchHistory: hist.map((h) => Number(h.q)), userAvg: avgs?.user_avg ?? null, peerAvg: avgs?.peer_avg ?? null,
      recentSameVariant: recent.n, hour: hour % 24,
      settings: { holdScore: s.removal_hold_score, hardPct: s.removal_hard_pct, hardValue: Number(s.removal_hard_value) },
    });
  }

  /** Removal, write-off, adjustment or return. Decreases are scored; suspicious ones are held for HQ. */
  async move(u: AuthUser, r: MovementRequest) {
    return this.db.tx(u, async (c) => {
      const b = await one(
        c,
        `SELECT pb.*, v.full_name, v.cost_price, p.category_id, br.name AS branch_name,
                (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) AS days_left,
                (SELECT barcode FROM product_barcodes x WHERE x.variant_id = v.id ORDER BY is_primary DESC LIMIT 1) AS barcode
           FROM product_batches pb JOIN product_variants v ON v.id = pb.variant_id JOIN products p ON p.id = v.product_id JOIN branches br ON br.id = pb.branch_id
          WHERE pb.id = $1`,
        [r.batchId],
      );
      if (!b) throw new NotFoundException('Batch not found');
      assertBranchAccess(u, b.branch_id);
      const needed = { removal: 'inventory.remove_request', write_off: 'inventory.write_off', adjustment: 'inventory.adjust', return: 'inventory.adjust' }[r.type];
      if (!u.permissions.has(needed)) throw new ForbiddenException({ message: 'Missing permission', missing: [needed] });
      const delta = r.type === 'adjustment' ? r.quantity - b.quantity_on_hand : r.type === 'return' ? r.quantity : -r.quantity;
      if (delta === 0) throw new BadRequestException('Nothing to change');
      if (b.quantity_on_hand + delta < 0) throw new ConflictException(`Only ${b.quantity_on_hand} units on hand`);

      if (delta < 0) {
        const a = await this.anomalyInputs(c, u, b, -delta, r.reasonCode ?? null, r.note ?? null);
        if (a.hold) {
          const payload = {
            batchId: b.id, type: r.type, delta, quantityBefore: b.quantity_on_hand, quantityAfter: b.quantity_on_hand + delta,
            reasonCode: r.reasonCode ?? null, note: r.note ?? null, product: b.full_name, barcode: b.barcode, lot: b.lot_number,
            expiresOn: b.expires_on, branch: b.branch_name, accountCode: u.accountCode, employee: u.fullName,
          };
          const ap = await one(
            c,
            `INSERT INTO approval_requests (company_id, branch_id, kind, subject_id, payload, risk_score, risk_factors, requested_by)
             VALUES ($1, $2, 'stock_removal', $3, $4, $5, $6, $7) RETURNING id`,
            [u.companyId, b.branch_id, b.id, JSON.stringify(payload), a.score, JSON.stringify({ factors: a.factors, hardRule: a.hardRule }), u.id],
          );
          const severity = a.score >= 80 || a.hardRule ? 'high' : 'medium';
          const title = `Held: ${u.accountCode} wants to remove ${-delta} × ${b.full_name} (batch ${b.lot_number}, ${b.branch_name})`;
          await c.query(
            `INSERT INTO security_alerts (company_id, branch_id, user_id, kind, severity, title, details, approval_id) VALUES ($1, $2, $3, 'suspicious_stock_removal', $4, $5, $6, $7)`,
            [u.companyId, b.branch_id, u.id, severity, title, JSON.stringify({ ...payload, score: a.score, hardRule: a.hardRule }), ap.id],
          );
          await this.notify.toPermission(c, u.companyId!, 'inventory.approve_removal', { kind: 'approval', title, body: `Risk ${a.score}/100${a.hardRule ? ` · ${a.hardRule}` : ''}`, link: `/approvals?id=${ap.id}` });
          await this.notify.emailHq(
            c,
            u.companyId!,
            `Market AI: şübhəli stok silinməsi / suspicious stock removal (${a.score}/100)`,
            [
              `İşçi / Employee: ${u.fullName} (${u.accountCode})`,
              `Filial / Branch: ${b.branch_name}`,
              `Məhsul / Product: ${b.full_name}, barkod ${b.barcode ?? '-'}, partiya ${b.lot_number}`,
              `Miqdar / Quantity: ${-delta} (stok ${b.quantity_on_hand} → ${b.quantity_on_hand + delta})`,
              `Səbəb / Reason: ${r.reasonCode ?? '-'} ${r.note ?? ''}`,
              `Risk: ${a.score}/100 ${a.hardRule ?? ''}`,
              `Təsdiq və ya rədd üçün Market AI → Təsdiqlər bölməsinə daxil olun.`,
            ].join('\n'),
          );
          await this.audit.record(c, { companyId: u.companyId, branchId: b.branch_id, actorUserId: u.id, action: 'stock.removal_held', entityType: 'product_batch', entityId: b.id, after: payload, metadata: { score: a.score, factors: a.factors, hardRule: a.hardRule } });
          return { status: 'held' as const, approvalId: ap.id, score: a.score, factors: a.factors, hardRule: a.hardRule };
        }
        const mv = await this.applyMovement(c, { companyId: u.companyId!, batchId: b.id, type: r.type, delta, actor: u.id, reasonCode: r.reasonCode, note: r.note });
        await this.audit.record(c, { companyId: u.companyId, branchId: b.branch_id, actorUserId: u.id, action: `stock.${r.type}`, entityType: 'product_batch', entityId: b.id, before: { quantity: mv.before }, after: { quantity: mv.after }, metadata: { score: a.score } });
        return { status: 'applied' as const, ...mv, score: a.score, factors: a.factors };
      }
      const mv = await this.applyMovement(c, { companyId: u.companyId!, batchId: b.id, type: r.type, delta, actor: u.id, reasonCode: r.reasonCode, note: r.note });
      await this.audit.record(c, { companyId: u.companyId, branchId: b.branch_id, actorUserId: u.id, action: `stock.${r.type}`, entityType: 'product_batch', entityId: b.id, before: { quantity: mv.before }, after: { quantity: mv.after } });
      return { status: 'applied' as const, ...mv };
    });
  }

  /** Applies a held removal after approval, re-checking the stock that is on hand now. */
  async applyHeld(c: Tx, approver: AuthUser, ap: any): Promise<void> {
    const p = ap.payload;
    const b = await one(c, `SELECT quantity_on_hand FROM product_batches WHERE id = $1`, [p.batchId]);
    if (!b || b.quantity_on_hand + p.delta < 0) throw new ConflictException(`Stock changed since the request: only ${b?.quantity_on_hand ?? 0} units on hand now`);
    await this.applyMovement(c, { companyId: ap.company_id, batchId: p.batchId, type: p.type, delta: p.delta, actor: ap.requested_by, reasonCode: p.reasonCode, note: p.note, approvalId: ap.id });
  }

  reverse(u: AuthUser, movementId: number, note: string) {
    return this.db.tx(u, async (c) => {
      const m = await one(c, `SELECT * FROM stock_movements WHERE id = $1`, [movementId]);
      if (!m) throw new NotFoundException();
      assertBranchAccess(u, m.branch_id);
      if (await one(c, `SELECT 1 FROM stock_movements WHERE reverses_id = $1`, [movementId])) throw new ConflictException('Already reversed');
      if (m.movement_type === 'sale' || m.movement_type.startsWith('transfer')) throw new BadRequestException('Sales and transfers are corrected through their own flows');
      const mv = await this.applyMovement(c, { companyId: u.companyId!, batchId: m.batch_id, type: 'reversal', delta: -m.quantity, actor: u.id, note, reversesId: movementId });
      await this.audit.record(c, { companyId: u.companyId, branchId: m.branch_id, actorUserId: u.id, action: 'stock.reversed', entityType: 'stock_movement', entityId: String(movementId), metadata: { note } });
      return mv;
    });
  }

  setBlocked(u: AuthUser, batchId: string, blocked: boolean, reason: string | null) {
    return this.db.tx(u, async (c) => {
      const b = await one(c, `SELECT branch_id, status FROM product_batches WHERE id = $1 FOR UPDATE`, [batchId]);
      if (!b) throw new NotFoundException();
      assertBranchAccess(u, b.branch_id);
      if (b.status === 'expired' && !blocked) throw new BadRequestException('Expired batches cannot be unblocked');
      await c.query(`UPDATE product_batches SET status = $2, blocked_reason = $3 WHERE id = $1`, [batchId, blocked ? 'blocked' : 'active', blocked ? reason : null]);
      await this.audit.record(c, { companyId: u.companyId, branchId: b.branch_id, actorUserId: u.id, action: blocked ? 'batch.blocked' : 'batch.unblocked', entityType: 'product_batch', entityId: batchId, metadata: { reason } });
      return { ok: true };
    });
  }

  /**
   * Writes off every expired batch that still has stock in scope. Held back for people who may approve removals
   * (HQ): a bulk write-off skips the per-item review, so it needs the approver permission as well.
   */
  writeOffExpired(u: AuthUser, branchId?: string) {
    if (!u.permissions.has('inventory.write_off') || !u.permissions.has('inventory.approve_removal'))
      throw new ForbiddenException({ message: 'Missing permission', missing: ['inventory.write_off', 'inventory.approve_removal'] });
    const branch = scopedBranch(u, branchId);
    return this.db.tx(u, async (c) => {
      const list = await rows(
        c,
        `SELECT pb.id, pb.branch_id, pb.quantity_on_hand, COALESCE(NULLIF(v.cost_price, 0), pb.purchase_price, 0)::bigint AS unit_cost
           FROM product_batches pb JOIN product_variants v ON v.id = pb.variant_id
          WHERE pb.company_id = $2 AND pb.status = 'expired' AND pb.quantity_on_hand > 0
            AND pb.expires_on <= (now() AT TIME ZONE 'Asia/Baku')::date AND ($1::uuid IS NULL OR pb.branch_id = $1)
          ORDER BY pb.expires_on`,
        [branch, u.companyId],
      );
      let batches = 0;
      let units = 0;
      let value = 0;
      for (const b of list) {
        await this.applyMovement(c, {
          companyId: u.companyId!, batchId: b.id, type: 'write_off', delta: -b.quantity_on_hand, actor: u.id,
          reasonCode: 'expired', note: 'Bulk write-off of expired stock',
        });
        batches++;
        units += b.quantity_on_hand;
        value += b.quantity_on_hand * Number(b.unit_cost);
      }
      await this.audit.record(c, {
        companyId: u.companyId, branchId: branch, actorUserId: u.id, action: 'stock.expired_bulk_write_off',
        entityType: 'product_batch', metadata: { batches, units, value },
      });
      return { batches, units, value };
    });
  }

  /** Every batch whose expiry date has passed (any status), for the "Expired" page. */
  expiredList(u: AuthUser, q: { branchId?: string }) {
    const branch = scopedBranch(u, q.branchId);
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT pb.id, pb.lot_number, pb.expires_on, pb.quantity_on_hand, pb.status, pb.branch_id, br.name AS branch_name, br.code AS branch_code,
                v.full_name, v.sku, g.name AS group_name,
                ((now() AT TIME ZONE 'Asia/Baku')::date - pb.expires_on) AS days_over,
                (pb.quantity_on_hand * COALESCE(NULLIF(v.cost_price, 0), pb.purchase_price, 0))::bigint AS value
           FROM product_batches pb JOIN branches br ON br.id = pb.branch_id
           JOIN product_variants v ON v.id = pb.variant_id JOIN products p ON p.id = v.product_id JOIN product_groups g ON g.id = p.group_id
          WHERE v.deleted_at IS NULL AND pb.expires_on <= (now() AT TIME ZONE 'Asia/Baku')::date AND ($1::uuid IS NULL OR pb.branch_id = $1)
          ORDER BY pb.expires_on DESC, v.full_name
          LIMIT 3000`,
        [branch],
      ),
    );
  }

  /**
   * Deletes expired batches from the database for good: the batch, its stock ledger rows, proposals, campaign items and
   * transfer requests. Sales history is kept (its batch link is cleared). One audit record keeps a summary of what was deleted.
   */
  purgeExpired(u: AuthUser, b: { ids?: string[]; branchId?: string | null }) {
    if (!u.permissions.has('inventory.write_off') || !u.permissions.has('inventory.approve_removal'))
      throw new ForbiddenException({ message: 'Missing permission', missing: ['inventory.write_off', 'inventory.approve_removal'] });
    const branch = scopedBranch(u, b.branchId);
    return this.db.tx(u, async (c) => {
      const list = await rows(
        c,
        `SELECT pb.id, pb.branch_id, pb.lot_number, pb.expires_on, pb.quantity_on_hand, v.full_name
           FROM product_batches pb JOIN product_variants v ON v.id = pb.variant_id
          WHERE pb.company_id = $2 AND pb.expires_on <= (now() AT TIME ZONE 'Asia/Baku')::date
            AND ($1::uuid IS NULL OR pb.branch_id = $1) AND ($3::uuid[] IS NULL OR pb.id = ANY($3))
          FOR UPDATE OF pb`,
        [branch, u.companyId, b.ids ?? null],
      );
      if (!list.length) return { batches: 0, units: 0 };
      const ids = list.map((x) => x.id);
      await c.query(`SELECT set_config('app.purging_batches', 'on', true)`);
      await c.query(`UPDATE approval_requests SET status = 'cancelled' WHERE kind = 'stock_removal' AND status = 'pending' AND subject_id = ANY($1::text[])`, [ids]);
      await c.query(`UPDATE sales_history SET batch_id = NULL WHERE batch_id = ANY($1)`, [ids]);
      await c.query(`DELETE FROM campaign_items WHERE batch_id = ANY($1)`, [ids]);
      await c.query(`DELETE FROM discount_proposals WHERE batch_id = ANY($1)`, [ids]);
      await c.query(`UPDATE stock_transfer_requests SET received_batch_id = NULL WHERE received_batch_id = ANY($1) AND NOT (batch_id = ANY($1))`, [ids]);
      await c.query(`DELETE FROM stock_transfer_requests WHERE batch_id = ANY($1)`, [ids]);
      await c.query(`DELETE FROM stock_movements WHERE batch_id = ANY($1)`, [ids]);
      await c.query(`DELETE FROM product_batches WHERE id = ANY($1)`, [ids]);
      const units = list.reduce((s, x) => s + Number(x.quantity_on_hand), 0);
      await this.audit.record(c, {
        companyId: u.companyId, branchId: branch, actorUserId: u.id, action: 'stock.expired_purge', entityType: 'product_batch',
        metadata: {
          batches: list.length, units,
          items: list.slice(0, 200).map((x) => ({ product: x.full_name, lot: x.lot_number, expiresOn: x.expires_on, qty: x.quantity_on_hand, branchId: x.branch_id })),
        },
      });
      return { batches: list.length, units };
    });
  }

  /** Marks batches past their expiry date as expired, ends their campaign items and proposals. Runs for all companies. */
  async expireDue(): Promise<number> {
    return this.db.platform(async (c) => {
      const due = await rows(c, `SELECT id, company_id, branch_id, variant_id, quantity_on_hand FROM product_batches
                                  WHERE expires_on <= (now() AT TIME ZONE 'Asia/Baku')::date AND status IN ('active','discounted','blocked','depleted') FOR UPDATE`);
      for (const b of due) {
        await c.query(`UPDATE product_batches SET status = 'expired' WHERE id = $1`, [b.id]);
        await c.query(
          `INSERT INTO stock_movements (company_id, branch_id, batch_id, variant_id, movement_type, quantity, quantity_before, quantity_after, reason_code, note)
           VALUES ($1, $2, $3, $4, 'expiry_block', 0, $5, $5, 'expired', 'Blocked automatically at expiry')`,
          [b.company_id, b.branch_id, b.id, b.variant_id, b.quantity_on_hand],
        );
        await c.query(`UPDATE campaign_items SET status = 'ended' WHERE batch_id = $1 AND status IN ('pending','active')`, [b.id]);
        await c.query(`UPDATE discount_proposals SET status = 'expired' WHERE batch_id = $1 AND status = 'proposed'`, [b.id]);
      }
      return due.length;
    });
  }
}
