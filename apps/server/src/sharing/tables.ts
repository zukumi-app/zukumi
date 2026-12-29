import type { Id, PersonColor } from '@zukumi/model';
import type { LinkRight, StoredPreferences, VisitedView } from '@zukumi/model/service';
import type { ColumnType } from 'kysely';

export interface SharingTables {
  share_link: {
    id: Id;
    board_id: Id;
    /** SHA-256 of the secret. The secret itself is not stored. */
    token_hash: Buffer;
    access_right: LinkRight;
    created_by: Id;
    created_at: Date;
    expires_at: Date;
    /** From then on the link only allows viewing. */
    view_only_from: ColumnType<Date | null, Date | null | undefined, Date | null>;
    /** Then the link lapses. `null` as soon as somebody has used it. */
    unused_until: ColumnType<Date | null, Date | null | undefined, Date | null>;
    /** Ends the access of everybody who came through the link. */
    revoked_at: ColumnType<Date | null, never, Date>;
    /** The link admits nobody new. */
    replaced_at: ColumnType<Date | null, never, Date>;
  };
  /** Accounts that have opened a link. */
  share_link_use: { link_id: Id; account_id: Id; used_at: Date };
  /** Somebody without an account. Belongs to one link and has access through nothing else. */
  guest: {
    id: Id;
    link_id: Id;
    /** `null` as soon as the name is deleted. */
    name: string | null;
    color: PersonColor;
    preferences: ColumnType<StoredPreferences, string, string>;
    /** Choices that only the guest may know, encrypted. `null` until the first change. */
    sealed: ColumnType<Buffer | null, Buffer | undefined, Buffer>;
    /** Last view of the board, like the visits of an account. */
    view: ColumnType<VisitedView | null, never, string>;
    created_at: Date;
    seen_at: Date;
    removed_at: ColumnType<Date | null, never, Date>;
  };
}
