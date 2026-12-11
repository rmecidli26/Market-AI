import { Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../common/auth-user';
import { Db, rows } from '../common/db.service';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly db: Db) {}

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.db.tx(u, async (c) => ({
      items: await rows(c, `SELECT id, kind, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [u.id]),
      unread: Number((await rows(c, `SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [u.id]))[0].n),
    }));
  }

  @Post(':id/read')
  read(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.db.tx(u, async (c) => {
      await c.query(`UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2 AND read_at IS NULL`, [id, u.id]);
      return { ok: true };
    });
  }

  @Post('read-all')
  readAll(@CurrentUser() u: AuthUser) {
    return this.db.tx(u, async (c) => {
      await c.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [u.id]);
      return { ok: true };
    });
  }
}
