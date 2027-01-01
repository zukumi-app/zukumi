import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  deletedEraseSchema,
  versionCreateSchema,
  versionNameSchema,
  type BoardVersion,
  type DeletedErase,
  type DeletedPage,
  type Page,
  type RestoredVersion,
  type VersionRestore,
  versionRestoreSchema,
  type VersionContents,
  type VersionCreate,
  type VersionName,
} from '@zukumi/model/service';
import { cursorSchema } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { DeletedObjects } from './deleted-objects.ts';
import { Versions } from './versions.ts';
import { Inject } from '../inject.ts';

@Controller('api/boards/:board')
@UseGuards(SessionGuard)
export class HistoryController {
  private readonly deletedObjects: DeletedObjects;
  private readonly limits: RequestLimits;
  private readonly versions: Versions;

  constructor(
    @Inject(DeletedObjects) deletedObjects: DeletedObjects,
    @Inject(RequestLimits) limits: RequestLimits,
    @Inject(Versions) versions: Versions,
  ) {
    this.deletedObjects = deletedObjects;
    this.limits = limits;
    this.versions = versions;
  }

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
    @CurrentSession() session: Session,
    @Param('board', idPipe) board: Id,
    @Param('version', idPipe) version: Id,
    @Body(new SchemaPipe(versionRestoreSchema)) wish: VersionRestore,
  ): Promise<RestoredVersion> {
    this.countVersion(session.person.id);
    return this.versions.restore(board, session, version, wish?.ifUnchangedSince);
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
    @Body(new SchemaPipe(deletedEraseSchema)) confirmed: DeletedErase,
  ): Promise<void> {
    await this.deletedObjects.erase(board, person.id, confirmed);
  }

  private countVersion(person: Id): void {
    if (!this.limits.versionsPerPerson.take(person)) throw new ProblemException('rate_limited');
  }
}
