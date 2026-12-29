import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { AuditModule } from '../audit/audit.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { ModerationModule } from '../workshop/moderation.module.ts';
import { Guests } from './guests.ts';
import { InvitationsController } from './invitations.controller.ts';
import { Invitations, invitationsNeeds } from './invitations.ts';
import { LinkChanges } from './link-changes.ts';
import { LinksController } from './links.controller.ts';
import { ShareLinks } from './share-links.ts';

@Module({
  imports: [AccessModule, AuditModule, BusModule, IdentityModule, ModerationModule],
  controllers: [LinksController, InvitationsController],
  providers: [invitationsNeeds, Guests, Invitations, LinkChanges, ShareLinks],
})
export class SharingModule {}
