import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { AuditModule } from '../audit/audit.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { Projects } from './projects.ts';
import { ProjectsController } from './projects.controller.ts';
import { TeamChange } from './team-change.ts';
import { TeamLogos, teamLogosNeeds } from './team-logos.ts';
import { TeamMembers, teamMembersNeeds } from './team-members.ts';
import { Teams } from './teams.ts';
import { TeamsController, teamsControllerNeeds } from './teams.controller.ts';

@Module({
  imports: [AccessModule, AuditModule, IdentityModule],
  controllers: [TeamsController, ProjectsController],
  providers: [
    teamsControllerNeeds,
    teamLogosNeeds,
    teamMembersNeeds,
    Projects,
    TeamChange,
    TeamLogos,
    TeamMembers,
    Teams,
  ],
})
export class TeamsModule {}
