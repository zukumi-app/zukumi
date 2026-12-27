import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { LiveBoards } from '../live/live-boards.ts';
import { LiveModule } from '../live/live.module.ts';
import { NotificationsModule } from '../notifications/notifications.module.ts';
import { Notifications } from '../notifications/notifications.ts';
import { CommentsController } from './comments.controller.ts';
import { Comments } from './comments.ts';
import { TalkRoom } from './talk-room.ts';

@Module({
  imports: [
    AccessModule,
    BusModule,
    DocumentModule,
    IdentityModule,
    LiveModule,
    NotificationsModule,
  ],
  controllers: [CommentsController],
  providers: [Comments],
})
export class TalkModule implements OnModuleInit {
  constructor(
    @Inject(LiveBoards) private readonly live: LiveBoards,
    @Inject(Comments) private readonly comments: Comments,
    @Inject(Notifications) private readonly notifications: Notifications,
  ) {}

  onModuleInit(): void {
    this.live.extendWith((room) => new TalkRoom(room, this.comments, this.notifications));
  }
}
