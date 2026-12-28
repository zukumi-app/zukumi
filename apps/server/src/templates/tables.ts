import type { BoardObject, Id } from '@zukumi/model';
import type { AgendaStep } from '@zukumi/model/service';
import type { ColumnType } from 'kysely';
import type { ImageType } from '../media/image-cleaner.ts';

export interface TemplateTables {
  template: {
    id: Id;
    organization_id: Id;
    /** For this person only. */
    owner_id: Id | null;
    team_id: Id | null;
    /** Refers to no table, because templates for others stay when the person goes. */
    created_by: Id;
    /** Recognises a repeated request. The keeper removes it after a day. */
    creation_key: Id | null;
    created_at: Date;
    name: string;
    objects: ColumnType<BoardObject[], string, never>;
    preview: ColumnType<BoardObject[], string, never>;
    steps: ColumnType<AgendaStep[], string, never>;
    /** Whether objects could be assigned to people on the board it comes from. */
    allows_assigning: ColumnType<boolean, boolean | undefined, never>;
    /** Whether a note among them kept back who has written it. In a template, no note has an author. */
    has_anonymous: ColumnType<boolean, boolean | undefined, never>;
  };
  template_media: {
    id: Id;
    template_id: Id;
    type: ImageType;
    width: number;
    height: number;
    bytes: number;
    /** Together with the template it is the key in the store. */
    sha256: Buffer;
  };
}
