import type { LinkRight } from '@zukumi/model/service';
import { sql, type RawBuilder } from 'kysely';

const strongestFirst = sql`array['edit', 'comment', 'view']`;

/** Position of what a link allows within the limit of the organization. The strongest right is 1. */
export function linkRank(right: string, limit: string): RawBuilder<number> {
  return sql<number>`greatest(
    array_position(${strongestFirst}, ${sql.ref(right)}),
    array_position(${strongestFirst}, ${sql.ref(limit)})
  )`;
}

/** A link that allows more than the organization wants is lowered as long as the limit applies. */
export function linkRight(right: string, limit: string): RawBuilder<LinkRight> {
  return sql<LinkRight>`(${strongestFirst})[${linkRank(right, limit)}]`;
}
