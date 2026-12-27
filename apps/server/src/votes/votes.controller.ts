import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  voteChoiceSchema,
  voteStartSchema,
  type Id,
  type OwnVotes,
  type Page,
  type VoteChoice,
  type VoteInfo,
  type VoteStart,
} from '@zukumi/model';
import { cursorSchema } from '../http/cursor.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Ballots } from './ballots.ts';
import { Votes } from './votes.ts';

@Controller('api/boards/:board/votes')
@UseGuards(SessionGuard)
export class VotesController {
  constructor(
    @Inject(Votes) private readonly votes: Votes,
    @Inject(Ballots) private readonly ballots: Ballots,
  ) {}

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
    @Param('board', idPipe) board: Id,
    @Param('vote', idPipe) vote: Id,
    @Param('object', idPipe) object: Id,
    @Body(new SchemaPipe(voteChoiceSchema)) { votes }: VoteChoice,
  ): Promise<OwnVotes> {
    return this.ballots.choose(board, vote, session, object, votes);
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
