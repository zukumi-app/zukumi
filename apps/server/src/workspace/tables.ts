import type { ExportRight, Id, Language, Right, Seq } from '@zukumi/model';
import type { AuthorDisplay, BoardView, ModerationMode, VisitedView } from '@zukumi/model/service';
import type { ColumnType, Generated } from 'kysely';

export interface WorkspaceTables {
  /** Its row lock orders all changes of a board, those of the document and those of the access. */
  board: {
    id: Id;
    organization_id: Id;
    /** Belongs to either a person or a team. */
    owner_id: ColumnType<Id | null, Id | null | undefined, Id | null>;
    team_id: ColumnType<Id | null, Id | null | undefined, Id | null>;
    project_id: ColumnType<Id | null, Id | null | undefined, Id | null>;
    /** What every member of the team may do. */
    member_default: ColumnType<Right | null, Right | null | undefined, Right | null>;
    /** Stays when the account is deleted. */
    created_by: Id;
    /** The day in UTC. */
    created_on: Generated<string | null>;
    name: string;
    language: Language;
    epoch: Id;
    seq: Generated<Seq>;
    /** Counts changes of name and language. */
    version: Generated<number>;
    /** Counts changes of the access. */
    access_version: Generated<number>;
    /** Counts changes of the comments. */
    talk_version: Generated<number>;
    /** Counts changes of the workshop. */
    workshop_version: Generated<number>;
    moderation: Generated<ModerationMode>;
    /** When the board shows who has written a note. */
    author_display: Generated<AuthorDisplay>;
    /** From which right on people are offered to export the board. */
    export_right: Generated<ExportRight>;
    /** Whether objects can be assigned to people. */
    allows_assigning: Generated<boolean>;
    /** Whether it keeps who has created and last changed an object. */
    records_changes: Generated<boolean>;
    /** Recognises a repeated request to create the same board. */
    creation_key: Id | null;
    /** Goes together with the key. */
    creation_key_at: Generated<Date | null>;
    /** First day of the month. It says nothing about the person. */
    last_used_month: string | null;
    start_view: ColumnType<BoardView | null, undefined, string | null>;
    /** Since when the board is in the trash. Nobody can open it there. */
    trashed_at: Date | null;
    /** Since when the owner knows that the board goes to the trash if nobody uses it. */
    unused_notice_at: Date | null;
    /** When the last version was made by itself. */
    versioned_at: Date | null;
    /** Up to this entry, deleted objects may be gone for good. Older browsers have to load anew. */
    forgotten_seq: Generated<Seq>;
  };
  board_visit: {
    account_id: Id;
    board_id: Id;
    visited_at: Date;
    view: ColumnType<VisitedView, string, string>;
  };
  favorite: { account_id: Id; board_id: Id };
}
