import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { parse, todayBaku } from '../common/http';
import { holidayOn } from './holidays';
import { AiService } from './ai.service';

const Decision = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().max(500).optional().nullable() });

@Controller('ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Post('run')
  @HttpCode(200)
  @RequirePermissions('discount.view')
  run(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ branchId: z.string().uuid().optional(), groupId: z.string().uuid().optional() }), body ?? {});
    return this.ai.run(u, b);
  }

  /** The holiday the discount engine is currently taking into account (null when none is close). */
  @Get('holiday')
  @RequirePermissions('discount.view')
  holiday() {
    return { holiday: holidayOn(todayBaku()) };
  }

  /** Today's journal: 80% critical, 15% high, 5% medium/low products (see AiService.journal). */
  @Get('journal')
  @RequirePermissions('discount.view')
  journal(@CurrentUser() u: AuthUser, @Query() q: { branchId?: string; size?: string }) {
    return this.ai.journal(u, q);
  }

  @Post('journal/export')
  @HttpCode(200)
  @RequirePermissions('journal.export')
  journalExport(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ branchId: z.string().uuid().nullish(), count: z.number().int().min(0).max(1000), kind: z.enum(['print', 'pdf']) }), body);
    return this.ai.journalExported(u, b);
  }

  /** Forecast journal for a future day: stock close to expiry on that day with the discount advised then. */
  @Get('preview')
  @RequirePermissions('discount.view')
  preview(@CurrentUser() u: AuthUser, @Query() q: { date?: string; branchId?: string }) {
    return this.ai.preview(u, q);
  }

  @Get('events')
  @RequirePermissions('discount.view')
  events(@CurrentUser() u: AuthUser) {
    return this.ai.events(u);
  }

  @Post('events')
  @RequirePermissions('discount.approve')
  addEvent(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
        name: z.string().trim().min(1).max(80),
        theme: z.enum(['classic', 'newyear', 'novruz', 'women', 'eid', 'nature', 'valentine', 'celebration']).nullish(),
      }),
      body,
    );
    return this.ai.addEvent(u, b);
  }

  @Delete('events/:id')
  @RequirePermissions('discount.approve')
  removeEvent(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.ai.removeEvent(u, id);
  }

  @Get('simulate/:batchId')
  @RequirePermissions('discount.view')
  simulate(@CurrentUser() u: AuthUser, @Param('batchId', ParseUUIDPipe) id: string) {
    return this.ai.simulate(u, id);
  }

  @Get('proposals')
  @RequirePermissions('discount.view')
  proposals(@CurrentUser() u: AuthUser, @Query() q: { status?: string; branchId?: string }) {
    return this.ai.proposals(u, q);
  }

  @Post('proposals/:id/decision')
  @HttpCode(200)
  @RequirePermissions('discount.approve')
  decide(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(Decision, body);
    return this.ai.decide(u, id, b.decision, b.note ?? null);
  }

  @Post('proposals/:id/end')
  @HttpCode(200)
  @RequirePermissions('discount.approve')
  end(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.ai.endDiscount(u, id);
  }

  @Get('config')
  @RequirePermissions('discount.view')
  config(@CurrentUser() u: AuthUser) {
    return this.ai.getConfig(u);
  }

  @Put('config')
  @RequirePermissions('ai.configure')
  save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.ai.saveConfig(u, (body as any)?.config ?? body);
  }
}

@Module({ controllers: [AiController], providers: [AiService], exports: [AiService] })
export class AiModule {}
