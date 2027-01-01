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
  noteReactionSchema,
  reactionsClearSchema,
  type BoardReactions,
  type ClearedReactions,
  type NoteReaction,
  type NoteReactions,
  type ReactingPeople,
  type ReactionsClear,
} from '@zukumi/model/service';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Reactions } from './reactions.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board/reactions')
@UseGuards(SessionGuard)
export class ReactionsController {
  private readonly reactions: Reactions;

  constructor(@Inject(Reactions) reactions: Reactions) {
    this.reactions = reactions;
  }

  @Get()
  list(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<BoardReactions> {
    return this.reactions.list(board, person.id);
  }

  @Post('clear')
  async clear(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(reactionsClearSchema)) { objects, repeated }: ReactionsClear,
  ): Promise<ClearedReactions> {
    return { id: await this.reactions.clear(board, person.id, objects, repeated) };
  }

  @Delete('clear/:step')
  @HttpCode(204)
  async restore(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('step', idPipe) step: Id,
  ): Promise<void> {
    await this.reactions.restore(board, person.id, step);
  }

  @Get(':object')
  people(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('object', idPipe) object: Id,
  ): Promise<ReactingPeople> {
    return this.reactions.peopleOf(board, person.id, object);
  }

  @Put(':object')
  react(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('object', idPipe) object: Id,
    @Body(new SchemaPipe(noteReactionSchema)) { emoji }: NoteReaction,
  ): Promise<NoteReactions> {
    return this.reactions.react(board, person.id, object, emoji);
  }

  @Delete(':object')
  withdraw(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('object', idPipe) object: Id,
  ): Promise<NoteReactions> {
    return this.reactions.withdraw(board, person.id, object);
  }
}
