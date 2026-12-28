import { Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { Id, WithheldList } from '@zukumi/model';
import { idPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Withheld } from './withheld.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board')
@UseGuards(SessionGuard)
export class WithheldController {
  private readonly withheld: Withheld;

  constructor(@Inject(Withheld) withheld: Withheld) {
    this.withheld = withheld;
  }

  @Get('withheld')
  list(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<WithheldList> {
    return this.withheld.list(board, session);
  }

  @Post('frames/:frame/hide')
  @HttpCode(204)
  async hideContents(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('frame', idPipe) frame: Id,
  ): Promise<void> {
    await this.withheld.hideContents(board, session, frame);
  }

  @Post('frames/:frame/show')
  @HttpCode(204)
  async showContents(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('frame', idPipe) frame: Id,
  ): Promise<void> {
    await this.withheld.showContents(board, session, frame);
  }

  @Post('objects/:object/hide')
  @HttpCode(204)
  async hideObject(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('object', idPipe) object: Id,
  ): Promise<void> {
    await this.withheld.hideObject(board, session, object);
  }

  @Post('objects/:object/show')
  @HttpCode(204)
  async showObject(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('object', idPipe) object: Id,
  ): Promise<void> {
    await this.withheld.showObject(board, session, object);
  }
}
