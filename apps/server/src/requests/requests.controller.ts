import { Body, Controller, Get, HttpCode, Inject, Param, Post, UseGuards } from '@nestjs/common';
import {
  accessAnswerSchema,
  accessInvitationSchema,
  accessRequestCreateSchema,
  type AccessAnswer,
  type AccessInvitation,
  type AccessRequestCreate,
  type AccessRequests as OpenRequests,
  type Id,
  type InvitedPerson,
} from '@zukumi/model';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { AccessRequests } from './access-requests.ts';
import { BoardInvitations } from './board-invitations.ts';

@Controller('api')
@UseGuards(SessionGuard)
export class RequestsController {
  constructor(
    @Inject(AccessRequests) private readonly requests: AccessRequests,
    @Inject(BoardInvitations) private readonly invitations: BoardInvitations,
  ) {}

  @Post('access-requests')
  @HttpCode(202)
  async ask(
    @CurrentSession() { person }: Session,
    @Body(new SchemaPipe(accessRequestCreateSchema)) { board }: AccessRequestCreate,
  ): Promise<void> {
    await this.requests.ask(person.id, board);
  }

  @Post('access-requests/:request/answer')
  @HttpCode(204)
  async answer(
    @CurrentSession() { person }: Session,
    @Param('request', idPipe) request: Id,
    @Body(new SchemaPipe(accessAnswerSchema)) answer: AccessAnswer,
  ): Promise<void> {
    await this.requests.answer(request, person.id, answer);
  }

  /** For people of the organization. An unknown address gets the same answer as an unknown account. */
  @Post('boards/:board/invitations')
  @HttpCode(200)
  invite(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(accessInvitationSchema)) invitation: AccessInvitation,
  ): Promise<InvitedPerson> {
    return this.invitations.invite(board, person.id, invitation);
  }

  @Get('boards/:board/access-requests')
  list(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<OpenRequests> {
    return this.requests.list(board, person.id);
  }
}
