import { Global, Module } from '@nestjs/common';
import { MailService } from './mail.service';
import { NotifyService } from './notify.service';
import { NotificationsController } from './notifications.controller';

@Global()
@Module({ providers: [MailService, NotifyService], exports: [MailService, NotifyService], controllers: [NotificationsController] })
export class NotifyModule {}
