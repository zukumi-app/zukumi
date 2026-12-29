import type { LinkRight } from '@zukumi/model/service';
import { sql, type RawBuilder } from 'kysely';

const strongestFirst = sql`array['edit', 'comment', 'view']`;

/**
 * Position of what a link allows now within the limit of the organization. The strongest right is 1.
 * The link goes by the name it has in the query.
 */
export function linkRank(link: string, limit: string, now: Date): RawBuilder<number> {
  const lowered = sql.ref(`${link}.view_only_from`);
  return sql<number>`greatest(
    case when ${lowered} <= ${now}::timestamptz then array_position(${strongestFirst}, 'view')
      else array_position(${strongestFirst}, ${sql.ref(`${link}.access_right`)}) end,
    array_position(${strongestFirst}, ${sql.ref(limit)})
  )`;
}

/** A link that allows more than the organization wants is lowered as long as the limit applies. */
export function linkRight(link: string, limit: string, now: Date): RawBuilder<LinkRight> {
  return sql<LinkRight>`(${strongestFirst})[${linkRank(link, limit, now)}]`;
}

/** When the link gives less by itself: either only viewing or nothing any more. */
export function nextLinkChange(link: string, now: Date): RawBuilder<Date> {
  const [lowered, end] = [sql.ref(`${link}.view_only_from`), sql.ref(`${link}.expires_at`)];
  return sql<Date>`case when ${lowered} > ${now}::timestamptz then ${lowered} else ${end} end`;
}
