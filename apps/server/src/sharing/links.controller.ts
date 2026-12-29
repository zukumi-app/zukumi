import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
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
import { LinkChanges } from './link-changes.ts';
import { ShareLinks } from './share-links.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board')
@UseGuards(SessionGuard)
export class LinksController {
  private readonly access: BoardAccess;
  private readonly links: ShareLinks;
  private readonly changes: LinkChanges;
  private readonly guests: Guests;

  constructor(
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(ShareLinks) links: ShareLinks,
    @Inject(LinkChanges) changes: LinkChanges,
    @Inject(Guests) guests: Guests,
  ) {
    this.access = access;
    this.links = links;
    this.changes = changes;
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

  @Put('links/:link')
  @HttpCode(204)
  async change(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('link', idPipe) link: Id,
    @Body(new SchemaPipe(shareLinkCreateSchema)) wish: ShareLinkCreate,
  ): Promise<void> {
    await this.changes.change(board, person.id, link, wish);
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
