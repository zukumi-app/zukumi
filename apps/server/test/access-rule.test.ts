import { randomBytes, randomUUID } from 'node:crypto';
import type { Id, Right, Role, TeamRole } from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { BoardAccess } from '../src/access/board-access.ts';
import { othersWithAccess } from '../src/access/others-with-access.ts';
import { demoId } from '../src/identity/demo-persons.ts';
import { startServer, type TestServer } from './support/server.ts';

const [people, boards] = [40, 60];
const rights = ['none', 'view', 'comment', 'edit', 'full'] as const;
const organization = demoId('organization');
let server: TestServer;
const accounts: Id[] = [];

/** Always the same numbers, so that a failure can be repeated. */
let seed = 20_261_223;
function random(below: number): number {
  seed = (seed * 1_103_515_245 + 12_345) & 0x7f_ff_ff_ff;
  return Math.floor((seed / 0x80_00_00_00) * below);
}
function oneOf<T>(values: readonly T[]): T {
  const value = values[random(values.length)];
  if (value === undefined) throw new Error('Nothing to choose from');
  return value;
}
const happens = (percent: number): boolean => random(100) < percent;

interface Project {
  readonly id: Id;
  readonly team: Id;
}

async function addAccounts(): Promise<void> {
  accounts.push(...Array.from({ length: people }, () => randomUUID()));
  await server.database
    .insertInto('account')
    .values(
      accounts.map((id) => ({
        id,
        organization_id: organization,
        issuer: 'test',
        subject: id,
        display_name: 'Somebody',
        color: 'ocean' as const,
        role: oneOf<Role>(['owner', 'admin', 'member', 'member', 'member', 'guest']),
        created_at: new Date(),
      })),
    )
    .execute();
}

async function addTeams(teams: readonly Id[]): Promise<void> {
  await server.database
    .insertInto('team')
    .values(
      teams.map((id) => ({
        id,
        organization_id: organization,
        name: 'Team',
        color: 'ocean' as const,
        sign: 'leaf' as const,
        created_at: new Date(),
      })),
    )
    .execute();
}

async function addProjects(projects: readonly Project[]): Promise<void> {
  await server.database
    .insertInto('project')
    .values(projects.map(({ id, team }) => ({ id, team_id: team, name: 'Project' })))
    .execute();
}

async function addMembers(teams: readonly Id[]): Promise<void> {
  await server.database
    .insertInto('team_member')
    .values(
      teams.flatMap((team) =>
        accounts
          .filter(() => happens(50))
          .map((account) => ({
            team_id: team,
            account_id: account,
            role: oneOf<TeamRole>(['owner', 'admin', 'member', 'member', 'guest']),
          })),
      ),
    )
    .execute();
}

async function addProjectAccess(projects: readonly Project[]): Promise<void> {
  await server.database
    .insertInto('project_access')
    .values(
      projects.flatMap(({ id }) =>
        accounts
          .filter(() => happens(25))
          .map((account) => ({ project_id: id, account_id: account, access_right: oneOf(rights) })),
      ),
    )
    .execute();
}

async function addBoard(teams: readonly Id[], projects: readonly Project[]): Promise<Id> {
  const board = randomUUID();
  const team = happens(75) ? oneOf(teams) : null;
  const project = projects.find((each) => each.team === team && happens(50));
  const isInTrash = happens(15);
  await server.database
    .insertInto('board')
    .values({
      id: board,
      organization_id: organization,
      created_by: oneOf(accounts),
      owner_id: team === null ? oneOf(accounts) : null,
      team_id: team,
      project_id: project?.id ?? null,
      member_default: team === null ? null : oneOf<Right>(rights),
      name: 'Board',
      language: 'en',
      epoch: randomUUID(),
      creation_key: randomUUID(),
      trashed_at: isInTrash ? new Date() : null,
    })
    .execute();
  return board;
}

async function addEntries(board: Id): Promise<void> {
  const entries = accounts
    .filter(() => happens(20))
    .map((account) => ({ board_id: board, account_id: account, access_right: oneOf(rights) }));
  if (entries.length > 0)
    await server.database.insertInto('board_access').values(entries).execute();
}

/** In the future or in the past. */
const inOrBeforeAnHour = (now: number, percent: number): Date =>
  new Date(now + (happens(percent) ? 1 : -1) * 3_600_000);

async function addLink(board: Id, now: number): Promise<Id> {
  const link = randomUUID();
  await server.database
    .insertInto('share_link')
    .values({
      id: link,
      board_id: board,
      token_hash: randomBytes(32),
      access_right: oneOf(['view', 'comment', 'edit'] as const),
      created_by: oneOf(accounts),
      created_at: new Date(),
      expires_at: inOrBeforeAnHour(now, 80),
    })
    .execute();
  if (happens(15)) {
    await server.database
      .updateTable('share_link')
      .set({ revoked_at: new Date() })
      .where('id', '=', link)
      .execute();
  }
  return link;
}

async function addUses(link: Id): Promise<void> {
  const uses = accounts
    .filter(() => happens(20))
    .map((account) => ({ link_id: link, account_id: account, used_at: new Date() }));
  if (uses.length > 0) await server.database.insertInto('share_link_use').values(uses).execute();
}

