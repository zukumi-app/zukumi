import type { AccessReason, Id, Right } from '@zukumi/model';

export interface AccessTables {
  /** `none` is a ban. */
  board_access: { board_id: Id; account_id: Id; access_right: Right };
  admin_visit: { board_id: Id; account_id: Id; reason: AccessReason; until: Date };
}
