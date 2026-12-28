import { Readable } from 'node:stream';
import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Put,
  Res,
  HttpCode,
  UseGuards,
} from '@nestjs/common';
import type { Id } from '@zukumi/model';
import type { StoredImage } from '@zukumi/model/service';
import type { FastifyReply } from 'fastify';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { idPipe, idsPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Media } from './media.ts';
import { sendPicture } from './send-picture.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board/media')
@UseGuards(SessionGuard)
export class MediaController {
  private readonly media: Media;
  private readonly limits: RequestLimits;

  constructor(@Inject(Media) media: Media, @Inject(RequestLimits) limits: RequestLimits) {
    this.media = media;
    this.limits = limits;
  }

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
    @Param(idsPipe('board', 'picture')) { board, picture }: Record<'board' | 'picture', Id>,
    @Headers('if-none-match') knownTag: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const found = await this.media.find(board, session, picture);
    await sendPicture(reply, knownTag, found, () => this.media.read(board, found.checksum));
  }
}
