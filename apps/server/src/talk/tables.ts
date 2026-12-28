import type { Id, Point } from '@zukumi/model';
import type { CommentBody } from '@zukumi/model/service';
import type { ColumnType } from 'kysely';

export interface TalkTables {
  comment_thread: {
    id: Id;
    board_id: Id;
    /** Either an object or a place on the board. */
    object_id: Id | null;
    place: ColumnType<Point | null, string | null, never>;
    created_at: Date;
    resolved_at: Date | null;
    /** Number of the change of the board's comments that changed the thread last. */
    version: number;
  };
  comment: {
    id: Id;
    thread_id: Id;
    author_id: Id;
    /** Written as JSON text, because the driver would turn arrays into arrays of the database. */
    body: ColumnType<CommentBody, string, string>;
    created_at: Date;
    edited_at: Date | null;
    /** The text stays for a while, so that the deletion can be undone. */
    deleted_at: Date | null;
    deleted_by: Id | null;
  };
  /** Only for the person itself. */
  comment_read: { person_id: Id; thread_id: Id; read_until: Date };
}
