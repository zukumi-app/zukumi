import { Module, type OnModuleInit } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { LiveBoards } from '../live/live-boards.ts';
import { LiveModule } from '../live/live.module.ts';
import { NotificationsModule } from '../notifications/notifications.module.ts';
import { Notifications } from '../notifications/notifications.ts';
import { CommentsController } from './comments.controller.ts';
import { Comments, commentsNeeds } from './comments.ts';
import { TalkRoom } from './talk-room.ts';
import { Inject } from '../inject.ts';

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
  providers: [commentsNeeds, Comments],
})
export class TalkModule implements OnModuleInit {
  private readonly live: LiveBoards;
  private readonly comments: Comments;
  private readonly notifications: Notifications;

  constructor(
    @Inject(LiveBoards) live: LiveBoards,
    @Inject(Comments) comments: Comments,
    @Inject(Notifications) notifications: Notifications,
  ) {
    this.live = live;
    this.comments = comments;
    this.notifications = notifications;
  }

  onModuleInit(): void {
    this.live.extendWith((room) => new TalkRoom(room, this.comments, this.notifications));
  }
}
