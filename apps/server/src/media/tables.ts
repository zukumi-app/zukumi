import type { Id } from '@zukumi/model';
import type { Generated } from 'kysely';
import type { ImageType } from './image-cleaner.ts';

export interface MediaTables {
  media: {
    /** Chosen by the browser, so that it can repeat an upload. */
    id: Id;
    board_id: Id;
    type: ImageType;
    width: number;
    height: number;
    bytes: number;
    /** Of the cleaned picture. Together with the board it is the key in the store. */
    sha256: Buffer;
    created_at: Date;
    /** Since when the daily run has found it nowhere, or `null`. */
    unused_since: Generated<Date | null>;
  };
}
