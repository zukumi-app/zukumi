import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { personColumns } from '../src/keeper/person-columns.ts';
import { asApplication } from './database.ts';
import { asKeeper, createFiles, demoBoard } from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

export const secret = 'Quittengelee im Keller';
export const person = accountOf('aylin');
export const host = accountOf('mira');
const guest = randomUUID();
/** Columns that never contain the id of an account. */
const columnsWithoutAccount = [
  'account_picture.id',
  'account_picture.sha256',
  'guest.id',
  'guest.sealed',
  'outgoing_mail.notification_id',
  'preference.sealed',
  'provider_grant.sealed_token',
  'provider_grant.session_hash',
  'session.guest_id',
  'session.token_hash',
];
export const columnsToErase = Object.entries(personColumns)
  .filter(([name, fate]) => fate === 'erase' && !columnsWithoutAccount.includes(name))
  .map(([name]) => name);
export let owner: Database;
export let application: Database;
export let keeper: Database;
export let place: Awaited<ReturnType<typeof createFiles>>;
export let personalBoard: Id;
export let sharedBoard: Id;

export async function addPersonalBoard(): Promise<Id> {
  const id = randomUUID();
  await sql`
    insert into board
      (id, organization_id, owner_id, created_by, creation_key, name, language, epoch)
    select ${id}::uuid, organization_id, ${person}::uuid, ${person}::uuid, gen_random_uuid(),
      ${secret}, 'en', gen_random_uuid()
    from board where id = ${demoBoard}::uuid
  `.execute(owner);
  return id;
}

/** The first ones own it together. */
export async function addTeam(owners: readonly Id[]): Promise<Id> {
  const team = randomUUID();
  await sql`
    insert into team (id, organization_id, name, color, sign, created_at)
    select ${team}::uuid, organization_id, 'Workshop', 'berry', 'leaf', now()
    from board where id = ${demoBoard}::uuid
  `.execute(owner);
  await sql`
    insert into team_member (team_id, account_id, role)
    select ${team}::uuid, account, 'owner' from unnest(${owners}::uuid[]) as account
  `.execute(owner);
  return team;
}

async function fillAccount(): Promise<void> {
  await sql`
    update account set email = 'aylin@example.org', subject = 'subject-of-aylin'
    where id = ${person}
  `.execute(owner);
  await sql`
    insert into account_picture (id, account_id, type, bytes, sha256)
    values (gen_random_uuid(), ${person}, 'image/webp', 1, '\\x04')
  `.execute(owner);
  await sql`
    insert into session (token_hash, account_id, created_at, expires_at)
    values ('\\x01', ${person}, now(), now() + interval '1 day')
  `.execute(owner);
  await sql`
    insert into provider_grant (session_hash, sealed_token, next_check_at)
    values ('\\x01', '\\x03', now())
  `.execute(owner);
  await sql`
    insert into preference (account_id, data, updated_at) values (${person}, '{}', now())
    on conflict do nothing
  `.execute(owner);
  await sql`
    insert into favorite (board_id, account_id) values (${sharedBoard}, ${person})
  `.execute(owner);
  await sql`
    insert into board_access (board_id, account_id, access_right)
    values (${sharedBoard}, ${person}, 'edit')
    on conflict do nothing
  `.execute(owner);
  await sql`
    insert into board_visit (board_id, account_id, visited_at, view)
    values (${sharedBoard}, ${person}, now(), '{}')
    on conflict do nothing
  `.execute(owner);
}

async function fillSharing(): Promise<void> {
  const link = randomUUID();
  await sql`
    insert into share_link (id, board_id, token_hash, access_right, created_by, created_at, expires_at)
    values (${link}, ${sharedBoard}, '\\x02', 'edit', ${person}, now(), now() + interval '7 days')
  `.execute(owner);
  await sql`
    insert into share_link_use (link_id, account_id, used_at) values (${link}, ${person}, now())
  `.execute(owner);
  await sql`
    insert into guest (id, link_id, name, color, preferences, created_at, seen_at)
    values (${guest}, ${link}, 'Robin', 'blue', '{}', now(), now())
  `.execute(owner);
}

async function fillWorkshop(): Promise<void> {
  await sql`
    insert into workshop (board_id, moderator_id, moderator_seen_at)
    values (${sharedBoard}, ${person}, now())
    on conflict (board_id) do update set moderator_id = ${person}
  `.execute(owner);
  await sql`
    insert into board_facilitator (board_id, person_id) values (${sharedBoard}, ${person})
  `.execute(owner);
  await sql`
    insert into presenter_note (board_id, frame_id, person_id, text)
    values (${sharedBoard}, gen_random_uuid(), ${person}, ${secret})
  `.execute(owner);
}

