import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AccessModule } from './access/access.module.ts';
import { AccountPicturesModule } from './account-pictures/account-pictures.module.ts';
import { AdministrationModule } from './administration/administration.module.ts';
import { CopiesModule } from './copies/copies.module.ts';
import { CoreModule, type CoreOptions } from './core.module.ts';
import { DocumentModule } from './document/document.module.ts';
import { EventsModule } from './events/events.module.ts';
import { ObjectInfoModule } from './object-info/object-info.module.ts';
import { HealthController, healthNeeds } from './health/health.controller.ts';
import { ProblemFilter } from './http/problem.filter.ts';
import { HistoryModule } from './history/history.module.ts';
import { IdentityModule } from './identity/identity.module.ts';
import { LiveModule } from './live/live.module.ts';
import { MediaModule } from './media/media.module.ts';
import { NotificationsModule } from './notifications/notifications.module.ts';
import { RequestsModule } from './requests/requests.module.ts';
import { SearchModule } from './search/search.module.ts';
import { TalkModule } from './talk/talk.module.ts';
import { ProblemsModule } from './problems/problems.module.ts';
import { ReactionsModule } from './reactions/reactions.module.ts';
import { ReportsModule } from './reports/reports.module.ts';
import { RoundsModule } from './rounds/rounds.module.ts';
import { SharingModule } from './sharing/sharing.module.ts';
import { TemplatesModule } from './templates/templates.module.ts';
import { TrashModule } from './trash/trash.module.ts';
import { WithheldModule } from './withheld/withheld.module.ts';
import { WorkshopModule } from './workshop/workshop.module.ts';
import { TeamsModule } from './teams/teams.module.ts';
import { WorkspaceModule } from './workspace/workspace.module.ts';

export interface ModuleOptions extends CoreOptions {
  readonly mediaDirectory: string;
  /** Leads to the container that encodes pictures. */
  readonly pictureSocket?: string;
}

@Module({})
export class AppModule {
  static with({ mediaDirectory, pictureSocket, ...core }: ModuleOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [
        CoreModule.with(core),
        IdentityModule,
        AccountPicturesModule,
        AccessModule,
        SharingModule,
        WorkspaceModule,
        TrashModule,
        EventsModule,
        ObjectInfoModule,
        CopiesModule,
        HistoryModule,
        WorkshopModule,
        RoundsModule,
        ReactionsModule,
        ReportsModule,
        WithheldModule,
        TemplatesModule,
        DocumentModule,
        MediaModule.with(mediaDirectory, pictureSocket),
        AdministrationModule,
        RequestsModule,
        SearchModule,
        TeamsModule,
        LiveModule,
        NotificationsModule,
        TalkModule,
        ProblemsModule,
      ],
      controllers: [HealthController],
      providers: [healthNeeds, { provide: APP_FILTER, useClass: ProblemFilter }],
    };
  }
}
