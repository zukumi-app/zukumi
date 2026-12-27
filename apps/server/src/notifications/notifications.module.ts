import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { AssignmentNotices } from './assignment-notices.ts';
import { NotificationsController } from './notifications.controller.ts';
import { Notifications } from './notifications.ts';

@Module({
  imports: [AccessModule, DocumentModule, IdentityModule],
  controllers: [NotificationsController],
  providers: [AssignmentNotices, Notifications],
  exports: [Notifications],
})
export class NotificationsModule {}
