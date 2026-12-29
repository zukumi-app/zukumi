import { Controller, Get, Headers, Param, Res, UseGuards } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import type { FastifyReply } from 'fastify';
import { idsPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Inject } from '../inject.ts';
import { Media } from '../media/media.ts';
import { sendPicture } from '../media/send-picture.ts';
import { AccountPictures } from './account-pictures.ts';

@Controller('api/accounts')
@UseGuards(SessionGuard)
export class AccountPicturesController {
  private readonly pictures: AccountPictures;
  private readonly media: Media;

  constructor(@Inject(AccountPictures) pictures: AccountPictures, @Inject(Media) media: Media) {
    this.pictures = pictures;
    this.media = media;
  }

  @Get(':account/picture/:picture')
  async show(
    @CurrentSession() session: Session,
    @Param(idsPipe('account', 'picture')) { account, picture }: Record<'account' | 'picture', Id>,
    @Headers('if-none-match') knownTag: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const found = await this.pictures.find(session, account, picture);
    await sendPicture(reply, knownTag, found, () => this.media.read(picture, found.checksum));
  }
}
