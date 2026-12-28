import { Readable } from 'node:stream';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  projectChangeSchema,
  teamCreateSchema,
  teamMemberChangeSchema,
  teamPatchSchema,
  type Project,
  type ProjectChange,
  type Team,
  type TeamCreate,
  type TeamLeaving,
  type TeamMemberChange,
  type TeamMembers as MemberList,
  type TeamPatch,
} from '@zukumi/model/service';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { idPipe, idsPipe, SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Media } from '../media/media.ts';
import { sendPicture } from '../media/send-picture.ts';
import { Projects } from './projects.ts';
import { TeamLogos } from './team-logos.ts';
import { TeamMembers } from './team-members.ts';
import { Teams } from './teams.ts';
import { needsOf } from '../needs.ts';

const flagSchema = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

interface TeamsControllerNeeds {
  readonly teams: Teams;
  readonly members: TeamMembers;
  readonly projects: Projects;
  readonly logos: TeamLogos;
  readonly media: Media;
  readonly limits: RequestLimits;
}
export const teamsControllerNeeds = needsOf<TeamsControllerNeeds>('TeamsController', {
  teams: Teams,
  members: TeamMembers,
  projects: Projects,
  logos: TeamLogos,
  media: Media,
  limits: RequestLimits,
});

@Controller('api/teams')
@UseGuards(SessionGuard)
export class TeamsController {
  private readonly teams: Teams;
  private readonly members: TeamMembers;
  private readonly projects: Projects;
  private readonly logos: TeamLogos;
  private readonly media: Media;
  private readonly limits: RequestLimits;

  constructor(
    @teamsControllerNeeds.injected
    { teams, members, projects, logos, media, limits }: TeamsControllerNeeds,
  ) {
    this.teams = teams;
    this.members = members;
    this.projects = projects;
    this.logos = logos;
    this.media = media;
    this.limits = limits;
  }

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

  @Put(':team/logo')
  putLogo(
    @CurrentSession() session: Session,
    @Param('team', idPipe) team: Id,
    @Body() body: unknown,
  ): Promise<Team> {
    if (!(body instanceof Readable)) throw new ProblemException('unsupported_media_type');
    if (!this.limits.imagesPerPerson.take(session.person.id)) {
      throw new ProblemException('rate_limited');
    }
    return this.logos.put(session, team, body);
  }

  @Delete(':team/logo')
  removeLogo(@CurrentSession() session: Session, @Param('team', idPipe) team: Id): Promise<Team> {
    return this.logos.remove(session, team);
  }

  @Get(':team/logo/:logo')
  async showLogo(
    @CurrentSession() session: Session,
    @Param(idsPipe('team', 'logo')) { team, logo }: Record<'team' | 'logo', Id>,
    @Headers('if-none-match') knownTag: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const found = await this.logos.find(session, team, logo);
    // The browser may keep a logo but has to ask each time, because the right can be gone.
    reply.header('cache-control', 'private, no-cache');
    await sendPicture(reply, knownTag, found, () => this.media.read(logo, found.checksum));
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
