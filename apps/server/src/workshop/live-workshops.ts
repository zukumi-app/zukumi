import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Clock } from '../clock.ts';
import { LiveBoards } from '../live/live-boards.ts';
import { describeError } from '../log.ts';
import { CLOCK } from '../tokens.ts';
import { Ballots } from '../votes/ballots.ts';
import { Moderation } from './moderation.ts';
import { MomentRoom } from './moment-room.ts';
import { WorkshopRoom, type WorkshopRoomContext } from './workshop-room.ts';
import { Workshops } from './workshops.ts';

/** Adds the workshop to every live board. */
@Injectable()
export class LiveWorkshops implements OnModuleInit {
  private readonly logger = new Logger(LiveWorkshops.name);
  private readonly context: WorkshopRoomContext;

  constructor(
    @Inject(LiveBoards) private readonly boards: LiveBoards,
    @Inject(CLOCK) clock: Clock,
    @Inject(Ballots) ballots: Ballots,
    @Inject(Moderation) moderation: Moderation,
    @Inject(Workshops) workshops: Workshops,
  ) {
    this.context = {
      ballots,
      clock,
      moderation,
      workshops,
      inBackground: (task) => {
        task().catch((error: unknown) => {
          // The regular comparison with the database repairs it.
          this.logger.warn('workshop not refreshed', describeError(error));
        });
      },
    };
  }

  onModuleInit(): void {
    const { clock, moderation } = this.context;
    this.boards.extendWith((room) => new WorkshopRoom(room, this.context));
    this.boards.extendWith((room) => new MomentRoom(room, clock, moderation));
  }
}
