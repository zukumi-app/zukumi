import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  boardCreateSchema,
  boardPatchSchema,
  boardVisitSchema,
  idSchema,
  placeChangeSchema,
  type BoardCreate,
  type BoardDates,
  type BoardDetails,
  type BoardPatch,
  type BoardSummary,
  type BoardVisit,
  type FoundBoard,
  type Id,
  type Page,
  type PeopleOnBoard,
  type PlaceChange,
  type PlacePreview,
} from '@zukumi/model';
import type { FastifyReply } from 'fastify';
import { cursorSchema } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { idPipe, SchemaPipe, versionTagPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { BoardPeople } from './board-people.ts';
import { BoardPlaces } from './board-places.ts';
import { Boards } from './boards.ts';

@Controller('api/boards')
@UseGuards(SessionGuard)
export class BoardsController {
  constructor(
    @Inject(Boards) private readonly boards: Boards,
    @Inject(BoardPeople) private readonly people: BoardPeople,
    @Inject(BoardPlaces) private readonly places: BoardPlaces,
  ) {}

  @Get()
  list(
    @CurrentSession() { person }: Session,
    @Query('team', new SchemaPipe(idSchema.optional())) team: Id | undefined,
    @Query('project', new SchemaPipe(idSchema.optional())) project: Id | undefined,
    @Query('cursor', new SchemaPipe(cursorSchema)) cursor: string | undefined,
  ): Promise<Page<BoardSummary>> {
    return this.boards.list(person.id, { team, project }, cursor);
  }

  /** Guests work on boards of others and own none. */
  @Post()
  async create(
    @CurrentSession() session: Session,
    @Headers('idempotency-key') key: unknown,
    @Body(new SchemaPipe(boardCreateSchema)) board: BoardCreate,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<BoardDetails> {
    if (session.role === 'guest') throw new ProblemException('forbidden');
    const details = await this.boards.create(
      session,
      new SchemaPipe(idSchema).transform(key),
      board,
    );
    return withVersionTag(reply, details);
  }

  @Get(':board')
  async details(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<FoundBoard> {
    const found = await this.boards.find(board, person.id);
    return found.needsReason ? found : withVersionTag(reply, found);
  }

  /** When the board was created and changed, without names. */
  @Get(':board/dates')
  dates(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<BoardDates> {
    return this.boards.dates(board, session);
  }

  @Get(':board/people')
  async listPeople(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<PeopleOnBoard> {
    return this.people.on(board, session);
  }

  @Patch(':board')
  async change(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Headers('if-match') tag: unknown,
    @Body(new SchemaPipe(boardPatchSchema)) patch: BoardPatch,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<BoardDetails> {
    const version = versionTagPipe.transform(tag);
    return withVersionTag(reply, await this.boards.change(board, person.id, version, patch));
  }

  /** Who gets access and who loses it, without moving anything. */
  @Post(':board/place/preview')
  @HttpCode(200)
  previewPlace(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(placeChangeSchema)) place: PlaceChange,
  ): Promise<PlacePreview> {
    return this.places.preview(board, session, place);
  }

  @Put(':board/place')
  async move(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(placeChangeSchema)) place: PlaceChange,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<BoardDetails> {
    await this.places.move(board, session, place);
    return withVersionTag(reply, await this.boards.details(board, session.person.id));
  }

  @Put(':board/favorite')
  @HttpCode(204)
  async mark(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<void> {
    await this.boards.mark(board, person.id);
  }

  @Delete(':board/favorite')
  @HttpCode(204)
  async unmark(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<void> {
    await this.boards.unmark(board, person.id);
  }

  @Put(':board/visit')
  @HttpCode(204)
  async visit(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(boardVisitSchema)) visit: BoardVisit,
  ): Promise<void> {
    await this.boards.visit(board, session, visit);
  }
}

function withVersionTag(reply: FastifyReply, details: BoardDetails): BoardDetails {
  reply.header('etag', `"${String(details.version)}"`);
  return details;
}
