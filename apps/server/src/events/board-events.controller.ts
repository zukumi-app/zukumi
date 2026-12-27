import { Controller, Get, Inject, Param, Query, UseGuards } from '@nestjs/common';
import type { BoardEvent, Id, Page } from '@zukumi/model';
import { cursorSchema } from '../http/cursor.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { BoardEvents } from './board-events.ts';

@Controller('api/boards/:board/events')
@UseGuards(SessionGuard)
export class BoardEventsController {
  constructor(@Inject(BoardEvents) private readonly events: BoardEvents) {}

  @Get()
  list(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Query('cursor', new SchemaPipe(cursorSchema)) cursor: string | undefined,
  ): Promise<Page<BoardEvent>> {
    return this.events.list(board, session, cursor);
  }
}
