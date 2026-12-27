import type { BoardObject, DetachedReference, Id, Seq, TextField } from '@zukumi/model';
import type { ColumnType } from 'kysely';

/** Written as JSON text, because the driver would turn arrays into arrays of the database. */
type Json<T> = ColumnType<T, string, string>;

export interface WithheldTables {
  /** What was hidden in one step: the contents of a frame, or a single object. */
  withheld_part: {
    board_id: Id;
    /** Of the frame or the object. */
    id: Id;
    type: 'frame' | 'object';
    /** Stays after the account is gone. Then only people with full access can show it. */
    hidden_by: Id;
    /** Number of the entry that has removed it. */
    seq: Seq;
    detached: Json<DetachedReference[]>;
    /** Nothing else has shown them when it was hidden, so nobody else may load them meanwhile. */
    secret_pictures: Id[];
  };
  /** Texts of entries that were removed from hidden objects before, for example of table rows. */
  withheld_text: {
    board_id: Id;
    object_id: Id;
    field: string;
    text: Json<TextField>;
    removed_at: Date;
  };
  withheld_object: {
    board_id: Id;
    object_id: Id;
    part_id: Id;
    object: Json<BoardObject>;
  };
}
