import type { Id, PersonColor, Right, TeamRole } from '@zukumi/model';
import type { TeamSign } from '@zukumi/model/service';
import type { Generated } from 'kysely';
import type { ImageType } from '../media/image-cleaner.ts';

export interface TeamTables {
  /** Its row lock orders all changes of its members and projects. */
  team: {
    id: Id;
    organization_id: Id;
    name: string;
    color: PersonColor;
    sign: TeamSign;
    /** Shown instead of the sign. An older server may not know all of them. */
    icon: Generated<string | null>;
    created_at: Date;
  };
  /** One for a team at most. Its row lock is that of the team. */
  team_logo: { id: Id; team_id: Id; type: ImageType; bytes: number; sha256: Buffer };
  team_member: { team_id: Id; account_id: Id; role: TeamRole };
  project: { id: Id; team_id: Id; name: string };
  project_access: { project_id: Id; account_id: Id; access_right: Right };
}
