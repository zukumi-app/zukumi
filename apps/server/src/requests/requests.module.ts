import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { MailModule } from '../mail/mail.module.ts';
import { NotificationsModule } from '../notifications/notifications.module.ts';
import { AccessRequests, accessRequestsNeeds } from './access-requests.ts';
import { BoardInvitations, boardInvitationsNeeds } from './board-invitations.ts';
import { InvitationLimit } from './invitation-limit.ts';
import { RequestsController } from './requests.controller.ts';

@Module({
  imports: [AccessModule, IdentityModule, MailModule, NotificationsModule],
  controllers: [RequestsController],
  providers: [
    accessRequestsNeeds,
    boardInvitationsNeeds,
    AccessRequests,
    BoardInvitations,
    InvitationLimit,
  ],
})
export class RequestsModule {}
