import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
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
