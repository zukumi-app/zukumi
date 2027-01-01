import type { Id, PersonColor, PersonRole } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { sql, type RawBuilder } from 'kysely';
import type { Database } from '../database/database.ts';

/** How long after the end of their link guests keep their name. */
export const guestRetentionMs = 30 * 24 * 60 * 60 * 1000;

/** Stands for people of whom nothing but the id is left. */
const colorOfTheForgotten: PersonColor = 'graphite';

/** Somebody who is here. Only the names of former guests and members can be missing. */
export interface NamedPerson extends PersonRef {
  readonly name: string;
  readonly label: 'guest' | null;
}

export interface KnownPerson {
  readonly ref: PersonRef;
  readonly role: PersonRole;
}

interface AccountRow {
  readonly id: Id;
  readonly name: string;
  readonly color: PersonColor;
  readonly picture: Id | null;
}

interface GuestRow {
  readonly id: Id;
  readonly name: string | null;
  readonly color: PersonColor;
  readonly linkEndsAt: Date;
}

/** The picture of the account in this column, unless the person prefers the figure. */
export function shownPicture(account: string): RawBuilder<Id | null> {
  return sql<Id | null>`(
    select shown.id from account_picture as shown
    where shown.account_id = ${sql.ref(account)} and not exists (
      select from preference
      where preference.account_id = shown.account_id
        and preference.data ->> 'showOwnPicture' = 'false'
    )
  )`;
}

/** Accounts and guests by id. Ids of nobody are missing in the answer. */
export async function knownPeople(
  database: Database,
  ids: readonly Id[],
  now: Date,
): Promise<Map<Id, KnownPerson>> {
  if (ids.length === 0) return new Map();
  const wanted = anyOf(ids);
  const accounts = await database
    .selectFrom('account')
    .select([
      ...(['id', 'display_name as name', 'color', 'role'] as const),
      shownPicture('account.id').as('picture'),
    ])
    .where('id', '=', wanted)
    .execute();
  const guests = await database
    .selectFrom('guest')
    .innerJoin('share_link as link', 'link.id', 'guest.link_id')
    .select(['guest.id', 'guest.name', 'guest.color', 'link.expires_at as linkEndsAt'])
    .where('guest.id', '=', wanted)
    .execute();
  const known = new Map<Id, KnownPerson>([
    ...accounts.map(
      ({ role, ...account }) => [account.id, { ref: accountRef(account), role }] as const,
    ),
    ...guests.map(
      (guest) => [guest.id, { ref: guestRef(guest, now), role: 'link_guest' }] as const,
    ),
  ]);
  const missing = ids.filter((id) => !known.has(id));
  for (const { id, kind } of await formerPeople(database, missing)) {
    known.set(
      id,
      kind === 'guest'
        ? { ref: formerGuestRef(id, colorOfTheForgotten), role: 'link_guest' }
        : { ref: formerMemberRef(id), role: 'member' },
    );
  }
  return known;
}

/** Those of the ids that belonged to people whose data is deleted. */
async function formerPeople(
  database: Database,
  ids: readonly Id[],
): Promise<{ id: Id; kind: 'member' | 'guest' }[]> {
  if (ids.length === 0) return [];
  return database
    .selectFrom('former_person')
    .select(['id', 'kind'])
    .where('id', '=', anyOf(ids))
    .execute();
}

/** As one value, because there is a limit to their number. */
export function anyOf(ids: readonly Id[]): RawBuilder<Id> {
  return sql<Id>`any(${ids}::uuid[])`;
}

export function formerMemberRef(id: Id): PersonRef {
  return { id, name: null, color: colorOfTheForgotten, label: 'former_member' };
}

export function accountRef({ id, name, color, picture }: AccountRow): NamedPerson {
  return { id, name, color, label: null, ...(picture !== null && { picture }) };
}

function guestRef({ id, name, color, linkEndsAt }: GuestRow, now: Date): PersonRef {
  const isForgotten = name === null || linkEndsAt.getTime() + guestRetentionMs <= now.getTime();
  return isForgotten ? formerGuestRef(id, color) : { id, name, color, label: 'guest' };
}

function formerGuestRef(id: Id, color: PersonColor): PersonRef {
  return { id, name: null, color, label: 'former_guest' };
}
