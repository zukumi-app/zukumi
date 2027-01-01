import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { foldText, idSchema, type Id } from '@zukumi/model';
import {
  boardCreateSchema,
  boardFilterSchema,
  boardOrderSchema,
  boardPatchSchema,
  boardVisitSchema,
  placeChangeSchema,
  placeOfBoardsSchema,
  searchTextSchema,
  type BoardCreate,
  type BoardDates,
  type BoardDetails,
  type BoardPatch,
  type BoardSummary,
  type BoardVisit,
  type FoundBoard,
  type Page,
  type PeopleOnBoard,
  type PlaceChange,
  type PlaceOfBoards,
  type PlacePreview,
  type PlacePreviews,
} from '@zukumi/model/service';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { cursorSchema } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { idPipe, SchemaPipe, versionTagPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { BoardPeople } from './board-people.ts';
import { BoardPlaces } from './board-places.ts';
import { Boards } from './boards.ts';
import { Inject } from '../inject.ts';

const boardQuerySchema = z.object({
  team: idSchema.optional(),
  project: idSchema.optional(),
  text: searchTextSchema.optional(),
  show: boardFilterSchema.optional(),
  sort: boardOrderSchema.optional(),
  /** Leaves out who is on the boards. */
  people: z.literal('none').optional(),
  cursor: cursorSchema,
});
type BoardQuery = z.infer<typeof boardQuerySchema>;

@Controller('api/boards')
@UseGuards(SessionGuard)
export class BoardsController {
  private readonly boards: Boards;
  private readonly people: BoardPeople;
  private readonly places: BoardPlaces;

  constructor(
    @Inject(Boards) boards: Boards,
    @Inject(BoardPeople) people: BoardPeople,
    @Inject(BoardPlaces) places: BoardPlaces,
  ) {
    this.boards = boards;
    this.people = people;
    this.places = places;
  }

  @Get()
  list(
    @CurrentSession() { person }: Session,
    @Query(new SchemaPipe(boardQuerySchema))
    { team, project, text, show, sort, people, cursor }: BoardQuery,
  ): Promise<Page<BoardSummary>> {
    const contains =
      text === undefined ? undefined : { folded: foldText(text).folded, isNameOnly: true };
    const wanted = { team, project, show, sort, people, contains };
    return this.boards.list(person.id, wanted, cursor);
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
    @Body(new SchemaPipe(boardPatchSchema)) patch: BoardPatch,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<BoardDetails> {
    const version = versionTagPipe.transform(reply.request.headers['if-match']);
    return withVersionTag(reply, await this.boards.change(board, person.id, version, patch));
  }

  /** The same for several boards with one request. */
  @Post('place/preview')
  @HttpCode(200)
  previewPlaces(
    @CurrentSession() session: Session,
    @Body(new SchemaPipe(placeOfBoardsSchema)) wanted: PlaceOfBoards,
  ): Promise<PlacePreviews> {
    return this.places.previewAll(session, wanted);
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

  /** Without content if the person has no access any more where the board is now. */
  @Put(':board/place')
  async move(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(placeChangeSchema)) place: PlaceChange,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<BoardDetails | undefined> {
    await this.places.move(board, session, place);
    try {
      return withVersionTag(reply, await this.boards.details(board, session.person.id));
    } catch (error) {
      if (!(error instanceof ProblemException) || error.code !== 'not_found') throw error;
      reply.status(204);
      return undefined;
    }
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
