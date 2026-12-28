import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { LiveBoards } from '../live/live-boards.ts';
import { LiveModule } from '../live/live.module.ts';
import { ReactionRoom } from './reaction-room.ts';
import { ReactionsController } from './reactions.controller.ts';
import { Reactions, reactionsNeeds } from './reactions.ts';
import { Inject } from '../inject.ts';

@Module({
  imports: [AccessModule, BusModule, DocumentModule, IdentityModule, LiveModule],
  controllers: [ReactionsController],
  providers: [reactionsNeeds, Reactions],
})
export class ReactionsModule {
  constructor(@Inject(LiveBoards) boards: LiveBoards) {
    boards.extendWith((room) => new ReactionRoom(room));
  }
}