async function fillTalk(): Promise<void> {
  const thread = randomUUID();
  await sql`
    insert into comment_thread (id, board_id, place, created_at, version)
    values (${thread}, ${sharedBoard}, '{"x":0,"y":0}', now(), 1)
  `.execute(owner);
  await sql`
    insert into comment (id, thread_id, author_id, body, created_at)
    values (gen_random_uuid(), ${thread}, ${person}, '[{"type":"text","text":"Agreed"}]', now())
  `.execute(owner);
  await sql`
    insert into comment_read (person_id, thread_id, read_until) values (${person}, ${thread}, now())
  `.execute(owner);
  await sql`
    insert into notification (id, person_id, kind, board_id, thread_id, created_at)
    values (gen_random_uuid(), ${person}, 'reply', ${sharedBoard}, ${thread}, now())
  `.execute(owner);
  await sql`
    insert into outgoing_mail (id, notification_id, created_at, next_attempt_at)
    select gen_random_uuid(), id, now(), now() from notification where person_id = ${person}
  `.execute(owner);
  await sql`
    insert into sent_mail (mail_id, person_id, board_id, sent_at)
    values (gen_random_uuid(), ${person}, ${sharedBoard}, now())
  `.execute(owner);
}

async function fillTemplates(): Promise<void> {
  for (const isPersonal of [true, false]) {
    await sql`
      insert into template (
        id, organization_id, owner_id, created_by, creation_key, created_at, name, objects, preview, steps
      )
      select gen_random_uuid(), organization_id, ${isPersonal ? person : null}::uuid, ${person},
        gen_random_uuid(), now(), ${isPersonal ? secret : 'For all'}, '[]', '[]', '[]'
      from account where id = ${person}
    `.execute(owner);
  }
}

async function fillTeams(): Promise<void> {
  const team = await addTeam([person, host]);
  const project = randomUUID();
  await sql`insert into project (id, team_id, name) values (${project}, ${team}, 'Plans')`.execute(
    owner,
  );
  await sql`
    insert into project_access (project_id, account_id, access_right)
    values (${project}, ${person}, 'edit')
  `.execute(owner);
}

async function fillRequests(): Promise<void> {
  await sql`
    insert into admin_visit (board_id, account_id, reason, until)
    values (${sharedBoard}, ${person}, 'security', now())
  `.execute(owner);
  await sql`
    insert into access_request (id, account_id, asked_for, day, board_id, asked_at)
    values (gen_random_uuid(), ${person}, ${sharedBoard}, now()::date, ${sharedBoard}, now())
  `.execute(owner);
  await sql`
    insert into invitation_count (account_id, counted_from, invitations, not_found)
    values (${person}, now(), 1, 0)
  `.execute(owner);
}

async function fillVotes(): Promise<void> {
  const vote = randomUUID();
  await sql`
    insert into vote (id, board_id, question, per_person, per_object, guests_may_vote, started_at)
    values (${vote}, ${sharedBoard}, 'Which one?', 3, 1, true, now())
  `.execute(owner);
  await sql`
    insert into vote_choice (vote_id, person_id, object_id, votes)
    values (${vote}, ${person}, gen_random_uuid(), 1)
  `.execute(owner);
  await sql`
    insert into vote_done (vote_id, person_id) values (${vote}, ${person})
  `.execute(owner);
}

/** One row for each place where the person can appear on a board of somebody else. */
async function fillEveryTable(): Promise<void> {
  await fillAccount();
  await fillSharing();
  await fillWorkshop();
  await fillTalk();
  await fillTemplates();
  await fillTeams();
  await fillRequests();
  await fillVotes();
}

/** The clock of the database may differ a little. */
export function aMinuteAgo(): Date {
  return new Date(Date.now() - 60_000);
}

export async function order(deletionAt: Date | null, account = person): Promise<void> {
  await application
    .updateTable('account')
    .set({ blocked_at: new Date(), deletion_at: deletionAt })
    .where('id', '=', account)
    .execute();
}

export async function addPicture(board: Id): Promise<string> {
  const path = join(place.directory, board, 'ab12');
  await mkdir(join(place.directory, board));
  await writeFile(path, 'picture');
  return path;
}

export async function columnsNaming(account: Id): Promise<string[]> {
  const found: string[] = [];
  for (const name of columnsToErase) {
    const [table = '', column = ''] = name.split('.');
    const { rows } = await sql`
      select from ${sql.table(table)} where ${sql.ref(column)} = ${account} limit 1
    `.execute(owner);
    if (rows.length > 0) found.push(name);
  }
  return found;
}

export async function exists(table: 'account' | 'board', id: Id): Promise<boolean> {
  const row = await owner.selectFrom(table).select('id').where('id', '=', id).executeTakeFirst();
  return row !== undefined;
}

/** Has to be called at the top of every file with tests. */
export function prepareTests(): void {
  beforeEach(async () => {
    place = await createFiles();
    const databaseUrl = await createDemoDatabase();
    owner = connect(databaseUrl);
    application = connect(asApplication(databaseUrl));
    keeper = connect(asKeeper(databaseUrl));
    sharedBoard = demoBoard;
    personalBoard = await addPersonalBoard();
    await fillEveryTable();
  });

  afterEach(async () => {
    await Promise.all([owner, application, keeper].map((database) => database.destroy()));
    await place.remove();
  });
}
