import { z } from 'zod';

/** Where a text stands in the area it has. */
export const alignSchema = z.enum(['start', 'center', 'end']);
export const verticalAlignSchema = z.enum(['top', 'middle', 'bottom']);