async function addVisits(board: Id, now: number): Promise<void> {
  const visits = accounts
    .filter(() => happens(20))
    .map((account) => ({
      board_id: board,
      account_id: account,
      reason: 'security' as const,
      until: inOrBeforeAnHour(now, 70),
    }));
  if (visits.length > 0) await server.database.insertInto('admin_visit').values(visits).execute();
}

beforeAll(async () => {
  server = await startServer();
  const now = Date.now();
  const teams = Array.from({ length: 4 }, () => randomUUID());
  const projects = teams.flatMap((team) => [0, 1].map(() => ({ id: randomUUID(), team })));
  await addAccounts();
  await addTeams(teams);
  await addProjects(projects);
  await addMembers(teams);
  await addProjectAccess(projects);
  for (let index = 0; index < boards; index += 1) {
    const board = await addBoard(teams, projects);
    await addEntries(board);
    await addUses(await addLink(board, now));
    await addVisits(board, now);
  }
});

afterAll(async () => {
  await server.close();
});

interface ListedBoard {
  readonly id: Id;
  readonly isInTrash: boolean;
}

/** Board and account of everybody who may read or restore something. */
interface Allowed {
  readonly readable: Set<string>;
  readonly restorable: Set<string>;
}

async function allowedByRule(access: BoardAccess, rows: readonly ListedBoard[]): Promise<Allowed> {
  const allowed: Allowed = { readable: new Set(), restorable: new Set() };
  for (const { id, isInTrash } of rows) {
    const shelf = isInTrash ? 'in_trash' : 'in_use';
    const found = await access.rightsOf(id, accounts, server.database, shelf);
    for (const [account, { right }] of found) {
      if (!isInTrash && right !== 'none') allowed.readable.add(`${id} ${account}`);
      if (isInTrash && right === 'full') allowed.restorable.add(`${id} ${account}`);
    }
  }
  return allowed;
}

async function allowedByLists(access: BoardAccess): Promise<Allowed> {
  const allowed: Allowed = { readable: new Set(), restorable: new Set() };
  const lists = [
    ['readable', access.isReadable.bind(access)],
    ['restorable', access.isRestorable.bind(access)],
  ] as const;
  for (const account of accounts) {
    for (const [list, condition] of lists) {
      const listed = await server.database
        .selectFrom('board')
        .select('board.id')
        .where('board.name', '=', 'Board')
        .where((builder) => condition(builder, account))
        .execute();
      for (const { id } of listed) allowed[list].add(`${id} ${account}`);
    }
  }
  return allowed;
}

it('ZUG-10, ZUG-09 AK1: with 2,400 random pairs of people and boards should let lists and the rule say the same', async () => {
  const access = server.app.get(BoardAccess);
  const { database } = server;
  const { rows } = await sql<ListedBoard>`
    select id, trashed_at is not null as "isInTrash" from board where name = 'Board'
  `.execute(database);

  const byRule = await allowedByRule(access, rows);
  const byList = await allowedByLists(access);

  expect(rows).toHaveLength(boards);
  expect(byRule.readable.size).toBeGreaterThan(300);
  expect(byRule.restorable.size).toBeGreaterThan(30);
  expect([...byList.readable].toSorted()).toEqual([...byRule.readable].toSorted());
  expect([...byList.restorable].toSorted()).toEqual([...byRule.restorable].toSorted());
});

it('BRD-05: with a board that went to the trash after a list was read should give no right there', async () => {
  const access = server.app.get(BoardAccess);
  const [kept, trashed] = [randomUUID(), randomUUID()];
  const owner = demoId('account/aylin');
  await server.database
    .insertInto('board')
    .values(
      [kept, trashed].map((id) => ({
        id,
        organization_id: organization,
        created_by: owner,
        owner_id: owner,
        name: 'Listed',
        language: 'en',
        epoch: randomUUID(),
        creation_key: randomUUID(),
        trashed_at: id === trashed ? new Date() : null,
      })),
    )
    .execute();

  const found = await access.rightsOn([kept, trashed], owner);

  expect([kept, trashed].map((id) => found.get(id)?.right)).toEqual(['full', 'none']);
});

it('BRD-01 AK2: with random personal boards should count the others whom the rule lets in', async () => {
  const access = server.app.get(BoardAccess);
  const [reader] = accounts;
  if (reader === undefined) throw new Error('Nobody reads');
  await sql`update account set role = 'member' where id = ${reader}`.execute(server.database);
  await sql`
    update account set blocked_at = now() where id in (${sql.join(accounts.slice(-5))})
  `.execute(server.database);
  const listed = await server.database
    .selectFrom('board')
    .select(['board.id', othersWithAccess(reader, new Date()).as('others')])
    .where('board.name', '=', 'Board')
    .where('board.owner_id', 'is not', null)
    .where('board.trashed_at', 'is', null)
    .execute();

  const byRule = await Promise.all(
    listed.map(async ({ id }) => {
      const found = await access.rightsOf(id, accounts.slice(1));
      return { id, others: [...found.values()].filter(({ right }) => right !== 'none').length };
    }),
  );

  expect(listed.length).toBeGreaterThan(5);
  expect(listed).toEqual(byRule);
});
