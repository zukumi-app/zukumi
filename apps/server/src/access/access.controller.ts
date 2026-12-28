import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  accessChangeSchema,
  memberDefaultChangeSchema,
  reasonGivenSchema,
  type AccessChange,
  type AccessList,
  type MemberDefaultChange,
  type ReasonGiven,
} from '@zukumi/model/service';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { AccessEntries } from './access-entries.ts';
import { BoardAccess } from './board-access.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board')
@UseGuards(SessionGuard)
export class AccessController {
  private readonly access: BoardAccess;
  private readonly entries: AccessEntries;

  constructor(
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(AccessEntries) entries: AccessEntries,
  ) {
    this.access = access;
    this.entries = entries;
  }

  /** The administration may see who is responsible, before and after giving a reason. */
  @Get('access')
  async list(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<AccessList> {
    const { needsReason, isVisit } = await this.access.rightOf(board, person.id);
    if (!needsReason && !isVisit) {
      await this.access.require(board, person.id, 'manage_access');
    }
    return this.entries.list(board);
  }

  @Patch('access')
  @HttpCode(204)
  async setMemberDefault(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(memberDefaultChangeSchema)) { memberDefault }: MemberDefaultChange,
  ): Promise<void> {
    await this.entries.setMemberDefault(board, person.id, memberDefault);
  }

  @Put('access/:account')
  @HttpCode(204)
  async grant(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('account', idPipe) account: Id,
    @Body(new SchemaPipe(accessChangeSchema)) { right }: AccessChange,
  ): Promise<void> {
    await this.entries.set(board, person.id, account, right);
  }

  @Delete('access/:account')
  @HttpCode(204)
  async withdraw(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('account', idPipe) account: Id,
  ): Promise<void> {
    await this.entries.set(board, person.id, account, null);
  }

  @Post('reason')
  @HttpCode(204)
  async giveReason(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(reasonGivenSchema)) { reason }: ReasonGiven,
  ): Promise<void> {
    await this.entries.giveReason(board, person.id, reason);
  }
}
