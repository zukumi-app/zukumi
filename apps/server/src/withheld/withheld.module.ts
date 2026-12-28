import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { LiveBoards } from '../live/live-boards.ts';
import { LiveModule } from '../live/live.module.ts';
import { ModerationModule } from '../workshop/moderation.module.ts';
import { Moderation } from '../workshop/moderation.ts';
import { ModeratorRoom } from '../workshop/moderator-room.ts';
import { WithheldPartsModule } from './withheld-parts.module.ts';
import { WithheldController } from './withheld.controller.ts';
import { Withheld, withheldNeeds } from './withheld.ts';
import { Inject } from '../inject.ts';

@Module({
  imports: [
    AccessModule,
    BusModule,
    DocumentModule,
    IdentityModule,
    LiveModule,
    ModerationModule,
    WithheldPartsModule,
  ],
  controllers: [WithheldController],
  providers: [withheldNeeds, Withheld],
})
export class WithheldModule {
  constructor(@Inject(LiveBoards) boards: LiveBoards, @Inject(Moderation) moderation: Moderation) {
    boards.extendWith((room) => new ModeratorRoom(room, moderation, 'withheld'));
  }
}
