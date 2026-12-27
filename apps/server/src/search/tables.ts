import type { Id, Seq } from '@zukumi/model';
import type { Generated } from 'kysely';

export interface SearchTables {
  board_text: {
    board_id: Id;
    source: 'name' | 'object' | 'comment';
    /** The board itself, the object or the comment. */
    source_id: Id;
    /** The object itself or the one a comment is about. */
    object_id: Id | null;
    /** Follows from the source. With the comment, its text disappears. */
    comment_id: Generated<Id | null>;
    text: string;
    /** Without case and accents. */
    folded: string;
  };
  /** Objects whose text must not be found until the next snapshot. */
  board_text_outdated: { board_id: Id; object_id: Id; seq: Seq };
}
