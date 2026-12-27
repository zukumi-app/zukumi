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
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  deletedEraseSchema,
  versionCreateSchema,
  versionNameSchema,
  type BoardVersion,
  type DeletedErase,
  type DeletedPage,
  type Id,
  type Page,
  type RestoredVersion,
  type VersionContents,
  type VersionCreate,
  type VersionName,
} from '@zukumi/model';
import { cursorSchema } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { DeletedObjects } from './deleted-objects.ts';
import { Versions } from './versions.ts';

@Controller('api/boards/:board')
@UseGuards(SessionGuard)
export class HistoryController {
  constructor(
    @Inject(DeletedObjects) private readonly deletedObjects: DeletedObjects,
    @Inject(RequestLimits) private readonly limits: RequestLimits,
    @Inject(Versions) private readonly versions: Versions,
  ) {}

  @Get('versions')
  listVersions(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Query('cursor', new SchemaPipe(cursorSchema)) cursor: string | undefined,
  ): Promise<Page<BoardVersion>> {
    return this.versions.list(board, person.id, cursor);
  }

  @Post('versions')
  async createVersion(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(versionCreateSchema)) { name }: VersionCreate,
  ): Promise<BoardVersion> {
    // Without a name it is a safeguard before a great change.
    if (name === null) {
      if (!this.limits.safeguardsPerPerson.take(person.id)) {
        throw new ProblemException('rate_limited');
      }
      return this.versions.safeguard(board, person.id);
    }
    this.countVersion(person.id);
    return this.versions.create(board, person.id, name);
  }

  @Get('versions/:version')
  showVersion(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('version', idPipe) version: Id,
  ): Promise<VersionContents> {
    return this.versions.show(board, person.id, version);
  }

  @Patch('versions/:version')
  renameVersion(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('version', idPipe) version: Id,
    @Body(new SchemaPipe(versionNameSchema)) { name }: VersionName,
  ): Promise<BoardVersion> {
    return this.versions.rename(board, person.id, version, name);
  }

  @Delete('versions/:version')
  @HttpCode(204)
  async deleteVersion(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('version', idPipe) version: Id,
  ): Promise<void> {
    await this.versions.delete(board, person.id, version);
  }

  @Post('versions/:version/restore')
  @HttpCode(200)
  async restoreVersion(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Param('version', idPipe) version: Id,
  ): Promise<RestoredVersion> {
    this.countVersion(person.id);
    return this.versions.restore(board, person.id, version);
  }

  @Get('deleted')
  listDeleted(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Query('cursor', new SchemaPipe(cursorSchema)) cursor: string | undefined,
  ): Promise<DeletedPage> {
    return this.deletedObjects.list(board, person.id, cursor);
  }

  /** Accepted, because another process deletes the objects. */
  @Post('deleted/erase')
  @HttpCode(202)
  async eraseDeleted(
    @CurrentSession() { person }: Session,
    @Param('board', idPipe) board: Id,
    @Body(new SchemaPipe(deletedEraseSchema)) { steps }: DeletedErase,
  ): Promise<void> {
    await this.deletedObjects.erase(board, person.id, steps);
  }

  private countVersion(person: Id): void {
    if (!this.limits.versionsPerPerson.take(person)) throw new ProblemException('rate_limited');
  }
}
