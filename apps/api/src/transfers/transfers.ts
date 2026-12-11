import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { assertBranchAccess, Db, one, rows, type Tx } from '../common/db.service';
import { parse } from '../common/http';
import { InventoryModule } from '../inventory/inventory.module';
import { InventoryService } from '../inventory/inventory.service';
import { NotifyService } from '../notify/notify.service';

const CreateSchema = z.object({
  batchId: z.string().uuid(),
  toBranchId: z.string().uuid(),
  quantity: z.number().int().positive(),
  reason: z.string().trim().max(500).optional().nullable(),
  source: z.enum(['manual', 'ai']).default('manual'),
  expectedGain: z.number().int().optional().nullable(),
  transportCost: z.number().int().min(0).optional(),
});

/** Lifecycle: proposed → approved → in_transit (transfer_out) → received (new batch + transfer_in). Rejected or cancelled before dispatch. */
@Injectable()
export class TransfersService {
  constructor(private readonly db: Db, private readonly inventory: InventoryService, private readonly audit: AuditService, private readonly notify: NotifyService) {}

  list(u: AuthUser, q: { status?: string }) {
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT t.*, fb.name AS from_name, tb.name AS to_name, v.full_name, v.sku, pb.lot_number, pb.expires_on,
                (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) AS days_left,
                ru.full_name AS requested_name, au.full_name AS approved_name, rcv.full_name AS received_name
           FROM stock_transfer_requests t JOIN branches fb ON fb.id = t.from_branch_id JOIN branches tb ON tb.id = t.to_branch_id
           JOIN product_variants v ON v.id = t.variant_id JOIN product_batches pb ON pb.id = t.batch_id
           LEFT JOIN users ru ON ru.id = t.requested_by LEFT JOIN users au ON au.id = t.approved_by LEFT JOIN users rcv ON rcv.id = t.received_by
          WHERE ($1::text IS NULL OR t.status = $1) AND ($2::uuid IS NULL OR t.from_branch_id = $2 OR t.to_branch_id = $2)
          ORDER BY t.created_at DESC LIMIT 300`,
        [q.status || null, u.scope === 'branch' ? u.branchId : null],
      ),
    );
  }

  private async load(c: Tx, id: string) {
    const t = await one(c, `SELECT t.*, v.full_name, (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) AS days_left FROM stock_transfer_requests t
                             JOIN product_variants v ON v.id = t.variant_id JOIN product_batches pb ON pb.id = t.batch_id WHERE t.id = $1 FOR UPDATE OF t`, [id]);
    if (!t) throw new NotFoundException();
    return t;
  }

  create(u: AuthUser, b: z.infer<typeof CreateSchema>) {
    return this.db.tx(u, async (c) => {
      const batch = await one(c, `SELECT pb.*, v.full_name, (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) AS days_left FROM product_batches pb JOIN product_variants v ON v.id = pb.variant_id WHERE pb.id = $1`, [b.batchId]);
      if (!batch) throw new NotFoundException('Batch not found');
      assertBranchAccess(u, batch.branch_id);
      if (batch.branch_id === b.toBranchId) throw new BadRequestException('Destination must be another branch');
      if (batch.days_left < 2) throw new BadRequestException('Too close to expiry to transfer');
      if (!['active', 'discounted'].includes(batch.status)) throw new BadRequestException(`Batch is ${batch.status}`);
      const reserved = await one(c, `SELECT COALESCE(sum(quantity), 0)::int AS q FROM stock_transfer_requests WHERE batch_id = $1 AND status IN ('proposed','approved')`, [b.batchId]);
      if (b.quantity > batch.quantity_on_hand - reserved.q) throw new BadRequestException(`Only ${batch.quantity_on_hand - reserved.q} units available to transfer`);
      const to = await one(c, `SELECT id, name FROM branches WHERE id = $1 AND status = 'active' AND deleted_at IS NULL`, [b.toBranchId]);
      if (!to) throw new NotFoundException('Destination branch not found');
      const t = await one(
        c,
        `INSERT INTO stock_transfer_requests (company_id, from_branch_id, to_branch_id, batch_id, variant_id, quantity, transport_cost, expected_gain, reason, source, requested_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [u.companyId, batch.branch_id, to.id, batch.id, batch.variant_id, b.quantity, b.transportCost ?? 0, b.expectedGain ?? null, b.reason ?? null, b.source, u.id],
      );
      await c.query(`INSERT INTO approval_requests (company_id, branch_id, kind, subject_id, payload, requested_by) VALUES ($1, $2, 'transfer', $3, $4, $5)`, [u.companyId, batch.branch_id, t.id, JSON.stringify({ product: batch.full_name, quantity: b.quantity, to: to.name }), u.id]);
      await this.notify.toPermission(c, u.companyId!, 'transfer.approve', { kind: 'transfer_pending', title: `Transfer sorğusu / Transfer request: ${batch.full_name} × ${b.quantity} → ${to.name}`, link: '/transfers' });
      await this.audit.record(c, { companyId: u.companyId, branchId: batch.branch_id, actorUserId: u.id, action: 'transfer.requested', entityType: 'stock_transfer_request', entityId: t.id, after: b });
      return { id: t.id };
    });
  }

  decide(u: AuthUser, id: string, decision: 'approved' | 'rejected', note: string | null) {
    return this.db.tx(u, async (c) => {
      const t = await this.load(c, id);
      if (t.status !== 'proposed') throw new BadRequestException(`Transfer is ${t.status}`);
      if (t.requested_by === u.id) throw new ForbiddenException('You cannot approve your own request');
      await c.query(`UPDATE stock_transfer_requests SET status = $2, approved_by = $3 WHERE id = $1`, [id, decision, u.id]);
      await c.query(`UPDATE approval_requests SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE kind = 'transfer' AND subject_id = $1 AND status = 'pending'`, [id, decision, u.id, note]);
      if (decision === 'approved') await this.notify.toPermission(c, t.company_id, 'transfer.receive', { kind: 'transfer_dispatch', title: `Göndərməyə hazırlayın / Prepare dispatch: ${t.full_name} × ${t.quantity}`, link: '/transfers' }, t.from_branch_id);
      if (t.requested_by) await this.notify.toUser(c, t.company_id, t.requested_by, { kind: 'transfer_result', title: `Transfer ${decision === 'approved' ? 'təsdiqləndi / approved' : 'rədd edildi / rejected'}: ${t.full_name}`, link: '/transfers' });
      await this.audit.record(c, { companyId: u.companyId, branchId: t.from_branch_id, actorUserId: u.id, action: `transfer.${decision}`, entityType: 'stock_transfer_request', entityId: id, metadata: { note } });
      return { ok: true };
    });
  }

  dispatch(u: AuthUser, id: string) {
    return this.db.tx(u, async (c) => {
      const t = await this.load(c, id);
      assertBranchAccess(u, t.from_branch_id);
      if (t.status !== 'approved') throw new BadRequestException('Only an approved transfer can be dispatched');
      if (t.days_left < 1) throw new BadRequestException('Batch has expired');
      await this.inventory.applyMovement(c, { companyId: t.company_id, batchId: t.batch_id, type: 'transfer_out', delta: -t.quantity, actor: u.id, reasonCode: 'transfer', transferId: id });
      await c.query(`UPDATE stock_transfer_requests SET status = 'in_transit' WHERE id = $1`, [id]);
      await this.notify.toPermission(c, t.company_id, 'transfer.receive', { kind: 'transfer_incoming', title: `Yolda / Incoming: ${t.full_name} × ${t.quantity}`, link: '/transfers' }, t.to_branch_id);
      await this.audit.record(c, { companyId: u.companyId, branchId: t.from_branch_id, actorUserId: u.id, action: 'transfer.dispatched', entityType: 'stock_transfer_request', entityId: id });
      return { ok: true };
    });
  }

  /** Receiving creates (or tops up) the same lot at the destination; any shortfall raises a security alert. */
  receive(u: AuthUser, id: string, receivedQty: number) {
    return this.db.tx(u, async (c) => {
      const t = await this.load(c, id);
      assertBranchAccess(u, t.to_branch_id);
      if (t.status !== 'in_transit') throw new BadRequestException('Transfer is not in transit');
      if (receivedQty > t.quantity) throw new BadRequestException('Received more than was sent');
      const src = await one(c, `SELECT * FROM product_batches WHERE id = $1`, [t.batch_id]);
      let dest = await one(c, `SELECT id FROM product_batches WHERE branch_id = $1 AND variant_id = $2 AND lot_number = $3 AND expires_on = $4`, [t.to_branch_id, t.variant_id, src.lot_number, src.expires_on]);
      if (!dest) {
        dest = await one(
          c,
          `INSERT INTO product_batches (company_id, branch_id, variant_id, supplier_id, lot_number, serial_number, manufactured_on, expires_on, purchase_price, quantity_received, quantity_on_hand)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, 0) RETURNING id`,
          [t.company_id, t.to_branch_id, t.variant_id, src.supplier_id, src.lot_number, src.serial_number, src.manufactured_on, src.expires_on, src.purchase_price],
        );
      }
      if (receivedQty > 0) {
        await c.query(`UPDATE product_batches SET quantity_received = quantity_received + $2 WHERE id = $1`, [dest.id, receivedQty]);
        await this.inventory.applyMovement(c, { companyId: t.company_id, batchId: dest.id, type: 'transfer_in', delta: receivedQty, actor: u.id, reasonCode: 'transfer', transferId: id });
      }
      await c.query(`UPDATE stock_transfer_requests SET status = 'received', received_qty = $2, received_by = $3, received_batch_id = $4 WHERE id = $1`, [id, receivedQty, u.id, dest.id]);
      if (receivedQty < t.quantity) {
        await c.query(
          `INSERT INTO security_alerts (company_id, branch_id, user_id, kind, severity, title, details) VALUES ($1, $2, $3, 'transfer_shortfall', $4, $5, $6)`,
          [t.company_id, t.to_branch_id, u.id, t.quantity - receivedQty > t.quantity * 0.2 ? 'high' : 'medium', `Transfer çatışmazlığı / shortfall: ${t.full_name}`, JSON.stringify({ transferId: id, sent: t.quantity, received: receivedQty })],
        );
        await this.notify.toPermission(c, t.company_id, 'security.view', { kind: 'security_alert', title: `Transfer shortfall: ${t.full_name} (${t.quantity - receivedQty})`, link: '/security' });
      }
      await this.audit.record(c, { companyId: u.companyId, branchId: t.to_branch_id, actorUserId: u.id, action: 'transfer.received', entityType: 'stock_transfer_request', entityId: id, after: { sent: t.quantity, received: receivedQty } });
      return { ok: true, batchId: dest.id };
    });
  }

  cancel(u: AuthUser, id: string) {
    return this.db.tx(u, async (c) => {
      const t = await this.load(c, id);
      if (!['proposed', 'approved'].includes(t.status)) throw new BadRequestException('Only a transfer that has not left can be cancelled');
      if (t.requested_by !== u.id && !u.permissions.has('transfer.approve')) throw new ForbiddenException();
      await c.query(`UPDATE stock_transfer_requests SET status = 'cancelled' WHERE id = $1`, [id]);
      await c.query(`UPDATE approval_requests SET status = 'cancelled' WHERE kind = 'transfer' AND subject_id = $1 AND status = 'pending'`, [id]);
      await this.audit.record(c, { companyId: u.companyId, branchId: t.from_branch_id, actorUserId: u.id, action: 'transfer.cancelled', entityType: 'stock_transfer_request', entityId: id });
      return { ok: true };
    });
  }
}

