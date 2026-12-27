import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { Projects } from './projects.ts';
import { ProjectsController } from './projects.controller.ts';
import { TeamChange } from './team-change.ts';
import { TeamMembers } from './team-members.ts';
import { Teams } from './teams.ts';
import { TeamsController } from './teams.controller.ts';

@Module({
  imports: [AuditModule, IdentityModule],
  controllers: [TeamsController, ProjectsController],
  providers: [Projects, TeamChange, TeamMembers, Teams],
})
export class TeamsModule {}
