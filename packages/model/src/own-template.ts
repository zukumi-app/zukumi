import { z } from 'zod';
import { idSchema, lineSchema } from './base.ts';
import { pageSchema } from './http.ts';
import { limits } from './limits.ts';
import { boardObjectSchema } from './objects.ts';

/** For whom somebody saves a template. */
export const templateAudienceSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('personal') }),
  z.strictObject({ type: z.literal('team'), team: idSchema }),
  z.strictObject({ type: z.literal('organization') }),
]);
export type TemplateAudience = z.infer<typeof templateAudienceSchema>;

export const templateSaveSchema = z.strictObject({
  board: idSchema,
  /** Only this frame with everything in it. `null` for the whole board. */
  frame: idSchema.nullable(),
  name: lineSchema(limits.templateNameCharacters).min(1),
  audience: templateAudienceSchema,
});
export type TemplateSave = z.infer<typeof templateSaveSchema>;

/** Saved from a board. Says nothing about who has made it. */
export const ownTemplateSchema = z.object({
  id: idSchema,
  name: z.string(),
  audience: z.discriminatedUnion('type', [
    z.object({ type: z.literal('personal') }),
    z.object({ type: z.literal('team'), name: z.string() }),
    z.object({ type: z.literal('organization') }),
  ]),
  mayDelete: z.boolean(),
  /** Some of them for a picture of the content, from bottom to top. */
  objects: z.array(boardObjectSchema).max(limits.previewObjects),
});
export type OwnTemplate = z.infer<typeof ownTemplateSchema>;

export const ownTemplatePageSchema = pageSchema(ownTemplateSchema);
