import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  voteChoiceSchema,
  voteStartSchema,
  type OwnVotes,
  type Page,
  type VoteChoice,
  type VoteInfo,
  type VoteStart,
} from '@zukumi/model/service';
import { cursorSchema } from '../http/cursor.ts';
import { idPipe, idsPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Ballots } from './ballots.ts';
import { Votes } from './votes.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board/votes')
@UseGuards(SessionGuard)
export class VotesController {
  private readonly votes: Votes;
  private readonly ballots: Ballots;

  constructor(@Inject(Votes) votes: Votes, @Inject(Ballots) ballots: Ballots) {
    this.votes = votes;
    this.ballots = ballots;
  }

  @Get()
  list(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Query('cursor', new SchemaPipe(cursorSchema)) cursor: string | undefined,
  ): Promise<Page<VoteInfo>> {
    return this.votes.list(board, person.id, cursor);
  }

  @Post()
  start(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(voteStartSchema)) settings: VoteStart,
  ): Promise<VoteInfo> {
    return this.votes.start(board, session, settings);
  }

  @Post(':vote/close')
  @HttpCode(200)
  close(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('vote', idPipe) vote: Id,
  ): Promise<VoteInfo> {
    return this.votes.end(board, session, vote);
  }

  @Get(':vote/own')
  own(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('vote', idPipe) vote: Id,
  ): Promise<OwnVotes> {
    return this.ballots.read(board, vote, session);
  }

  @Put(':vote/choices/:object')
  choose(
    @CurrentSession() session: Session,
    @Param(idsPipe('board', 'vote', 'object'))
    { board, vote, object }: Record<'board' | 'vote' | 'object', Id>,
    @Body(new SchemaPipe(voteChoiceSchema)) choice: VoteChoice,
  ): Promise<OwnVotes> {
    return this.ballots.choose(board, vote, session, { object, ...choice });
  }

  @Put(':vote/done')
  reportDone(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('vote', idPipe) vote: Id,
  ): Promise<OwnVotes> {
    return this.ballots.report(board, vote, session, true);
  }

  @Delete(':vote/done')
  withdrawDone(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('vote', idPipe) vote: Id,
  ): Promise<OwnVotes> {
    return this.ballots.report(board, vote, session, false);
  }
}
