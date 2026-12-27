import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  accessChangeSchema,
  projectChangeSchema,
  type AccessChange,
  type Id,
  type Project,
  type ProjectAccess,
  type ProjectChange,
} from '@zukumi/model';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Projects } from './projects.ts';

@Controller('api/projects/:project')
@UseGuards(SessionGuard)
export class ProjectsController {
  constructor(@Inject(Projects) private readonly projects: Projects) {}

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
    @Param('project', idPipe) project: Id,
    @Param('account', idPipe) account: Id,
    @Body(new SchemaPipe(accessChangeSchema)) { right }: AccessChange,
  ): Promise<void> {
    await this.projects.setAccess(session, project, account, right);
  }

  @Delete('access/:account')
  @HttpCode(204)
  async withdraw(
    @CurrentSession() session: Session,
    @Param('project', idPipe) project: Id,
    @Param('account', idPipe) account: Id,
  ): Promise<void> {
    await this.projects.setAccess(session, project, account, null);
  }
}
