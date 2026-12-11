import { Controller, Get, Injectable, Module, NotFoundException, Param, Query } from '@nestjs/common';
import { Public } from '../common/auth-user';
import { Db, one, rows } from '../common/db.service';

/** Customer-facing deals: only sellable (not expired, not blocked) batches with an approved, live discount at public branches. */
@Injectable()
export class PublicService {
  constructor(private readonly db: Db) {}

  deals(companyCode: string, q: { branch?: string; q?: string }) {
    return this.db.platform(async (c) => {
      const co = await one(c, `SELECT id, name, is_demo FROM companies WHERE code = $1 AND status = 'active' AND deleted_at IS NULL`, [companyCode.toUpperCase()]);
      if (!co) throw new NotFoundException('Store not found');
      const branches = await rows(c, `SELECT id, code, name, address, city, latitude::float, longitude::float FROM branches WHERE company_id = $1 AND is_public AND status = 'active' AND deleted_at IS NULL ORDER BY name`, [co.id]);
      const deals = await rows(
        c,
        `SELECT DISTINCT ON (sb.id) sb.id, v.full_name, v.image_url, v.size_value::float, v.size_unit, g.name AS group_name, cat.name AS category, br.code AS branch_code, br.name AS branch_name,
                dp.current_price, dp.proposed_price, dp.discount_pct::float, sb.expires_on, sb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date AS days_left,
                LEAST(sb.quantity_on_hand, 50) AS available
           FROM sellable_batches sb JOIN discount_proposals dp ON dp.batch_id = sb.id AND dp.status = 'approved' AND (dp.valid_to IS NULL OR dp.valid_to > now())
           JOIN branches br ON br.id = sb.branch_id AND br.is_public AND br.status = 'active'
           JOIN product_variants v ON v.id = sb.variant_id JOIN products p ON p.id = v.product_id JOIN product_groups g ON g.id = p.group_id LEFT JOIN categories cat ON cat.id = p.category_id
           LEFT JOIN branch_inventory bi ON bi.branch_id = sb.branch_id AND bi.variant_id = sb.variant_id
          WHERE sb.company_id = $1 AND COALESCE(bi.listed_online, true) AND ($2::text IS NULL OR br.code = $2) AND ($3::text IS NULL OR v.full_name ILIKE '%' || $3 || '%')
          ORDER BY sb.id, dp.created_at DESC`,
        [co.id, q.branch ? q.branch.toUpperCase() : null, q.q || null],
      );
      deals.sort((a, b) => b.discount_pct - a.discount_pct);
      return { store: { name: co.name, isDemo: co.is_demo }, branches, deals };
    });
  }
}

@Controller('public')
export class PublicController {
  constructor(private readonly svc: PublicService) {}

  @Public()
  @Get('stores/:code/deals')
  deals(@Param('code') code: string, @Query() q: { branch?: string; q?: string }) {
    return this.svc.deals(code, q);
  }
}

@Module({ controllers: [PublicController], providers: [PublicService] })
export class PublicSiteModule {}
