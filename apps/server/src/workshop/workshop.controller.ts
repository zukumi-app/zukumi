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
  UseGuards,
} from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  agendaSchema,
  facilitatorsChangeSchema,
  moderatorChangeSchema,
  nextStepSchema,
  presenterNoteSchema,
  timeChangeRequestSchema,
  timerStartSchema,
  workshopPatchSchema,
  type Agenda,
  type FacilitatorsChange,
  type ModeratorChange,
  type NextStep,
  type PresenterNote,
  type TimeChangeRequest,
  type TimerStart,
  type WorkshopPatch,
  type WorkshopState,
} from '@zukumi/model/service';
import { z } from 'zod';
import { BoardAccess } from '../access/board-access.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { PresenterNotes } from './presenter-notes.ts';
import { Workshops } from './workshops.ts';
import { Inject } from '../inject.ts';

/** Version in the form HTTP uses it. A workshop starts with `"0"`. */
const versionTagSchema = z
  .string()
  .regex(/^"\d{1,9}"$/)
  .transform((tag) => Number(tag.slice(1, -1)));

/** Every change answers with the new state, so that the own browser need not wait for the message. */
@Controller('api/boards/:board/workshop')
@UseGuards(SessionGuard)
export class WorkshopController {
  private readonly workshops: Workshops;
  private readonly notes: PresenterNotes;
  private readonly access: BoardAccess;

  constructor(
    @Inject(Workshops) workshops: Workshops,
    @Inject(PresenterNotes) notes: PresenterNotes,
    @Inject(BoardAccess) access: BoardAccess,
  ) {
    this.workshops = workshops;
    this.notes = notes;
    this.access = access;
  }

  @Get()
  async state(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<WorkshopState> {
    await this.access.require(board, person.id, 'view');
    return this.workshops.stateOf(board);
  }

  @Patch()
  async change(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(workshopPatchSchema)) patch: WorkshopPatch,
  ): Promise<WorkshopState> {
    await this.workshops.change(board, session, patch);
    return this.workshops.stateOf(board);
  }

  @Put('timer')
  async startTimer(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(timerStartSchema)) { durationMs }: TimerStart,
  ): Promise<WorkshopState> {
    await this.workshops.startTimer(board, session, durationMs);
    return this.workshops.stateOf(board);
  }

  @Delete('timer')
  async removeTimer(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<WorkshopState> {
    await this.workshops.removeTimer(board, session);
    return this.workshops.stateOf(board);
  }

  @Post('time')
  @HttpCode(200)
  async changeTime(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(timeChangeRequestSchema)) { change }: TimeChangeRequest,
  ): Promise<WorkshopState> {
    await this.workshops.changeTime(board, session, change);
    return this.workshops.stateOf(board);
  }

  @Put('agenda')
  async replaceAgenda(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Headers('if-match') tag: unknown,
    @Body(new SchemaPipe(agendaSchema)) { steps }: Agenda,
  ): Promise<WorkshopState> {
    const version = new SchemaPipe(versionTagSchema).transform(tag);
    await this.workshops.replaceAgenda(board, session, version, steps);
    return this.workshops.stateOf(board);
  }

  @Post('agenda/next')
  @HttpCode(200)
  async startNextStep(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(nextStepSchema)) step: NextStep,
  ): Promise<WorkshopState> {
    await this.workshops.startNextStep(board, session, step);
    return this.workshops.stateOf(board);
  }

  @Put('moderator')
  async changeModerator(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(moderatorChangeSchema)) { person }: ModeratorChange,
  ): Promise<WorkshopState> {
    await this.workshops.changeModerator(board, session, person);
    return this.workshops.stateOf(board);
  }

  @Post('moderator/request')
  @HttpCode(204)
  async requestModeration(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<void> {
    await this.workshops.requestModeration(board, session);
  }

  @Put('facilitators')
  async changeFacilitators(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(facilitatorsChangeSchema)) change: FacilitatorsChange,
  ): Promise<WorkshopState> {
    await this.workshops.changeFacilitators(board, session, change);
    return this.workshops.stateOf(board);
  }

  @Post('finish')
  @HttpCode(200)
  async finish(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<WorkshopState> {
    await this.workshops.finish(board, session);
    return this.workshops.stateOf(board);
  }

  @Get('presenter-notes/:frame')
  readNote(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('frame', idPipe) frame: Id,
  ): Promise<PresenterNote> {
    return this.notes.read(board, person.id, frame);
  }

  @Put('presenter-notes/:frame')
  @HttpCode(204)
  async writeNote(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('frame', idPipe) frame: Id,
    @Body(new SchemaPipe(presenterNoteSchema)) note: PresenterNote,
  ): Promise<void> {
    await this.notes.write(board, person.id, frame, note);
  }
}
