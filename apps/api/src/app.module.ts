import { type DynamicModule, Module } from '@nestjs/common';
import { AiModule } from './ai/ai.controller';
import { AnalyticsModule } from './analytics/analytics';
import { ApprovalsModule } from './approvals/approvals.controller';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { CampaignsModule } from './campaigns/campaigns';
import { CatalogModule } from './catalog/catalog.module';
import { CommonModule } from './common/common.module';
import { loadEnv } from './config/env';
import { DashboardModule } from './dashboard/dashboard';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health/health.controller';
import { ImportModule } from './importer/importer';
import { InventoryModule } from './inventory/inventory.module';
import { NotifyModule } from './notify/notify.module';
import { OrgModule } from './org/org';
import { AccessRequestsModule } from './access/access-requests';
import { BoycottModule } from './boycott/boycott';
import { PricingModule } from './pricing/pricing';
import { PreviewModule } from './preview/preview.module';
import { SecurityModule } from './security/security';
import { TransfersModule } from './transfers/transfers';

/** The demo preview is only mounted when explicitly enabled, and never in production. */
export function previewEnabled(env = loadEnv()): boolean {
  if (env.NODE_ENV === 'production') return false;
  return env.PREVIEW_API_ENABLED ?? env.NODE_ENV === 'development';
}

@Module({})
export class AppModule {
  static register(): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DatabaseModule, CommonModule, AuditModule, NotifyModule, AuthModule,
        CatalogModule, InventoryModule, ApprovalsModule, AiModule, CampaignsModule, TransfersModule,
        OrgModule, PricingModule, AccessRequestsModule, BoycottModule, SecurityModule, DashboardModule, AnalyticsModule, ImportModule,
        ...(previewEnabled() ? [PreviewModule] : []),
      ],
      controllers: [HealthController],
    };
  }
}
