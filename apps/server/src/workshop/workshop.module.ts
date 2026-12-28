import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { LiveModule } from '../live/live.module.ts';
import { RoundSteeringModule } from '../rounds/round-steering.module.ts';
import { VotesModule } from '../votes/votes.module.ts';
import { LiveWorkshops, liveWorkshopsNeeds } from './live-workshops.ts';
import { ModerationModule } from './moderation.module.ts';
import { PresenterNotes } from './presenter-notes.ts';
import { WorkshopController } from './workshop.controller.ts';
import { Workshops, workshopsNeeds } from './workshops.ts';

@Module({
  imports: [
    AccessModule,
    BusModule,
    DocumentModule,
    IdentityModule,
    LiveModule,
    ModerationModule,
    RoundSteeringModule,
    VotesModule,
  ],
  controllers: [WorkshopController],
  providers: [workshopsNeeds, liveWorkshopsNeeds, LiveWorkshops, PresenterNotes, Workshops],
  exports: [Workshops],
})
export class WorkshopModule {}
