import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { parse, toQapik } from '../common/http';
import { InventoryService } from './inventory.service';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

@Controller('inventory')
export class InventoryController {
  constructor(private readonly svc: InventoryService) {}

  @Get('batches')
  @RequirePermissions('batch.view')
  batches(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    return this.svc.batches(u, q);
  }

  @Get('movements')
  @RequirePermissions('inventory.view')
  movements(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    return this.svc.movements(u, q);
  }

  @Post('receipts')
  @RequirePermissions('batch.edit')
  receive(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(
      z.object({
        branchId: z.string().uuid(), variantId: z.string().uuid(), lotNumber: z.string().trim().min(1).max(64),
        serialNumber: z.string().trim().max(64).nullish(), manufacturedOn: isoDate.nullish(), expiresOn: isoDate,
        quantity: z.coerce.number().int().positive().max(1_000_000),
        purchasePrice: z.union([z.number(), z.string()]).transform((v) => toQapik(v)).nullish(), supplierId: z.string().uuid().nullish(),
      }),
      body,
    );
    return this.svc.receive(u, b);
  }

  @Post('movements')
  @RequirePermissions('inventory.view')
  move(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(
      z.object({
        batchId: z.string().uuid(), type: z.enum(['removal', 'write_off', 'adjustment', 'return']),
        quantity: z.coerce.number().int().min(0).max(1_000_000),
        reasonCode: z.enum(['expired', 'damaged', 'recall', 'theft', 'count_correction', 'customer_return', 'quality', 'other']).nullish(),
        note: z.string().trim().max(500).nullish(),
      }),
      body,
    );
    return this.svc.move(u, b);
  }

  @Post('movements/:id/reverse')
  @RequirePermissions('inventory.adjust')
  reverse(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ note: z.string().trim().min(3).max(500) }), body);
    return this.svc.reverse(u, Number(id), b.note);
  }

  @Post('batches/:id/block')
  @RequirePermissions('batch.edit')
  block(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ blocked: z.boolean(), reason: z.string().trim().max(300).nullish() }), body);
    return this.svc.setBlocked(u, id, b.blocked, b.reason ?? null);
  }
}
