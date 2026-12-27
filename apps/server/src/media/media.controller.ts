import { Readable } from 'node:stream';
import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Put,
  Res,
  HttpCode,
  UseGuards,
} from '@nestjs/common';
import type { Id, StoredImage } from '@zukumi/model';
import type { FastifyReply } from 'fastify';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { idPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Media } from './media.ts';

@Controller('api/boards/:board/media')
@UseGuards(SessionGuard)
export class MediaController {
  constructor(
    @Inject(Media) private readonly media: Media,
    @Inject(RequestLimits) private readonly limits: RequestLimits,
  ) {}

  @Put(':picture')
  @HttpCode(201)
  async add(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('picture', idPipe) picture: Id,
    @Body() body: unknown,
  ): Promise<StoredImage> {
    if (!(body instanceof Readable)) throw new ProblemException('unsupported_media_type');
    if (!this.limits.imagesPerPerson.take(person.id)) throw new ProblemException('rate_limited');
    return this.media.add(board, person.id, picture, body);
  }

  @Get(':picture')
  async show(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('picture', idPipe) picture: Id,
    @Headers('if-none-match') knownTag: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const { type, checksum } = await this.media.find(board, session, picture);
    const tag = `"${checksum.toString('hex')}"`;
    reply.headers({
      etag: tag,
      // The browser may keep the picture but has to ask each time, because the right can be gone.
      'cache-control': 'private, no-cache',
      // Opened on its own, a picture must not be able to do anything.
      'content-security-policy': "default-src 'none'; sandbox",
      'cross-origin-resource-policy': 'same-origin',
    });
    if (knownTag === tag) {
      await reply.status(304).send();
      return;
    }
    await reply.type(type).send(await this.media.read(board, checksum));
  }
}
