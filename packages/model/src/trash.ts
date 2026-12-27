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

/** Has to be the name of the board, so that a mistaken id deletes nothing. */
export const boardEraseSchema = z.strictObject({ name: z.string() });
export type BoardErase = z.infer<typeof boardEraseSchema>;
