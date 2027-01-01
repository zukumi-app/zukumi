import { z } from 'zod';
import { idSchema, lineSchema, seqSchema } from './base.ts';
import { pageSchema, personRefSchema } from './http.ts';
import { limits } from './limits.ts';
import { boardObjectSchema } from './objects.ts';

/** `before_restore`: what the board was right before somebody brought back an older version. */
export const versionKindSchema = z.enum(['automatic', 'named', 'before_restore']);
export type VersionKind = z.infer<typeof versionKindSchema>;

export const boardVersionSchema = z.object({
  id: idSchema,
  at: z.iso.datetime(),
  kind: versionKindSchema,
  /** Only named versions have one. */
  name: z.string().nullable(),
  /** `null` if the server has made it by itself, or if the person no longer exists. */
  by: personRefSchema.nullable(),
});
export type BoardVersion = z.infer<typeof boardVersionSchema>;

export const versionPageSchema = pageSchema(boardVersionSchema);

export const versionNameSchema = z.strictObject({
  name: lineSchema(limits.versionNameCharacters).min(1),
});
export type VersionName = z.infer<typeof versionNameSchema>;

/** Without a name, it is a safeguard before a great change. It disappears after some time. */
export const versionCreateSchema = z.strictObject({
  name: versionNameSchema.shape.name.nullable(),
});
export type VersionCreate = z.infer<typeof versionCreateSchema>;

/** For looking at it. What is hidden right now is left out, for everybody. */
export const versionContentsSchema = z.object({
  version: boardVersionSchema,
  objects: z.array(boardObjectSchema),
});
export type VersionContents = z.infer<typeof versionContentsSchema>;

export const versionRestoreSchema = z
  .strictObject({
    /** Only if nobody has changed the board after this number. */
    ifUnchangedSince: seqSchema.exactOptional(),
  })
  .nullish();
export type VersionRestore = z.infer<typeof versionRestoreSchema>;

export const restoredVersionSchema = z.object({
  /** The version to go back to. `null` if the board was the same already. */
  before: idSchema.nullable(),
  /** Number of the board afterwards. Missing in answers of servers that cannot compare it yet. */
  seq: seqSchema.exactOptional(),
  /** Pictures of the version are only part of something hidden now. Only for people who may see it. */
  lacksPictures: z.literal(true).exactOptional(),
});
export type RestoredVersion = z.infer<typeof restoredVersionSchema>;

/** Objects that were deleted together. Whoever may edit can bring them back by their ids. */
export const deletedStepSchema = z.object({
  seq: seqSchema,
  at: z.iso.datetime(),
  ids: z.array(idSchema).min(1),
  /** Of the ids, which can be too many to send them back. */
  fingerprint: z.string().exactOptional(),
  /** Some of them for a preview, from bottom to top. */
  objects: z.array(boardObjectSchema).max(limits.previewObjects),
});
export type DeletedStep = z.infer<typeof deletedStepSchema>;

/** So many days deleted objects stay, unless the organization shortens it. */
const usualDeletedObjectDays = 30;

export const deletedPageSchema = pageSchema(deletedStepSchema).extend({
  /** How many days deleted objects can come back. */
  keptDays: z.int().min(1).default(usualDeletedObjectDays),
});
export type DeletedPage = z.infer<typeof deletedPageSchema>;

/**
 * With what the person has seen, because a step can grow once something hidden is shown again. The
 * server refuses whoever does not say it, such as a tab that was opened before it was needed.
 */
export const deletedEraseSchema = z.strictObject({
  steps: z.array(seqSchema).min(1).max(limits.itemsPerPage),
  /** One for each step, in their order. */
  fingerprints: z.array(z.string()).max(limits.itemsPerPage).exactOptional(),
});
export type DeletedErase = z.infer<typeof deletedEraseSchema>;
