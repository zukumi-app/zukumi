import { z } from 'zod';
import { idSchema, languageSchema, lineSchema } from './base.ts';
import { limits } from './limits.ts';
import { boardObjectSchema } from './objects.ts';
import { exportRightSchema } from './rights.ts';
import { placeChoiceSchema } from './workspace-management.ts';
import { authorDisplaySchema, boardViewSchema, visitedViewSchema } from './http.ts';

export const demoSignInSchema = z.strictObject({
  person: z.string().min(1).max(100),
  returnTo: z.string().max(2_000).exactOptional(),
});

export type DemoSignIn = z.infer<typeof demoSignInSchema>;

// Boards

const boardNameSchema = lineSchema(limits.boardNameCharacters).min(1);

const boardBasics = { name: boardNameSchema, language: languageSchema };

export const boardCreateSchema = z.strictObject({
  ...boardBasics,
  /** Without one, the board is personal. */
  place: placeChoiceSchema.exactOptional(),
});

export type BoardCreate = z.infer<typeof boardCreateSchema>;

/** What the copy contains besides the objects. */
export const boardCopySchema = z.strictObject({
  name: boardNameSchema,
  withVoteResults: z.boolean(),
  /** Copies what the board was then. Without one, what it is now. */
  version: idSchema.exactOptional(),
});

export type BoardCopy = z.infer<typeof boardCopySchema>;

/** Which boards of a list are shown: `own` and `shared` are personal ones, of the reader and of others. */
export const boardFilterSchema = z.enum(['all', 'favorites', 'own', 'shared']);

export type BoardFilter = z.infer<typeof boardFilterSchema>;

export const boardOrderSchema = z.enum(['name', 'visited']);

export type BoardOrder = z.infer<typeof boardOrderSchema>;

export const boardPatchSchema = z
  .strictObject({
    ...boardBasics,
    authorDisplay: authorDisplaySchema,
    exportRight: exportRightSchema,
    allowsAssigning: z.boolean(),
    recordsChanges: z.boolean(),
    /** Where the board opens for people who have not been there yet. `null` removes it. */
    startView: boardViewSchema.nullable(),
  })
  .exactPartial();

export type BoardPatch = z.infer<typeof boardPatchSchema>;

export const boardVisitSchema = z.strictObject({ view: visitedViewSchema });

export type BoardVisit = z.infer<typeof boardVisitSchema>;

export const storedImageSchema = z.object({
  id: idSchema,
  width: z.int().positive(),
  height: z.int().positive(),
});

export type StoredImage = z.infer<typeof storedImageSchema>;

export const boardPreviewSchema = z.object({
  objects: z.array(boardObjectSchema).max(limits.previewObjects),
});

export type BoardPreview = z.infer<typeof boardPreviewSchema>;
