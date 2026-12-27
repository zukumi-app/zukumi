import type { Id, PersonColor, Right, TeamRole, TeamSign } from '@zukumi/model';

export interface TeamTables {
  /** Its row lock orders all changes of its members and projects. */
  team: {
    id: Id;
    organization_id: Id;
    name: string;
    color: PersonColor;
    sign: TeamSign;
    created_at: Date;
  };
  team_member: { team_id: Id; account_id: Id; role: TeamRole };
  project: { id: Id; team_id: Id; name: string };
  project_access: { project_id: Id; account_id: Id; access_right: Right };
}
