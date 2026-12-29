import type { Id } from '@zukumi/model';
import type { ImageType } from '../media/image-cleaner.ts';

export interface AccountPictureTables {
  /** One for an account at most, as its provider has given it. */
  account_picture: { id: Id; account_id: Id; type: ImageType; bytes: number; sha256: Buffer };
}
