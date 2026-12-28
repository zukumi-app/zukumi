import type { Id } from '@zukumi/model';
import type { NotificationKind } from '@zukumi/model/service';

export interface NotificationTables {
  /** Says what has happened and where, never what somebody has written. */
  notification: {
    id: Id;
    person_id: Id;
    kind: NotificationKind;
    board_id: Id;
    object_id: Id | null;
    thread_id: Id | null;
    comment_id: Id | null;
    /** `null` if the recipient is not told who it was. */
    actor_id: Id | null;
    created_at: Date;
    read_at: Date | null;
  };
}
