import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { types } from 'pg';

// DATE columns stay plain 'YYYY-MM-DD' strings. Converting them to JS Date would shift the day
// on machines whose clock is not UTC (for example a Windows PC set to Baku time).
types.setTypeParser(1082, (v: string) => v);
import { Pool } from 'pg';
import { loadEnv } from '../config/env';

export const PG_POOL = Symbol('PG_POOL');

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      useFactory: () => new Pool({ connectionString: loadEnv().DATABASE_URL, max: 10 }),
    },
  ],
  exports: [PG_POOL],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
