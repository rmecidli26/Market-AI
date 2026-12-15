import { Body, ConflictException, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { Db, one, rows, type Tx } from '../common/db.service';
import { parse } from '../common/http';

/**
 * Ready-made lists the admin may add (each entry can be removed or switched off afterwards). They only record that a
 * public boycott call exists: whether a call is fair is not for this program to say, the company decides what to hide.
 */
export const PACKS = [
  {
    id: 'az-social',
    label: 'Azərbaycan: sosial şəbəkə çağırışı',
    source: 'jam-news.net: xarici restoran şəbəkələri və bir gigiyenik məhsul istehsalçısı boykot çağırışı',
    items: [
      { pattern: "McDonald", label: "McDonald's" },
      { pattern: 'Burger King', label: 'Burger King' },
      { pattern: "Papa John", label: "Papa John's" },
      { pattern: 'Johnson', label: "Johnson & Johnson (gigiyenik məhsullar)" },
    ],
  },
  {
    id: 'bds',
    label: 'BDS hərəkatının çağırış etdiyi markalar (ərzaq və məişət)',
    source: 'bdsmovement.net, ethicalconsumer.org (Boycat siyahısı), aljazeera.com',
    items: [
      { pattern: 'Coca-Cola', label: 'Coca-Cola' },
      { pattern: 'Coca Cola', label: 'Coca Cola' },
      { pattern: 'Fanta', label: 'Fanta (Coca-Cola markası)' },
      { pattern: 'Sprite', label: 'Sprite (Coca-Cola markası)' },
      { pattern: 'Schweppes', label: 'Schweppes (Coca-Cola markası)' },
      { pattern: 'SodaStream', label: 'SodaStream' },
      { pattern: 'Sabra', label: 'Sabra' },
      { pattern: 'Osem', label: 'Osem' },
      { pattern: 'Ahava', label: 'Ahava' },
      { pattern: 'Carrefour', label: 'Carrefour' },
    ],
  },
] as const;

const PatternSchema = z.string().trim().min(2).max(60).regex(/^[^%_\\]+$/, 'Pattern may not contain % _ \\');

@Injectable()
export class BoycottService {
  constructor(private readonly db: Db, private readonly audit: AuditService) {}

  /** Re-checks every product of the company (read-hiding is off inside write requests, so all rows are seen). */
  private refresh(c: Tx, companyId: string) {
    return c.query(`SELECT app.boycott_refresh($1)`, [companyId]);
  }

  async state(u: AuthUser) {
    return this.db.tx(u, async (c) => {
      await c.query(`SELECT set_config('app.hide_boycott', 'off', true)`); // this page must see the hidden products
      await c.query(`INSERT INTO company_settings (company_id) VALUES ($1) ON CONFLICT DO NOTHING`, [u.companyId]);
      const s = await one(c, `SELECT boycott_filter AS enabled FROM company_settings WHERE company_id = $1`, [u.companyId]);
      const brands = await rows(c, `SELECT id, pattern, label, source, active, created_at FROM boycott_brands ORDER BY lower(pattern)`);
      const hidden = await one(c, `SELECT count(*)::int AS n FROM boycott_hidden_variants WHERE reason = 'boycott'`);
      const matches = await rows(
        c,
        `SELECT v.full_name, v.sku FROM boycott_hidden_variants h JOIN product_variants v ON v.id = h.variant_id WHERE h.reason = 'boycott' ORDER BY v.full_name LIMIT 40`,
      );
      const have = new Set(brands.map((b: any) => String(b.pattern).trim().toLowerCase()));
      return {
        enabled: !!s?.enabled,
        hidden: hidden?.n ?? 0,
        matches,
        brands,
        packs: PACKS.map((p) => ({ id: p.id, label: p.label, source: p.source, items: p.items, missing: p.items.filter((i) => !have.has(i.pattern.toLowerCase())).length })),
      };
    });
  }

  setEnabled(u: AuthUser, enabled: boolean) {
    return this.db.tx(u, async (c) => {
      await c.query(`INSERT INTO company_settings (company_id) VALUES ($1) ON CONFLICT DO NOTHING`, [u.companyId]);
      await c.query(`UPDATE company_settings SET boycott_filter = $2, updated_at = now() WHERE company_id = $1`, [u.companyId, enabled]);
      await this.refresh(c, u.companyId!);
      const n = await one(c, `SELECT count(*)::int AS n FROM boycott_hidden_variants WHERE reason = 'boycott'`);
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: enabled ? 'boycott.enabled' : 'boycott.disabled', entityType: 'company', entityId: u.companyId, metadata: { hidden: n?.n ?? 0 } });
      return { enabled, hidden: n?.n ?? 0 };
    });
  }

  addBrand(u: AuthUser, b: { pattern: string; label?: string | null; source?: string | null }) {
    return this.db.tx(u, async (c) => {
      const dup = await one(c, `SELECT 1 FROM boycott_brands WHERE lower(btrim(pattern)) = lower($1)`, [b.pattern.trim()]);
      if (dup) throw new ConflictException('Already on the list');
      const r = await one(c, `INSERT INTO boycott_brands (company_id, pattern, label, source, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [u.companyId, b.pattern.trim(), b.label?.trim() || null, b.source?.trim() || null, u.id]);
      await this.refresh(c, u.companyId!);
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'boycott.brand_added', entityType: 'boycott_brand', entityId: r.id, metadata: { pattern: b.pattern } });
      return { id: r.id };
    });
  }

  setActive(u: AuthUser, id: string, active: boolean) {
    return this.db.tx(u, async (c) => {
      const r = await c.query(`UPDATE boycott_brands SET active = $2 WHERE id = $1`, [id, active]);
      if (!r.rowCount) throw new NotFoundException();
      await this.refresh(c, u.companyId!);
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'boycott.brand_toggled', entityType: 'boycott_brand', entityId: id, metadata: { active } });
      return { ok: true };
    });
  }

  removeBrand(u: AuthUser, id: string) {
    return this.db.tx(u, async (c) => {
      const r = await one(c, `DELETE FROM boycott_brands WHERE id = $1 RETURNING pattern`, [id]);
      if (!r) throw new NotFoundException();
      await this.refresh(c, u.companyId!);
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'boycott.brand_removed', entityType: 'boycott_brand', entityId: id, metadata: { pattern: r.pattern } });
      return { ok: true };
    });
  }

  /**
   * The one-click button in Settings. On: every ready-made list is added (entries already on the list, even switched
   * off, are left as they are) and the filter is turned on, so Coca-Cola and the other listed products leave all screens
   * at once. Off: the filter is turned off and everything is visible again. Nothing is ever deleted from the database.
   */
  quick(u: AuthUser, on: boolean) {
    return this.db.tx(u, async (c) => {
      let added = 0;
      if (on) {
        for (const pack of PACKS) {
          for (const i of pack.items) {
            const r = await c.query(
              `INSERT INTO boycott_brands (company_id, pattern, label, source, created_by) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
              [u.companyId, i.pattern, i.label, pack.label, u.id],
            );
            added += r.rowCount ?? 0;
          }
        }
      }
      await c.query(`INSERT INTO company_settings (company_id) VALUES ($1) ON CONFLICT DO NOTHING`, [u.companyId]);
      await c.query(`UPDATE company_settings SET boycott_filter = $2, updated_at = now() WHERE company_id = $1`, [u.companyId, on]);
      await this.refresh(c, u.companyId!);
      const n = await one(c, `SELECT count(*)::int AS n FROM boycott_hidden_variants WHERE reason = 'boycott'`);
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: on ? 'boycott.quick_on' : 'boycott.quick_off', entityType: 'company', entityId: u.companyId, metadata: { added, hidden: n?.n ?? 0 } });
      return { enabled: on, hidden: n?.n ?? 0, added };
    });
  }

  addPack(u: AuthUser, packId: string) {
    const pack = PACKS.find((p) => p.id === packId);
    if (!pack) throw new NotFoundException();
    return this.db.tx(u, async (c) => {
      let added = 0;
      for (const i of pack.items) {
        const r = await c.query(
          `INSERT INTO boycott_brands (company_id, pattern, label, source, created_by) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
          [u.companyId, i.pattern, i.label, pack.label, u.id],
        );
        added += r.rowCount ?? 0;
      }
      await this.refresh(c, u.companyId!);
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'boycott.pack_added', entityType: 'company', entityId: u.companyId, metadata: { pack: packId, added } });
      return { added };
    });
  }
}

@Controller('boycott')
@RequirePermissions('company.manage')
export class BoycottController {
  constructor(private readonly svc: BoycottService) {}

  @Get()
  state(@CurrentUser() u: AuthUser) {
    return this.svc.state(u);
  }

  @Put('filter')
  filter(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.setEnabled(u, parse(z.object({ enabled: z.boolean() }), body).enabled);
  }

  @Post('brands')
  @HttpCode(200)
  add(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.addBrand(u, parse(z.object({ pattern: PatternSchema, label: z.string().trim().max(120).nullish(), source: z.string().trim().max(200).nullish() }), body));
  }

  @Put('brands/:id')
  setActive(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.svc.setActive(u, id, parse(z.object({ active: z.boolean() }), body).active);
  }

  @Delete('brands/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.removeBrand(u, id);
  }

  @Post('quick')
  @HttpCode(200)
  quick(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.quick(u, parse(z.object({ on: z.boolean() }), body).on);
  }

  @Post('packs/:id')
  @HttpCode(200)
  pack(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.addPack(u, id);
  }
}

@Module({ controllers: [BoycottController], providers: [BoycottService] })
export class BoycottModule {}
