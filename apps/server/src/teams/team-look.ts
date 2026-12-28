import type { Id } from '@zukumi/model';
import type { TeamLook } from '@zukumi/model/service';

type Chosen = Pick<TeamLook, 'icon' | 'logo'>;

/** Leaves out what a team does not have. */
export function chosenLook(row: {
  readonly icon: string | null;
  readonly logo: Id | null;
}): Chosen {
  return {
    ...(row.icon !== null && { icon: row.icon }),
    ...(row.logo !== null && { logo: row.logo }),
  };
}
