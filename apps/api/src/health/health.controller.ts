import { Controller, Get, HttpException, HttpStatus, Inject } from '@nestjs/common';
import { Public } from '../common/auth-user';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';

@Public()
@Controller('health')
export class HealthController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** Liveness and database reachability. Reports only real checks, nothing assumed. */
  @Get()
  async check(): Promise<{ status: 'ok'; database: 'up'; migrations: number }> {
    try {
      const { rows } = await this.pool.query<{ n: string }>(
        'SELECT count(*)::text AS n FROM schema_migrations',
      );
      return { status: 'ok', database: 'up', migrations: Number(rows[0]?.n ?? 0) };
    } catch {
      throw new HttpException(
        { status: 'error', database: 'down' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }
}
