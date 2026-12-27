import { sql, type RawBuilder } from 'kysely';

/** A name in the order everybody sees, which is the same as in the browser. */
export function inNameOrder(column: string): RawBuilder<string> {
  return sql<string>`${sql.ref(column)} collate name_order`;
}
