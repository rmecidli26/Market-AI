import { Module, type OnApplicationBootstrap, type OnApplicationShutdown, Logger } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

@Module({ controllers: [InventoryController], providers: [InventoryService], exports: [InventoryService] })
export class InventoryModule implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;
  private readonly log = new Logger('ExpiryJob');
  constructor(private readonly svc: InventoryService) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    const run = () => this.svc.expireDue().then((n) => n && this.log.log(`${n} batch(es) blocked as expired`)).catch((e) => this.log.error(e.message));
    run();
    this.timer = setInterval(run, 10 * 60_000);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }
}
