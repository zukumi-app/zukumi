import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  accessChangeSchema,
  entrySeenSchema,
  projectChangeSchema,
  type AccessChange,
  type EntrySeen,
  type Project,
  type ProjectAccess,
  type ProjectChange,
} from '@zukumi/model/service';
import { idPipe, idsPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Projects } from './projects.ts';
import { Inject } from '../inject.ts';

@Controller('api/projects/:project')
@UseGuards(SessionGuard)
export class ProjectsController {
  private readonly projects: Projects;

  constructor(@Inject(Projects) projects: Projects) {
    this.projects = projects;
  }

  @Patch()
  rename(
    @CurrentSession() session: Session,
    @Param('project', idPipe) project: Id,
    @Body(new SchemaPipe(projectChangeSchema)) change: ProjectChange,
  ): Promise<Project> {
    return this.projects.rename(session, project, change);
  }

  @Delete()
  @HttpCode(204)
  async delete(
    @CurrentSession() session: Session,
    @Param('project', idPipe) project: Id,
  ): Promise<void> {
    await this.projects.delete(session, project);
  }

  @Get('access')
  access(
    @CurrentSession() session: Session,
    @Param('project', idPipe) project: Id,
  ): Promise<ProjectAccess> {
    return this.projects.access(session, project);
  }

  @Put('access/:account')
  @HttpCode(204)
  async grant(
    @CurrentSession() session: Session,
    @Param(idsPipe('project', 'account')) { project, account }: Record<'project' | 'account', Id>,
    @Body(new SchemaPipe(accessChangeSchema)) { right }: AccessChange,
    @Query(new SchemaPipe(entrySeenSchema)) seen: EntrySeen,
  ): Promise<void> {
    await this.projects.setAccess(session, project, { account, right, seen });
  }

  @Delete('access/:account')
  @HttpCode(204)
  async withdraw(
    @CurrentSession() session: Session,
    @Param('project', idPipe) project: Id,
    @Param('account', idPipe) account: Id,
    @Query(new SchemaPipe(entrySeenSchema)) seen: EntrySeen,
  ): Promise<void> {
    await this.projects.setAccess(session, project, { account, right: null, seen });
  }
}
