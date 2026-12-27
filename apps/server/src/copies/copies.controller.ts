import { Body, Controller, Headers, Inject, Param, Post, Res, UseGuards } from '@nestjs/common';
import {
  boardCopySchema,
  idSchema,
  type BoardCopy,
  type BoardDetails,
  type Id,
} from '@zukumi/model';
import type { FastifyReply } from 'fastify';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Copies } from './copies.ts';

@Controller('api/boards/:board/copies')
@UseGuards(SessionGuard)
export class CopiesController {
  constructor(
    @Inject(Copies) private readonly copies: Copies,
    @Inject(RequestLimits) private readonly limits: RequestLimits,
  ) {}

  @Post()
  async create(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Headers('idempotency-key') key: unknown,
    @Body(new SchemaPipe(boardCopySchema)) choice: BoardCopy,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<BoardDetails> {
    if (!this.limits.boardCopiesPerPerson.take(session.person.id)) {
      throw new ProblemException('rate_limited');
    }
    const checkedKey = new SchemaPipe(idSchema).transform(key);
    const details = await this.copies.create(board, session, checkedKey, choice);
    reply.header('etag', `"${String(details.version)}"`);
    return details;
  }
}
