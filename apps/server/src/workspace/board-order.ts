import { idSchema } from '@zukumi/model';
import { sql, type RawBuilder, type SqlBool } from 'kysely';
import { z } from 'zod';
import { inNameOrder } from '../database/name-order.ts';

/** The database takes no control characters, and no name contains one. */
export const namePositionSchema = z.object({ name: z.string().regex(/^\P{Cc}*$/u), id: idSchema });

export const visitPositionSchema = z.object({
  visitedAt: z.iso
    .datetime()
    .transform((time) => new Date(time))
    .nullable(),
  id: idSchema,
});

export const byName = inNameOrder('board.name');

export function isBehindName(
  position: z.infer<typeof namePositionSchema> | null,
): RawBuilder<SqlBool> {
  if (position === null) return sql<SqlBool>`true`;
  return sql<SqlBool>`(${byName}, board.id) > (${position.name}, ${position.id}::uuid)`;
}

/** Boards without a visit are at the end. */
export function isBehindVisit(
  position: z.infer<typeof visitPositionSchema> | null,
): RawBuilder<SqlBool> {
  if (position === null) return sql<SqlBool>`true`;
  const { visitedAt, id } = position;
  if (visitedAt === null) {
    return sql<SqlBool>`(visit.visited_at is null and board.id > ${id}::uuid)`;
  }
  return sql<SqlBool>`(
    visit.visited_at < ${visitedAt}
    or (visit.visited_at = ${visitedAt} and board.id > ${id}::uuid)
    or visit.visited_at is null
  )`;
}
