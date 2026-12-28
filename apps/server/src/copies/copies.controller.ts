import { Body, Controller, Param, Post, Res, UseGuards } from '@nestjs/common';
import { idSchema, type Id } from '@zukumi/model';
import { boardCopySchema, type BoardCopy, type BoardDetails } from '@zukumi/model/service';
import type { FastifyReply } from 'fastify';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Copies } from './copies.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board/copies')
@UseGuards(SessionGuard)
export class CopiesController {
  private readonly copies: Copies;
  private readonly limits: RequestLimits;

  constructor(@Inject(Copies) copies: Copies, @Inject(RequestLimits) limits: RequestLimits) {
    this.copies = copies;
    this.limits = limits;
  }

  @Post()
  async create(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(boardCopySchema)) choice: BoardCopy,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<BoardDetails> {
    if (!this.limits.boardCopiesPerPerson.take(session.person.id)) {
      throw new ProblemException('rate_limited');
    }
    const checkedKey = new SchemaPipe(idSchema).transform(reply.request.headers['idempotency-key']);
    const details = await this.copies.create(board, session, checkedKey, choice);
    reply.header('etag', `"${String(details.version)}"`);
    return details;
  }
}
