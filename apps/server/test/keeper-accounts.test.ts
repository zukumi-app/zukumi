import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { migrations } from '../src/database/migrations.ts';
import { migrate } from '../src/database/migrator.ts';
import { loadBoard } from '../src/document/document-store.ts';
import { eraseDueAccounts } from '../src/keeper/erase-account.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { personColumns } from '../src/keeper/person-columns.ts';
import { asApplication, createDatabase } from './database.ts';
import {
  addNote,
  asKeeper,
  countRows,
  createFiles,
  demoBoard,
  tablesWith,
  takeSnapshot,
} from './support/keeper.ts';
import { accountOf, createDemoDatabase } from './support/server.ts';

const secret = 'Quittengelee im Keller';
const person = accountOf('aylin');
const host = accountOf('mira');
const guest = randomUUID();
/** Columns of guests and sessions that never contain the id of an account. */
const columnsWithoutAccount = ['guest.id', 'session.guest_id', 'session.token_hash'];
const columnsToErase = Object.entries(personColumns)
  .filter(([name, fate]) => fate === 'erase' && !columnsWithoutAccount.includes(name))
  .map(([name]) => name);

let owner: Database;
let application: Database;
let keeper: Database;
let place: Awaited<ReturnType<typeof createFiles>>;
let personalBoard: Id;
let sharedBoard: Id;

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

