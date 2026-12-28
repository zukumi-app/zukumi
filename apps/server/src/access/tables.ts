import type { Id, Right } from '@zukumi/model';
import type { AccessReason } from '@zukumi/model/service';

export interface AccessTables {
  /** `none` is a ban. */
  board_access: { board_id: Id; account_id: Id; access_right: Right };
  admin_visit: { board_id: Id; account_id: Id; reason: AccessReason; until: Date };
}
