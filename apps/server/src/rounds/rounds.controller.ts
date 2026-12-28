import { Body, Controller, Delete, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  lateNoteSchema,
  roundSettingsSchema,
  type LateNote,
  type RoundPreview,
  type RoundSettings,
  type WorkshopState,
} from '@zukumi/model/service';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { LateNotes } from './late-notes.ts';
import { Workshops } from '../workshop/workshops.ts';
import { Rounds } from './rounds.ts';
import { Inject } from '../inject.ts';

/** Whoever steers a round gets the new state of the workshop, as with everything that belongs to it. */
@Controller('api/boards/:board/rounds')
@UseGuards(SessionGuard)
export class RoundsController {
  private readonly lateNotes: LateNotes;
  private readonly rounds: Rounds;
  private readonly workshops: Workshops;

  constructor(
    @Inject(LateNotes) lateNotes: LateNotes,
    @Inject(Rounds) rounds: Rounds,
    @Inject(Workshops) workshops: Workshops,
  ) {
    this.lateNotes = lateNotes;
    this.rounds = rounds;
    this.workshops = workshops;
  }

  @Post('preview')
  @HttpCode(200)
  preview(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(roundSettingsSchema)) settings: RoundSettings,
  ): Promise<RoundPreview> {
    return this.rounds.preview(board, session, settings);
  }

  @Post()
  async start(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(roundSettingsSchema)) settings: RoundSettings,
  ): Promise<WorkshopState> {
    await this.rounds.start(board, session, settings);
    return this.workshops.stateOf(board);
  }

  @Post(':round/reveal')
  @HttpCode(200)
  async reveal(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('round', idPipe) round: Id,
  ): Promise<WorkshopState> {
    await this.rounds.end(board, session, round);
    return this.workshops.stateOf(board);
  }

  @Post(':round/continue')
  @HttpCode(200)
  async continue(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('round', idPipe) round: Id,
  ): Promise<WorkshopState> {
    await this.rounds.continue(board, session, round);
    return this.workshops.stateOf(board);
  }

  @Post(':round/off')
  @HttpCode(200)
  async turnOff(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('round', idPipe) round: Id,
  ): Promise<WorkshopState> {
    await this.rounds.turnOff(board, session, round);
    return this.workshops.stateOf(board);
  }

  @Post(':round/late')
  @HttpCode(204)
  addLateNote(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('round', idPipe) round: Id,
    @Body(new SchemaPipe(lateNoteSchema)) note: LateNote,
  ): Promise<void> {
    return this.lateNotes.add(board, session, round, note);
  }

  @Put(':round/done')
  @HttpCode(204)
  reportDone(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('round', idPipe) round: Id,
  ): Promise<void> {
    return this.rounds.report(board, session, round, true);
  }

  @Delete(':round/done')
  @HttpCode(204)
  withdrawDone(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('round', idPipe) round: Id,
  ): Promise<void> {
    return this.rounds.report(board, session, round, false);
  }
}
