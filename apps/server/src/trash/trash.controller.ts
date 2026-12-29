import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { isGuest, type Id } from '@zukumi/model';
import {
  boardEraseSchema,
  type BoardErase,
  type Page,
  type TrashedBoard,
} from '@zukumi/model/service';
import { cursorSchema } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Trash } from './trash.ts';
import { Inject } from '../inject.ts';

@Controller('api')
@UseGuards(SessionGuard)
export class TrashController {
  private readonly trash: Trash;

  constructor(@Inject(Trash) trash: Trash) {
    this.trash = trash;
  }

  /** Guests never have the full right, so there is nothing they could find here. */
  @Get('trash')
  async list(
    @CurrentSession() { person, role }: Session,
    @Query('cursor', new SchemaPipe(cursorSchema)) cursor: string | undefined,
  ): Promise<Page<TrashedBoard>> {
    if (isGuest(role)) throw new ProblemException('forbidden');
    return this.trash.list(person.id, cursor);
  }

  @Post('boards/:board/trash')
  @HttpCode(204)
  async discard(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<void> {
    await this.trash.discard(board, person.id);
  }

  @Delete('boards/:board/trash')
  @HttpCode(204)
  async restore(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<void> {
    await this.trash.restore(board, person.id);
  }

  /** Accepted, because another process deletes the board. */
  @Post('boards/:board/erase')
  @HttpCode(202)
  async erase(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(boardEraseSchema)) confirmed: BoardErase,
  ): Promise<void> {
    await this.trash.erase(board, person.id, confirmed);
  }
}
