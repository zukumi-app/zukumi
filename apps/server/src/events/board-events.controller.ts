import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import type { BoardEvent, Page } from '@zukumi/model/service';
import { cursorSchema } from '../http/cursor.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { BoardEvents } from './board-events.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board/events')
@UseGuards(SessionGuard)
export class BoardEventsController {
  private readonly events: BoardEvents;

  constructor(@Inject(BoardEvents) events: BoardEvents) {
    this.events = events;
  }

  @Get()
  list(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Query('cursor', new SchemaPipe(cursorSchema)) cursor: string | undefined,
  ): Promise<Page<BoardEvent>> {
    return this.events.list(board, session, cursor);
  }
}
