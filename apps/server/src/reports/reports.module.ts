import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DeadlinesModule } from '../deadlines/deadlines.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { LiveBoards } from '../live/live-boards.ts';
import { LiveModule } from '../live/live.module.ts';
import { NotificationsModule } from '../notifications/notifications.module.ts';
import { ModerationModule } from '../workshop/moderation.module.ts';
import { Moderation } from '../workshop/moderation.ts';
import { ModeratorRoom } from '../workshop/moderator-room.ts';
import { ReportNotices, reportNoticesNeeds } from './report-notices.ts';
import { ReportsController } from './reports.controller.ts';
import { Reports, reportsNeeds } from './reports.ts';
import { Inject } from '../inject.ts';

@Module({
  imports: [
    AccessModule,
    BusModule,
    DeadlinesModule,
    DocumentModule,
    IdentityModule,
    LiveModule,
    ModerationModule,
    NotificationsModule,
  ],
  controllers: [ReportsController],
  providers: [reportsNeeds, reportNoticesNeeds, ReportNotices, Reports],
})
export class ReportsModule {
  constructor(@Inject(LiveBoards) boards: LiveBoards, @Inject(Moderation) moderation: Moderation) {
    boards.extendWith((room) => new ModeratorRoom(room, moderation, 'reports'));
  }
}
