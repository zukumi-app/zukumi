import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  commentCreateSchema,
  commentPatchSchema,
  readMarkSchema,
  resolvedChangeSchema,
  threadCreateSchema,
  type BoardComments,
  type BoardPeople,
  type CommentCreate,
  type CommentPatch,
  type Id,
  type ReadMark,
  type ResolvedChange,
  type Thread,
  type ThreadCreate,
} from '@zukumi/model';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Comments } from './comments.ts';

/** Open to guests. As for everybody else, their right on the board decides. */
@Controller('api/boards/:board/comments')
@UseGuards(SessionGuard)
export class CommentsController {
  constructor(@Inject(Comments) private readonly comments: Comments) {}

  @Get()
  list(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<BoardComments> {
    return this.comments.list(board, person.id);
  }

  @Get('people')
  async mentionable(
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
  ): Promise<BoardPeople> {
    return { people: await this.comments.mentionable(board, session) };
  }

  @Post()
  start(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(threadCreateSchema)) thread: ThreadCreate,
  ): Promise<Thread> {
    return this.comments.start(board, person.id, thread);
  }

  @Post(':thread')
  reply(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('thread', idPipe) thread: Id,
    @Body(new SchemaPipe(commentCreateSchema)) comment: CommentCreate,
  ): Promise<Thread> {
    return this.comments.reply(board, person.id, thread, comment);
  }

  @Put(':thread/resolved')
  resolve(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('thread', idPipe) thread: Id,
    @Body(new SchemaPipe(resolvedChangeSchema)) { isResolved }: ResolvedChange,
  ): Promise<Thread> {
    return this.comments.resolve(board, person.id, thread, isResolved);
  }

  @Put(':thread/read')
  @HttpCode(204)
  async markAsRead(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('thread', idPipe) thread: Id,
    @Body(new SchemaPipe(readMarkSchema)) { until }: ReadMark,
  ): Promise<void> {
    await this.comments.markAsRead(board, person.id, thread, new Date(until));
  }

  @Patch(':thread/:comment')
  edit(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('thread', idPipe) thread: Id,
    @Param('comment', idPipe) comment: Id,
    @Body(new SchemaPipe(commentPatchSchema)) { body }: CommentPatch,
  ): Promise<Thread> {
    return this.comments.edit(board, person.id, thread, comment, body);
  }

  @Delete(':thread/:comment')
  @HttpCode(204)
  async remove(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('thread', idPipe) thread: Id,
    @Param('comment', idPipe) comment: Id,
  ): Promise<void> {
    await this.comments.remove(board, person.id, thread, comment);
  }

  @Post(':thread/:comment/restore')
  @HttpCode(200)
  restore(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('thread', idPipe) thread: Id,
    @Param('comment', idPipe) comment: Id,
  ): Promise<Thread> {
    return this.comments.restore(board, person.id, thread, comment);
  }
}
