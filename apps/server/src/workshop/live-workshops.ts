import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Clock } from '../clock.ts';
import { LiveBoards } from '../live/live-boards.ts';
import { describeError } from '../log.ts';
import { CLOCK } from '../tokens.ts';
import { Ballots } from '../votes/ballots.ts';
import { Moderation } from './moderation.ts';
import { MomentRoom } from './moment-room.ts';
import { WorkshopRoom, type WorkshopRoomContext } from './workshop-room.ts';
import { Workshops } from './workshops.ts';
import { needsOf } from '../needs.ts';

interface LiveWorkshopsNeeds {
  readonly boards: LiveBoards;
  readonly clock: Clock;
  readonly ballots: Ballots;
  readonly moderation: Moderation;
  readonly workshops: Workshops;
}
export const liveWorkshopsNeeds = needsOf<LiveWorkshopsNeeds>('LiveWorkshops', {
  boards: LiveBoards,
  clock: CLOCK,
  ballots: Ballots,
  moderation: Moderation,
  workshops: Workshops,
});

/** Adds the workshop to every live board. */
@Injectable()
export class LiveWorkshops implements OnModuleInit {
  private readonly logger = new Logger(LiveWorkshops.name);
  private readonly context: WorkshopRoomContext;

  private readonly boards: LiveBoards;

  constructor(
    @liveWorkshopsNeeds.injected
    { boards, clock, ballots, moderation, workshops }: LiveWorkshopsNeeds,
  ) {
    this.boards = boards;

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
