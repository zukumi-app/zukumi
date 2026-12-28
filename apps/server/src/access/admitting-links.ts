import type { Id } from '@zukumi/model';
import type { Expression, ExpressionBuilder, SqlBool } from 'kysely';
import type { Tables } from '../database/database.ts';

/** Condition for links that give the person access right now. */
export function isAdmitting(
  builder: ExpressionBuilder<Tables, 'share_link'>,
  person: Expression<Id>,
  now: Date,
): Expression<SqlBool> {
  return builder.and([
    builder('share_link.revoked_at', 'is', null),
    builder('share_link.expires_at', '>', now),
    builder.or([
      builder(
        'share_link.id',
        'in',
        builder
          .selectFrom('share_link_use')
          .select('share_link_use.link_id')
          .where('share_link_use.account_id', '=', person),
      ),
      builder(
        'share_link.id',
        'in',
        builder
          .selectFrom('guest')
          .innerJoin('share_link as own', 'own.id', 'guest.link_id')
          .innerJoin('board as place', 'place.id', 'own.board_id')
          .innerJoin('organization', 'organization.id', 'place.organization_id')
          .select('guest.link_id')
          .where('guest.id', '=', person)
          .where('guest.removed_at', 'is', null)
          .where('organization.allows_guests', '=', true),
      ),
    ]),
  ]);
}
