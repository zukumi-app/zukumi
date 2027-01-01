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
  Query,
  UseGuards,
} from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  accessChangeSchema,
  entrySeenSchema,
  memberDefaultChangeSchema,
  memberDefaultSeenSchema,
  reasonGivenSchema,
  type AccessChange,
  type AccessList,
  type EntrySeen,
  type MemberDefaultChange,
  type MemberDefaultSeen,
  type ReasonGiven,
} from '@zukumi/model/service';
import { idPipe, idsPipe, SchemaPipe } from '../http/schema.pipe.ts';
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
    @Query(new SchemaPipe(memberDefaultSeenSchema)) seen: MemberDefaultSeen,
  ): Promise<void> {
    await this.entries.setMemberDefault(board, person.id, memberDefault, seen);
  }

  @Put('access/:account')
  @HttpCode(204)
  async grant(
    @CurrentSession() { person }: Session,
    @Param(idsPipe('board', 'account')) { board, account }: Record<'board' | 'account', Id>,
    @Body(new SchemaPipe(accessChangeSchema)) { right }: AccessChange,
    @Query(new SchemaPipe(entrySeenSchema)) seen: EntrySeen,
  ): Promise<void> {
    await this.entries.set({ board, actor: person.id, account, right, seen });
  }

  @Delete('access/:account')
  @HttpCode(204)
  async withdraw(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('account', idPipe) account: Id,
    @Query(new SchemaPipe(entrySeenSchema)) seen: EntrySeen,
  ): Promise<void> {
    await this.entries.set({ board, actor: person.id, account, right: null, seen });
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
