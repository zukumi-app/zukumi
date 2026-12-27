import type { Id } from '@zukumi/model';
import type { Generated } from 'kysely';

export interface ObjectInfoTables {
  object_info: {
    board_id: Id;
    object_id: Id;
    created_at: Date | null;
    /** Nobody for guests, whose id is not kept. */
    created_by: Id | null;
    changed_at: Date | null;
    changed_by: Id | null;
    /** Nothing about people may ever be kept here. */
    is_sealed: boolean;
    /** Nobody on the board has created it. Whoever changes it can be named like anywhere else. */
    is_from_template: Generated<boolean>;
  };
}
