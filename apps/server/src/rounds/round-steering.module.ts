import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { ModerationModule } from '../workshop/moderation.module.ts';
import { Rounds, roundsNeeds } from './rounds.ts';

/** On its own, because the agenda of a workshop starts rounds, too. */
@Module({
  imports: [AccessModule, BusModule, DocumentModule, ModerationModule],
  providers: [roundsNeeds, Rounds],
  exports: [Rounds],
})
export class RoundSteeringModule {}
