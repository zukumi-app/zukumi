import type { IncomingHttpHeaders } from 'node:http';
import { Controller, Get, Headers, Param, Res, UseGuards } from '@nestjs/common';
import type { Id, Stand } from '@zukumi/model';
import type { BoardPreview } from '@zukumi/model/service';
import type { FastifyReply } from 'fastify';
import { BoardAccess } from '../access/board-access.ts';
import { chooseEncoding, compress } from '../http/compression.ts';
import { idPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Documents } from './documents.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board')
@UseGuards(SessionGuard)
export class DocumentController {
  private readonly access: BoardAccess;
  private readonly documents: Documents;

  constructor(@Inject(BoardAccess) access: BoardAccess, @Inject(Documents) documents: Documents) {
    this.access = access;
    this.documents = documents;
  }

  @Get('document')
  async document(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Headers() headers: IncomingHttpHeaders,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    await this.access.require(board, person.id, 'view');
    if (await this.isCurrent(board, headers['if-none-match'], reply)) return;

    const document = await this.documents.open(board);
    const text = JSON.stringify(document);
    const encoding = chooseEncoding(headers['accept-encoding']);
    reply.headers({ etag: tagOf(document), vary: 'accept-encoding' });
    reply.type('application/json; charset=utf-8');
    if (encoding === null) {
      await reply.send(text);
      return;
    }
    await reply.header('content-encoding', encoding).send(await compress(text, encoding));
  }

  @Get('preview')
  async preview(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Headers('if-none-match') knownTag: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    await this.access.require(board, person.id, 'view');
    if (await this.isCurrent(board, knownTag, reply)) return;
    const preview: BoardPreview = await this.documents.preview(board);
    await reply.send(preview);
  }

  /** Names the stand and ends the request without reading the board if the browser already has it. */
  private async isCurrent(
    board: Id,
    knownTag: string | undefined,
    reply: FastifyReply,
  ): Promise<boolean> {
    const tag = tagOf(await this.documents.standOf(board));
    reply.header('etag', tag);
    if (knownTag !== tag) return false;
    await reply.status(304).send();
    return true;
  }
}

function tagOf({ epoch, seq }: Stand): string {
  return `"${epoch}-${String(seq)}"`;
}
