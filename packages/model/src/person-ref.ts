import { z } from 'zod';
import { idSchema } from './base.ts';
import { personColors } from './colors.ts';

export const personRefSchema = z.object({
  id: idSchema,
  /** `null` once the name of a former guest or member is no longer kept. */
  name: z.string().nullable(),
  color: z.enum(personColors),
  /** Id of their picture. Missing if there is none or the person prefers the figure. */
  picture: idSchema.exactOptional(),
  /** Shown in the language of the reader. */
  label: z.enum(['guest', 'former_guest', 'former_member']).nullable(),
});
export type PersonRef = z.infer<typeof personRefSchema>;
