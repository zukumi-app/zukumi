import { z } from 'zod';
import { idSchema } from './base.ts';
import { personColors } from './colors.ts';

export const personRefSchema = z.object({
  id: idSchema,
  /** `null` once the name of a former guest or member is no longer kept. */
  name: z.string().nullable(),
  color: z.enum(personColors),
  /** Shown in the language of the reader. */
  label: z.enum(['guest', 'former_guest', 'former_member']).nullable(),
});
export type PersonRef = z.infer<typeof personRefSchema>;
