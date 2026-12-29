import { z } from 'zod';
import type { Id } from './base.ts';
import { boardObjectSchema } from './objects.ts';

/** Objects that were left out, because they are not valid. The server still has them as they are. */
export interface Unreadable {
  readonly unreadable?: readonly Id[];
}

/**
 * Reads an answer with a list of objects. One that is not valid must not keep the others away, so it is
 * left out and named. `null` if anything else is wrong.
 */
export function readObjects<T extends object>(
  schema: z.ZodType<T>,
  value: unknown,
): (T & Unreadable) | null {
  const whole = schema.safeParse(value);
  if (whole.success) return whole.data;
  if (typeof value !== 'object' || value === null || !('objects' in value)) return null;
  if (!Array.isArray(value.objects)) return null;
  const given: readonly unknown[] = value.objects;
  const { objects = [], others = [] } = Object.groupBy(given, (object) =>
    boardObjectSchema.safeParse(object).success ? 'objects' : 'others',
  );
  if (others.length === 0) return null;
  const rest = schema.safeParse({ ...value, objects });
  return rest.success ? { ...rest.data, unreadable: others.map(unreadableId) } : null;
}

/** The same as a schema, for answers that are read by one. */
export function tolerant<T extends object>(schema: z.ZodType<T>): z.ZodType<T & Unreadable> {
  return z.unknown().transform((value, context) => {
    const read = readObjects(schema, value);
    if (read !== null) return read;
    context.addIssue({ code: 'custom', message: 'Not only the objects are damaged' });
    return z.NEVER;
  });
}

/** An object without an id counts all the same. */
export function unreadableId(object: unknown): Id {
  const hasId = typeof object === 'object' && object !== null && 'id' in object;
  return hasId && typeof object.id === 'string' ? object.id : '';
}
