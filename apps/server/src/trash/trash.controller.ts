import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  boardEraseSchema,
  isGuest,
  type BoardErase,
  type Id,
  type Page,
  type TrashedBoard,
} from '@zukumi/model';
import { cursorSchema } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Trash } from './trash.ts';

@Controller('api')
@UseGuards(SessionGuard)
export class TrashController {
  constructor(@Inject(Trash) private readonly trash: Trash) {}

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
    @Body(new SchemaPipe(boardEraseSchema)) { name }: BoardErase,
  ): Promise<void> {
    await this.trash.erase(board, person.id, name);
  }
}
