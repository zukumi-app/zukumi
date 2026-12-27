import { z } from 'zod';

/** Keys pressed together. Letters and signs are named by what the keyboard produces. */
export const keyChordSchema = z.strictObject({
  key: z.string().min(1).max(12),
  /** The main modifier of the system: ⌘ on a Mac, otherwise Ctrl. */
  mod: z.boolean(),
  shift: z.boolean(),
  alt: z.boolean(),
});
export type KeyChord = z.infer<typeof keyChordSchema>;
