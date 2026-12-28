import type { BoardObject, Id, Seq } from '@zukumi/model';
import type { VersionKind } from '@zukumi/model/service';
import type { ColumnType } from 'kysely';

export interface HistoryTables {
  board_version: {
    id: Id;
    board_id: Id;
    seq: Seq;
    kind: VersionKind;
    name: string | null;
    created_at: Date;
    /** Account or guest, also after the person is deleted. `null` for automatic versions. */
    created_by: Id | null;
    /** Without the editing state of the texts. */
    objects: ColumnType<BoardObject[], string, never>;
  };
}
