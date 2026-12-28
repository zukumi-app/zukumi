import type { Id } from '@zukumi/model';
import { sql, type RawBuilder, type SqlBool } from 'kysely';

export interface Moment {
  readonly at: Date;
  readonly id: Id;
}

/**
 * Condition for the next page of a list with the newest first, by id where the times are the same.
 * Without a position, it is the first page. The columns are given with their table.
 */
export function isBehind(
  position: Moment | null,
  atColumn: string,
  idColumn: string,
): RawBuilder<SqlBool> {
  if (position === null) return sql<SqlBool>`true`;
  const [at, id] = [sql.ref(atColumn), sql.ref(idColumn)];
  return sql<SqlBool>`(
    ${at} < ${position.at} or (${at} = ${position.at} and ${id} > ${position.id})
  )`;
}