async function addPersonalBoard(): Promise<Id> {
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
async function addTeam(owners: readonly Id[]): Promise<Id> {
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

/** What moving the board there does. */
async function moveToTeam(board: Id, team: Id): Promise<void> {
  await sql`
    update board set owner_id = null, team_id = ${team}, member_default = 'edit'
    where id = ${board}::uuid
  `.execute(owner);
}

/** One row for each place where the person can appear on a board of somebody else. */
async function fillEveryTable(): Promise<void> {
  const link = randomUUID();
  await sql`
    update account set email = 'aylin@example.org', subject = 'subject-of-aylin'
    where id = ${person}
  `.execute(owner);
  await sql`
    insert into session (token_hash, account_id, created_at, expires_at)
    values ('\\x01', ${person}, now(), now() + interval '1 day')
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
  const team = await addTeam([person, host]);
  const project = randomUUID();
  await sql`insert into project (id, team_id, name) values (${project}, ${team}, 'Plans')`.execute(
    owner,
  );
  await sql`
    insert into project_access (project_id, account_id, access_right)
    values (${project}, ${person}, 'edit')
  `.execute(owner);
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

/** The clock of the database may differ a little. */
function aMinuteAgo(): Date {
  return new Date(Date.now() - 60_000);
}

async function order(deletionAt: Date | null, account = person): Promise<void> {
  await application
    .updateTable('account')
    .set({ blocked_at: new Date(), deletion_at: deletionAt })
    .where('id', '=', account)
    .execute();
}

async function addPicture(board: Id): Promise<string> {
  const path = join(place.directory, board, 'ab12');
  await mkdir(join(place.directory, board));
  await writeFile(path, 'picture');
  return path;
}

async function columnsNaming(account: Id): Promise<string[]> {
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

async function waitingForLock(): Promise<number> {
  const { rows } = await sql`
    select from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'
  `.execute(owner);
  return rows.length;
}

async function exists(table: 'account' | 'board', id: Id): Promise<boolean> {
  const row = await owner.selectFrom(table).select('id').where('id', '=', id).executeTakeFirst();
  return row !== undefined;
}

it('VWC-04 AK1: with an account whose time has come should leave nothing but its id', async () => {
  expect(await columnsNaming(person)).toEqual(columnsToErase);
  await order(aMinuteAgo());

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result).toEqual({ erased: 1, failures: [] });
  expect(await columnsNaming(person)).toEqual([]);
  for (const text of ['Aylin Torun', 'aylin@example.org', 'subject-of-aylin', secret]) {
    expect(await tablesWith(owner, text)).toEqual([]);
  }
});

it('VWC-04 AK1: with an account deleted should tell that a member was there', async () => {
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());

  const former = await owner.selectFrom('former_person').selectAll().execute();
  expect(former).toEqual([{ id: person, kind: 'member' }]);
});

it('VWC-04 AK1: with personal boards should delete them with their pictures', async () => {
  const picture = await addPicture(personalBoard);
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());
  await executeNextOrder(keeper, place.files, new Date());

  expect(await exists('board', personalBoard)).toBe(false);
  expect(existsSync(picture)).toBe(false);
});

it('VWC-04 AK1: with boards of others should keep contents, authors and pictures', async () => {
  const note = await addNote(owner, sharedBoard, 'Still needed');
  await sql`
    insert into note_reaction (board_id, object_id, person_id, emoji)
    values (${sharedBoard}, ${note.id}, ${person}, 'heart')
  `.execute(owner);
  const picture = await addPicture(sharedBoard);
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());

  const board = await loadBoard(owner, sharedBoard);
  expect(board?.state.objects.has(note.id)).toBe(true);
  expect(await tablesWith(owner, person)).toEqual(
    expect.arrayContaining(['comment', 'note_reaction']),
  );
  expect(existsSync(picture)).toBe(true);
});

it('VWC-04 AK4: with a personal board handed over should keep it', async () => {
  const picture = await addPicture(personalBoard);
  await sql`update board set owner_id = ${host} where id = ${personalBoard}`.execute(owner);
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());
  await executeNextOrder(keeper, place.files, new Date());

  expect(await exists('board', personalBoard)).toBe(true);
  expect(existsSync(picture)).toBe(true);
});

it('VWC-04 AK1: with a link on the board of somebody else should keep it and its guests', async () => {
  const links = await owner.selectFrom('share_link').selectAll().orderBy('id').execute();
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());

  expect(links.map(({ created_by }) => created_by)).toContain(person);
  expect(await owner.selectFrom('share_link').selectAll().orderBy('id').execute()).toEqual(links);
  expect(await countRows(owner, 'guest')).toBe(1);
});

it('VWC-04 AK1, ZUG-09 AK2: with a board created for a team should keep all of it for the team', async () => {
  const board = await addPersonalBoard();
  await moveToTeam(board, await addTeam([person, host]));
  await takeSnapshot(owner, demoBoard);
  await sql`
    insert into board_snapshot (board_id, seq, objects, created_at)
    select ${board}::uuid, seq, objects, created_at from board_snapshot where board_id = ${demoBoard}
  `.execute(owner);
  const picture = await addPicture(board);
  const before = await loadBoard(owner, board);
  await order(aMinuteAgo());

  const result = await eraseDueAccounts(keeper, new Date());
  await executeNextOrder(keeper, place.files, new Date());

  const stored = await owner
    .selectFrom('board')
    .select(['owner_id', 'created_by'])
    .where('id', '=', board)
    .executeTakeFirst();
  expect(result).toEqual({ erased: 1, failures: [] });
  expect(stored).toEqual({ owner_id: null, created_by: person });
  expect(before?.state.objects.size).toBeGreaterThan(0);
  expect(await loadBoard(owner, board)).toEqual(before);
  expect(existsSync(picture)).toBe(true);
});

it('VWC-04 AK1, ZUG-09 AK2: with one board moved to a team should delete only the personal one', async () => {
  const moved = await addPersonalBoard();
  await moveToTeam(moved, await addTeam([person, host]));
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());

  expect(await exists('board', moved)).toBe(true);
  expect(await exists('board', personalBoard)).toBe(false);
});

it('VWC-04 AK1: with the other owner leaving the team at the same moment should refuse', async () => {
  const team = await addTeam([person, accountOf('jonas')]);
  await order(aMinuteAgo());

  const { running } = await application.transaction().execute(async (leaving) => {
    await sql`select from team where id = ${team} for no key update`.execute(leaving);
    await sql`
      delete from team_member where team_id = ${team} and account_id = ${accountOf('jonas')}
    `.execute(leaving);
    const deletion = eraseDueAccounts(keeper, new Date());
    await expect.poll(waitingForLock).toBe(1);
    return { running: deletion };
  });

  expect(await running).toMatchObject({ erased: 0, failures: [{ code: 'last_team_owner' }] });
});

it('VWC-04 AK1: with a team that nobody else owns any more should refuse', async () => {
  await addTeam([person]);
  await order(aMinuteAgo());

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result).toMatchObject({ erased: 0, failures: [{ code: 'last_team_owner' }] });
  expect(await exists('account', person)).toBe(true);
});

it('VWC-04 AK3: with the time not reached should keep the account', async () => {
  const now = new Date();
  await order(new Date(now.getTime() + 1));

  const result = await eraseDueAccounts(keeper, now);

  expect(result).toEqual({ erased: 0, failures: [] });
  expect(await exists('account', person)).toBe(true);
});

it('VWC-04 AK3: with the clock of the keeper ahead should not delete an account too early', async () => {
  const later = new Date(Date.now() + 60 * 60_000);
  await order(later);

  const result = await eraseDueAccounts(keeper, new Date(later.getTime() + 1));

  expect(result).toMatchObject({ erased: 0, failures: [{ code: '42501' }] });
  expect(await exists('account', person)).toBe(true);
});

it('VWC-04 AK3: with the deletion taken back should keep the account and its boards', async () => {
  await order(aMinuteAgo());
  await order(null);

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result.erased).toBe(0);
  expect(await exists('board', personalBoard)).toBe(true);
});

it('VWC-04 AK3: with the deletion taken back at the same moment should keep the account', async () => {
  await order(aMinuteAgo());

  const { running } = await application.transaction().execute(async (transaction) => {
    await transaction
      .updateTable('account')
      .set({ deletion_at: null })
      .where('id', '=', person)
      .execute();
    const deletion = eraseDueAccounts(keeper, new Date());
    await expect.poll(waitingForLock).toBe(1);
    // Wrapped, because the transaction would wait for the promise itself.
    return { running: deletion };
  });

  expect(await running).toEqual({ erased: 0, failures: [] });
  expect(await columnsNaming(person)).toEqual(columnsToErase);
});

it('VWC-04 AK4: with a board handed over at the same moment should keep it', async () => {
  const picture = await addPicture(personalBoard);
  await order(aMinuteAgo());

  const { running } = await application.transaction().execute(async (transaction) => {
    await sql`select from account where id = ${person} for no key update`.execute(transaction);
    await transaction
      .updateTable('board')
      .set({ owner_id: host })
      .where('id', '=', personalBoard)
      .execute();
    const deletion = eraseDueAccounts(keeper, new Date());
    await expect.poll(waitingForLock).toBe(1);
    return { running: deletion };
  });

  expect((await running).erased).toBe(1);
  expect(await exists('board', personalBoard)).toBe(true);
  expect(existsSync(picture)).toBe(true);
});

it('VWC-04 AK1: with the last owner of the organization should refuse', async () => {
  await order(aMinuteAgo(), host);

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result).toMatchObject({ erased: 0, failures: [{ code: 'last_owner' }] });
  expect(await exists('account', host)).toBe(true);
});

it('VWC-04 AK1: with one account that cannot be deleted should delete the others', async () => {
  await order(new Date(Date.now() - 1000), host);
  await order(aMinuteAgo());

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result).toMatchObject({ erased: 1, failures: [{ code: 'last_owner' }] });
  expect(await exists('account', person)).toBe(false);
});

it('VWC-04 AK1: with the database failing halfway should keep everything for later', async () => {
  const picture = await addPicture(personalBoard);
  await order(aMinuteAgo());
  await sql`revoke insert on audit_event from zukumi_keeper`.execute(owner);

  const result = await eraseDueAccounts(keeper, new Date());

  expect(result).toMatchObject({ erased: 0, failures: [{ code: '42501' }] });
  expect(await columnsNaming(person)).toEqual(columnsToErase);
  expect(await exists('board', personalBoard)).toBe(true);
  expect(existsSync(picture)).toBe(true);
});

it('VWC-01 AK1: with an account deleted should record it without naming anybody else', async () => {
  await order(aMinuteAgo());

  await eraseDueAccounts(keeper, new Date());

  const events = await owner
    .selectFrom('audit_event')
    .select(['action', 'actor_id', 'target_id', 'before', 'after'])
    .execute();
  expect(events).toEqual([
    { action: 'account.deleted', actor_id: null, target_id: person, before: null, after: null },
  ]);
});

it('VWC-01 AK3: with any other entry the keeper should not be able to add it', async () => {
  const adding = sql`
    insert into audit_event (id, happened_at, action, target_type)
    values (gen_random_uuid(), now(), 'account.blocked', 'account')
  `.execute(keeper);

  await expect(adding).rejects.toMatchObject({ code: '42501' });
});

it.each(['display_name', 'email', 'subject'])(
  'VWC-04 AK1: with the %s of accounts the keeper should not be able to read it',
  async (column) => {
    const reading = sql`select ${sql.ref(column)} from account`.execute(keeper);

    await expect(reading).rejects.toMatchObject({ code: '42501' });
  },
);

it('VWC-04 AK3: with a deletion ordered before deletions were carried out should take it back and leave the account blocked', async () => {
  const database = connect(await createDatabase());
  const before = Object.fromEntries(
    Object.entries(migrations).filter(([name]) => name !== '0071_erase_accounts'),
  );
  await migrate(database, before);
  await sql`
    with home as (
      insert into organization (id, name, default_language)
      values (gen_random_uuid(), 'Werkhof', 'en') returning id
    )
    insert into account
      (id, organization_id, issuer, subject, display_name, color, role, created_at, blocked_at, deletion_at)
    select gen_random_uuid(), id, 'demo', name, name, 'berry', 'member', now(), now(), deletion_at
    from home cross join (values
      ('ordered', now() - interval '3 days'), ('only blocked', null)
    ) as given (name, deletion_at)
  `.execute(database);

  await migrate(database, migrations);

  const { rows } = await sql`
    select subject, deletion_at, blocked_at is not null as "isBlocked" from account order by subject
  `.execute(database);
  await database.destroy();
  expect(rows).toEqual([
    { subject: 'only blocked', deletion_at: null, isBlocked: true },
    { subject: 'ordered', deletion_at: null, isBlocked: true },
  ]);
});
