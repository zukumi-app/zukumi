import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  shareLinkCreateSchema,
  type BoardSharing,
  type CreatedLink,
  type ShareLinkCreate,
} from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Guests } from './guests.ts';
import { ShareLinks } from './share-links.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board')
@UseGuards(SessionGuard)
export class LinksController {
  private readonly access: BoardAccess;
  private readonly links: ShareLinks;
  private readonly guests: Guests;

  constructor(
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(ShareLinks) links: ShareLinks,
    @Inject(Guests) guests: Guests,
  ) {
    this.access = access;
    this.links = links;
    this.guests = guests;
  }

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
