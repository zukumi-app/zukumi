import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  shareLinkCreateSchema,
  type BoardSharing,
  type CreatedLink,
  type Id,
  type ShareLinkCreate,
} from '@zukumi/model';
import { BoardAccess } from '../access/board-access.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Guests } from './guests.ts';
import { ShareLinks } from './share-links.ts';

@Controller('api/boards/:board')
@UseGuards(SessionGuard)
export class LinksController {
  constructor(
    @Inject(BoardAccess) private readonly access: BoardAccess,
    @Inject(ShareLinks) private readonly links: ShareLinks,
    @Inject(Guests) private readonly guests: Guests,
  ) {}

  @Get('links')
  async list(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<BoardSharing> {
    await this.access.require(board, person.id, 'manage_access');
    return this.links.sharingOf(board);
  }

  @Post('links')
  create(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(shareLinkCreateSchema)) link: ShareLinkCreate,
  ): Promise<CreatedLink> {
    return this.links.create(board, person, link);
  }

  @Post('links/:link/replace')
  replace(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('link', idPipe) link: Id,
  ): Promise<CreatedLink> {
    return this.links.replace(board, person, link);
  }

  @Delete('links/:link')
  @HttpCode(204)
  async revoke(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('link', idPipe) link: Id,
  ): Promise<void> {
    await this.links.revoke(board, person.id, link);
  }

  @Delete('guests/:guest')
  @HttpCode(204)
  async removeGuest(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('guest', idPipe) guest: Id,
  ): Promise<void> {
    await this.guests.remove(board, session, guest);
  }
}
