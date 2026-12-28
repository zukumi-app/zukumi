import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DeadlinesModule } from '../deadlines/deadlines.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { ModerationModule } from '../workshop/moderation.module.ts';
import { Ballots, ballotsNeeds } from './ballots.ts';
import { VoteClosing } from './vote-closing.ts';
import { VotesController } from './votes.controller.ts';
import { Votes, votesNeeds } from './votes.ts';

@Module({
  imports: [
    AccessModule,
    BusModule,
    DeadlinesModule,
    DocumentModule,
    IdentityModule,
    ModerationModule,
  ],
  controllers: [VotesController],
  providers: [votesNeeds, ballotsNeeds, Ballots, VoteClosing, Votes],
  exports: [Ballots, Votes],
})
export class VotesModule {}