const Decision = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().max(500).optional().nullable() });

@Controller('transfers')
export class TransfersController {
  constructor(private readonly svc: TransfersService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: { status?: string }) {
    if (!u.permissions.has('transfer.view') && !u.permissions.has('transfer.receive')) throw new ForbiddenException({ message: 'Missing permission', missing: ['transfer.view'] });
    return this.svc.list(u, q);
  }

  @Post()
  @RequirePermissions('transfer.request')
  create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.create(u, parse(CreateSchema, body));
  }

  @Post(':id/decision')
  @HttpCode(200)
  @RequirePermissions('transfer.approve')
  decide(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(Decision, body);
    return this.svc.decide(u, id, b.decision, b.note ?? null);
  }

  @Post(':id/dispatch')
  @HttpCode(200)
  @RequirePermissions('transfer.receive')
  dispatch(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.dispatch(u, id);
  }

  @Post(':id/receive')
  @HttpCode(200)
  @RequirePermissions('transfer.receive')
  receive(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.svc.receive(u, id, parse(z.object({ receivedQty: z.number().int().min(0) }), body).receivedQty);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('transfer.view')
  cancel(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.cancel(u, id);
  }
}

@Module({ imports: [InventoryModule], controllers: [TransfersController], providers: [TransfersService] })
export class TransfersModule {}
