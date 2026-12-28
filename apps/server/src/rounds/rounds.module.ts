import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { DeadlinesModule } from '../deadlines/deadlines.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { LiveModule } from '../live/live.module.ts';
import { ModerationModule } from '../workshop/moderation.module.ts';
import { WorkshopModule } from '../workshop/workshop.module.ts';
import { HiddenNotes } from './hidden-notes.ts';
import { LateNotes } from './late-notes.ts';
import { LiveRounds } from './live-rounds.ts';
import { Reveals, revealsNeeds } from './reveals.ts';
import { RoundGuard } from './round-guard.ts';
import { RoundSteeringModule } from './round-steering.module.ts';
import { RoundsController } from './rounds.controller.ts';

@Module({
  imports: [
    AccessModule,
    DeadlinesModule,
    DocumentModule,
    IdentityModule,
    LiveModule,
    ModerationModule,
    RoundSteeringModule,
    WorkshopModule,
  ],
  controllers: [RoundsController],
  providers: [revealsNeeds, HiddenNotes, LateNotes, LiveRounds, Reveals, RoundGuard],
})
export class RoundsModule {}
