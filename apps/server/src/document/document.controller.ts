import type { IncomingHttpHeaders } from 'node:http';
import { Controller, Get, Headers, Param, Res, UseGuards } from '@nestjs/common';
import type { Id, Stand } from '@zukumi/model';
import type { FastifyReply } from 'fastify';
import { BoardAccess } from '../access/board-access.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { sendJson } from '../http/compression.ts';
import { idPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Documents } from './documents.ts';
import { Inject } from '../inject.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { noteUse } from '../workspace/board-use.ts';

@Controller('api/boards/:board')
@UseGuards(SessionGuard)
export class DocumentController {
  private readonly access: BoardAccess;
  private readonly documents: Documents;
  private readonly database: Database;
  private readonly clock: Clock;

  constructor(
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(Documents) documents: Documents,
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
  ) {
    this.access = access;
    this.documents = documents;
    this.database = database;
    this.clock = clock;
  }

  @Get('document')
  async document(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Headers() headers: IncomingHttpHeaders,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const { tag, document } = await this.access.answer(
      board,
      person.id,
      'view',
      async ({ isVisit }) => {
        // Before anybody sees the board, so that the clean-up does not take it away from them.
        if (!isVisit) await noteUse(this.database, board, this.clock.now());
        const known = tagOf(await this.documents.standOf(board));
        if (known === headers['if-none-match']) return { tag: known, document: null };
        const opened = await this.documents.open(board);
        return { tag: tagOf(opened), document: opened };
      },
    );
    reply.header('etag', tag);
    if (document === null) await reply.status(304).send();
    else await sendJson(reply, JSON.stringify(document), headers['accept-encoding']);
  }

  @Get('preview')
  async preview(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Headers('if-none-match') knownTag: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const { tag, preview } = await this.access.answer(board, person.id, 'view', async () => {
      const current = tagOf(await this.documents.standOf(board));
      const isKnown = current === knownTag;
      return { tag: current, preview: isKnown ? null : await this.documents.preview(board) };
    });
    reply.header('etag', tag);
    await (preview === null ? reply.status(304).send() : reply.send(preview));
  }
}

function tagOf({ epoch, seq }: Stand): string {
  return `"${epoch}-${String(seq)}"`;
}
