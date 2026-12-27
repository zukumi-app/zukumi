import type { BoardObject, EntryOperation, Id, Overruled, Seq, TextField } from '@zukumi/model';
import type { ColumnType } from 'kysely';

/** Written as JSON text, because the driver would turn arrays into arrays of the database. */
type Json<T> = ColumnType<T, string, string>;

export interface DocumentTables {
  board_entry: {
    board_id: Id;
    seq: Seq;
    transaction_id: Id;
    operations: Json<EntryOperation[]>;
    overruled: Json<Overruled[]>;
    /** From when everybody may see the change, if that is later than saving it. */
    shown_at: Date | null;
    created_at: Date;
  };
  board_snapshot: {
    board_id: Id;
    seq: Seq;
    objects: Json<BoardObject[]>;
    created_at: Date;
    /** Up to which change the search knows the contents. */
    indexed_seq: ColumnType<Seq | null, never, Seq>;
  };
  deleted_object: {
    board_id: Id;
    object_id: Id;
    seq: Seq;
    /** Last version of the object, to restore it. */
    object: Json<BoardObject>;
    deleted_at: Date;
  };
  /** Texts of removed rows, columns and other entries of an object. */
  removed_text: {
    board_id: Id;
    object_id: Id;
    field: string;
    text: Json<TextField>;
    removed_at: Date;
  };
}
