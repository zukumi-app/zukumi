import type { Id, Point, Rect, RichText } from '@zukumi/model';
import type { HiddenNoteDraft, NoteWriter, RoundInfo } from '@zukumi/model/service';
import type { ColumnType, Generated } from 'kysely';

type Json<T> = ColumnType<T, string, string>;
type NullableJson<T> = ColumnType<T | null, string | null, string | null>;

export interface RoundTables {
  /** At most one for each board that is not revealed yet. */
  round: {
    id: Id;
    board_id: Id;
    frame_id: Id | null;
    /** Grows while the round runs, if there is not enough room. Empty for the whole board. */
    rect: NullableJson<Rect>;
    /** Only for the whole board: where notes that nobody has seen lie in rows. */
    rows_from: NullableJson<Point>;
    /** Where the pointers of all others stand. Never changes. */
    pointers_at: Json<Point>;
    names: RoundInfo['names'];
    others: RoundInfo['others'];
    look: NullableJson<HiddenNoteDraft['look']>;
    starts_at: Date;
    /** As chosen at the start. */
    duration_ms: number | null;
    ends_at: Date | null;
    remaining_ms: number | null;
    /** When everybody sees the notes. Empty until they are revealed. */
    shown_at: Date | null;
    /** Until then, one instance tries to reveal the round. */
    claimed_until: Date | null;
    attempts: Generated<number>;
  };
  /** Exists only until the reveal. */
  hidden_note: {
    round_id: Id;
    id: Id;
    /** The person, or in anonymous rounds a value only their session can calculate. */
    owner: Buffer;
    version: number;
    place: Json<Point>;
    look: Json<HiddenNoteDraft['look']>;
    /** Empty if the note was deleted, so that an older version cannot bring it back. */
    content: NullableJson<RichText>;
    /** The latest version of each tab that has written it. Nobody gets to see them. */
    writers: ColumnType<readonly NoteWriter[], string | undefined, string>;
  };
  round_done: { round_id: Id; person_id: Id };
}
