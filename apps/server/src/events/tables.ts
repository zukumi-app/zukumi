import type { Id } from '@zukumi/model';
import type { BoardHappening } from '@zukumi/model/service';
import type { ColumnType } from 'kysely';

/** A version is only named by its id, so that its name goes with it. */
export type StoredHappening =
  | Exclude<BoardHappening, { kind: 'version_kept' }>
  | { readonly kind: 'version_kept'; readonly version: Id };

export interface EventTables {
  board_event: {
    id: Id;
    board_id: Id;
    happened_at: Date;
    /** Account or guest. Refers to no table, because the event outlives the person. */
    person_id: Id;
    /** Whom it is about, if that is somebody else. */
    subject_id: Id | null;
    happening: ColumnType<StoredHappening, string, never>;
  };
}
