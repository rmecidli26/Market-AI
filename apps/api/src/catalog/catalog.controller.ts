import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { parse, toQapik } from '../common/http';
import { CatalogService } from './catalog.service';

const money = z.union([z.number(), z.string()]).transform((v) => toQapik(v));
export const VariantSchema = z.object({
  groupCode: z.string().trim().min(1).max(40),
  groupName: z.string().trim().max(120).optional(),
  brand: z.string().trim().max(120).nullish(),
  category: z.string().trim().max(120).nullish(),
  productName: z.string().trim().min(1).max(200),
  fullName: z.string().trim().min(1).max(250),
  variant: z.string().trim().max(120).nullish(),
  sku: z.string().trim().min(1).max(64),
  barcodes: z.array(z.string().trim().min(4).max(32)).max(10).default([]),
  sizeValue: z.coerce.number().positive().nullish(),
  sizeUnit: z.enum(['ml', 'l', 'g', 'kg', 'pcs']).nullish(),
  purchasePrice: money,
  costPrice: money,
  sellingPrice: money,
  shelfLifeDays: z.coerce.number().int().positive().nullish(),
  // A web address, or a photo uploaded from the product form (resized in the browser, stored inline).
  imageUrl: z
    .string()
    .max(700_000)
    .refine(
      (v) =>
        v === '' ||
        /^https?:\/\/\S{3,500}$/.test(v) ||
        /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v),
      'Image must be an http(s) URL or a PNG/JPEG/WebP picture',
    )
    .nullish(),
  status: z.enum(['active', 'inactive', 'discontinued']).optional(),
});

@Controller('catalog')
export class CatalogController {
  constructor(private readonly svc: CatalogService) {}

  @Get('meta')
  @RequirePermissions('catalog.view')
  meta(@CurrentUser() u: AuthUser) {
    return this.svc.meta(u);
  }

  @Get('photo-links')
  @RequirePermissions('catalog.view')
  photoLinks(@Query('titles') titles?: string) {
    return this.svc.photoLinks(titles ?? '');
  }

  @Get('variants')
  @RequirePermissions('catalog.view')
  list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    return this.svc.list(u, q);
  }

  @Get('variants/:id')
  @RequirePermissions('catalog.view')
  card(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.card(u, id);
  }

  @Get('variants/:id/image')
  @RequirePermissions('catalog.view')
  async image(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const img = await this.svc.image(u, id);
    if (!img) throw new NotFoundException();
    if ('redirect' in img) return res.redirect(img.redirect!);
    res.setHeader('content-type', img.type);
    res.setHeader('cache-control', 'private, max-age=86400');
    res.end(img.body);
  }

  @Get('barcode/:code')
  @RequirePermissions('catalog.view')
  lookup(@CurrentUser() u: AuthUser, @Param('code') code: string) {
    return this.svc.lookupBarcode(u, code);
  }

  @Post('variants')
  @RequirePermissions('catalog.edit')
  save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.save(u, parse(VariantSchema, body));
  }

  @Delete('variants/:id')
  @RequirePermissions('catalog.delete')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.remove(u, id);
  }

  @Get('deleted')
  @RequirePermissions('catalog.delete')
  deleted(@CurrentUser() u: AuthUser, @Query('q') q?: string) {
    return this.svc.deleted(u, { q });
  }

  @Post('deleted/restore')
  @HttpCode(200)
  @RequirePermissions('catalog.delete')
  restore(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }), body);
    return this.svc.restore(u, b.ids);
  }
}
