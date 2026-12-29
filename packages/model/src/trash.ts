import { z } from 'zod';
import { idSchema } from './base.ts';
import { pageSchema } from './http.ts';
import { placeSchema } from './workspace.ts';

export const trashedBoardSchema = z.object({
  id: idSchema,
  name: z.string(),
  place: placeSchema,
  trashedAt: z.iso.datetime(),
  /** From then on the board is deleted for good, if nobody restores it. */
  deletionAt: z.iso.datetime(),
  /** Somebody has ordered the deletion. Nothing can bring the board back. */
  isErasing: z.boolean(),
});
export type TrashedBoard = z.infer<typeof trashedBoardSchema>;

export const trashPageSchema = pageSchema(trashedBoardSchema);

/** What the person has confirmed, so that neither a mistaken id nor an old list deletes anything. */
export const boardEraseSchema = z.strictObject({
  name: z.string(),
  /** Missing in tabs that were opened before it was needed. The server refuses them. */
  trashedAt: z.iso.datetime().exactOptional(),
});
export type BoardErase = z.infer<typeof boardEraseSchema>;
