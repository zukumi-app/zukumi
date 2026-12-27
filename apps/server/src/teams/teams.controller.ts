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
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  projectChangeSchema,
  teamCreateSchema,
  teamMemberChangeSchema,
  teamPatchSchema,
  type Id,
  type Project,
  type ProjectChange,
  type Team,
  type TeamCreate,
  type TeamLeaving,
  type TeamMemberChange,
  type TeamMembers as MemberList,
  type TeamPatch,
} from '@zukumi/model';
import { z } from 'zod';
import { idPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Projects } from './projects.ts';
import { TeamMembers } from './team-members.ts';
import { Teams } from './teams.ts';

const flagSchema = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

@Controller('api/teams')
@UseGuards(SessionGuard)
export class TeamsController {
  constructor(
    @Inject(Teams) private readonly teams: Teams,
    @Inject(TeamMembers) private readonly members: TeamMembers,
    @Inject(Projects) private readonly projects: Projects,
  ) {}

  @Get()
  async list(
    @CurrentSession() session: Session,
    @Query('all', new SchemaPipe(flagSchema)) isForAll: boolean,
  ): Promise<{ teams: Team[] }> {
    return { teams: await this.teams.list(session, isForAll) };
  }

  @Post()
  create(
    @CurrentSession() session: Session,
    @Body(new SchemaPipe(teamCreateSchema)) look: TeamCreate,
  ): Promise<Team> {
    return this.teams.create(session, look);
  }

  @Get(':team')
  find(@CurrentSession() session: Session, @Param('team', idPipe) team: Id): Promise<Team> {
    return this.teams.find(session, team);
  }

  @Patch(':team')
  change(
    @CurrentSession() session: Session,
    @Param('team', idPipe) team: Id,
    @Body(new SchemaPipe(teamPatchSchema)) look: TeamPatch,
  ): Promise<Team> {
    return this.teams.change(session, team, look);
  }

  @Delete(':team')
  @HttpCode(204)
  async delete(@CurrentSession() session: Session, @Param('team', idPipe) team: Id): Promise<void> {
    await this.teams.delete(session, team);
  }

  @Get(':team/members')
  listMembers(
    @CurrentSession() session: Session,
    @Param('team', idPipe) team: Id,
  ): Promise<MemberList> {
    return this.members.list(session, team);
  }

  @Put(':team/members/:account')
  @HttpCode(204)
  async putMember(
    @CurrentSession() session: Session,
    @Param('team', idPipe) team: Id,
    @Param('account', idPipe) account: Id,
    @Body(new SchemaPipe(teamMemberChangeSchema)) { role }: TeamMemberChange,
  ): Promise<void> {
    await this.members.put(session, team, account, role);
  }

  @Delete(':team/members/:account')
  @HttpCode(204)
  async removeMember(
    @CurrentSession() session: Session,
    @Param('team', idPipe) team: Id,
    @Param('account', idPipe) account: Id,
  ): Promise<void> {
    await this.members.remove(session, team, account);
  }

  @Get(':team/members/:account/leaving')
  leaving(
    @CurrentSession() session: Session,
    @Param('team', idPipe) team: Id,
    @Param('account', idPipe) account: Id,
  ): Promise<TeamLeaving> {
    return this.members.leaving(session, team, account);
  }

  @Get(':team/projects')
  async listProjects(
    @CurrentSession() session: Session,
    @Param('team', idPipe) team: Id,
  ): Promise<{ projects: Project[] }> {
    return { projects: await this.projects.list(session, team) };
  }

  @Post(':team/projects')
  createProject(
    @CurrentSession() session: Session,
    @Param('team', idPipe) team: Id,
    @Body(new SchemaPipe(projectChangeSchema)) project: ProjectChange,
  ): Promise<Project> {
    return this.projects.create(session, team, project);
  }
}
