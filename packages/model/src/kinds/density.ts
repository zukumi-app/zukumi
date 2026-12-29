import { z } from 'zod';

/** How large the texts of an object are, and how much room they have. */
export const densitySchema = z.enum(['compact', 'regular']);
export type Density = z.infer<typeof densitySchema>;

/** Objects that say nothing about it are compact. */
export const silentDensity = { density: 'compact' } as const;
/** For reading: tabs of an older version do not expect it. */
export const storedDensity = { density: densitySchema.default(silentDensity.density) };
