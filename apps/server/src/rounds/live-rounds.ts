import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { LiveBoards } from '../live/live-boards.ts';
import { describeError } from '../log.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { HiddenNotes } from './hidden-notes.ts';
import { RoundRoom, type RoundRoomContext } from './round-room.ts';
import { Inject } from '../inject.ts';

/** Adds the rounds to every live board. */
@Injectable()
export class LiveRounds implements OnModuleInit {
  private readonly logger = new Logger(LiveRounds.name);
  private readonly context: RoundRoomContext;

  private readonly boards: LiveBoards;

  constructor(
    @Inject(LiveBoards) boards: LiveBoards,
    @Inject(CLOCK) clock: Clock,
    @Inject(DATABASE) database: Database,
    @Inject(HiddenNotes) notes: HiddenNotes,
  ) {
    this.boards = boards;

    this.context = {
      clock,
      database,
      notes,
      inBackground: (task) => {
        task().catch((error: unknown) => {
          // The regular comparison with the database repairs it. Until then the board stays as it is.
          this.logger.warn('round not refreshed', describeError(error));
        });
      },
    };
  }

  onModuleInit(): void {
    this.boards.extendWith((room) => new RoundRoom(room, this.context));
  }
}
