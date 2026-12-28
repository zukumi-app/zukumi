import { randomUUID } from 'node:crypto';
import { idSchema, pairsOf, type Id } from '@zukumi/model';
import { boardDetailsSchema, foundBoardSchema, type PlaceChange } from '@zukumi/model/service';
import { expect } from 'vitest';
import { z } from 'zod';
import type { Database } from '../../src/database/database.ts';
import { resetDeletionOffer } from './account-deletion.ts';
import type { Answer, Client } from './client.ts';
import { LiveConnection } from './live.ts';
import { accountOf, startServer, type Person, type TestServer } from './server.ts';

export const minute = 60_000;

export const hour = 60 * minute;

export const day = 24 * hour;

export let server: TestServer;

/** Owner of the organization. */
export let mira: Client;

export let aylin: Client;

export let emil: Client;

/** Guest of the organization. */
export let lotte: Client;

export async function signInBothAgain(): Promise<void> {
  [aylin, emil] = await Promise.all([server.signIn('aylin'), server.signIn('emil')]);
}

/** Sends a request and expects it to work. Returns the id in the answer, if there is one. */
export async function ask(
  client: Client,
  method: string,
  path: string,
  body?: unknown,
): Promise<Id> {
  const answer = await client.request(method, path, { body });
  if (answer.status >= 300) {
    throw new Error(`${method} ${path} failed with ${String(answer.status)}`);
  }
  const made = z.object({ id: idSchema }).safeParse(answer.body);
  return made.success ? made.data.id : '';
}

export const createTeam = (client: Client, name = 'Workshop'): Promise<Id> =>
  ask(client, 'POST', '/api/teams', { name, color: 'ocean', sign: 'leaf' });

export const memberPath = (team: Id, person: Person): string =>
  `/api/teams/${team}/members/${accountOf(person)}`;

export const makeGuest = (person: Person): Promise<Answer> =>
  mira.request('PATCH', `/api/organization/accounts/${accountOf(person)}`, {
    body: { role: 'guest' },
  });

export const putMember = (
  client: Client,
  team: Id,
  person: Person,
  role = 'member',
): Promise<Answer> => client.request('PUT', memberPath(team, person), { body: { role } });

export async function createBoard(
  client: Client,
  team: Id,
  project: Id | null = null,
): Promise<Id> {
  const { body } = await client.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project } },
  });
  return boardDetailsSchema.parse(body).id;
}

export async function rightOf(client: Client, board: Id): Promise<string> {
  const { status, body } = await client.request('GET', `/api/boards/${board}`);
  return status === 200 ? foundBoardSchema.parse(body).right : String(status);
}

// Moving

export const move = (client: Client, board: Id, place: PlaceChange): Promise<Answer> =>
  client.request('PUT', `/api/boards/${board}/place`, { body: place });

interface TwoTeams {
  readonly from: Id;
  readonly to: Id;
  /** The projects of the two. */
  readonly left: Id;
  readonly entered: Id;
}

/** Emil is in the team a board leaves, and Jonas in the other one. */
export async function twoTeams(source: string): Promise<TwoTeams> {
  const [from, to] = [await createTeam(aylin, 'Old'), await createTeam(aylin, 'New')];
  await putMember(aylin, from, 'emil');
  await putMember(aylin, to, 'jonas');
  const [left, entered] = [
    await ask(aylin, 'POST', `/api/teams/${from}/projects`, { name: 'Autumn' }),
    await ask(aylin, 'POST', `/api/teams/${to}/projects`, { name: 'Spring' }),
  ];
  for (const team of [from, to]) await putMember(aylin, team, 'lotte', 'guest');
  // Guests of a team only get in where somebody lets them.
  for (const project of source === 'a board of a project' ? [left, entered] : [entered]) {
    await ask(aylin, 'PUT', `/api/projects/${project}/access/${accountOf('lotte')}`, {
      right: 'view',
    });
  }
  return { from, to, left, entered };
}

export function boardFrom(source: string, { from, left }: TwoTeams): Promise<Id> {
  if (source === 'a personal board') return aylin.createBoard();
  return createBoard(aylin, from, source === 'a board of a project' ? left : null);
}

export function placeFor(target: string, { to, entered }: TwoTeams): PlaceChange {
  if (target === 'the personal area') return { type: 'personal' };
  return { type: 'team', team: to, project: target === 'a project' ? entered : null };
}

type Reader = 'aylin' | 'emil' | 'jonas' | 'lotte';

export async function readersOf(
  board: Id,
  people: Readonly<Record<Reader, Client>>,
): Promise<Id[]> {
  const found = await Promise.all(
    pairsOf(people).map(async ([name, client]) =>
      // The administration learns that the board exists, and that it needs a reason.
      ['404', 'none'].includes(await rightOf(client, board)) ? [] : [accountOf(name)],
    ),
  );
  return found.flat();
}

/** The answers to the preview and to the move itself. */
export async function tryToMove(client: Client, board: Id, place: PlaceChange): Promise<number[]> {
  const preview = await client.request('POST', `/api/boards/${board}/place/preview`, {
    body: place,
  });
  const moved = await move(client, board, place);
  return [preview.status, moved.status];
}

/** Holds back everybody who refers to the row, or wants to change it. */
export function holding(
  table: 'account' | 'board' | 'organization' | 'project',
  id: Id,
): (lock: Database) => Promise<unknown> {
  return (lock) => lock.selectFrom(table).select('id').where('id', '=', id).forUpdate().execute();
}

/** Two requests that would create a board in the team and remove its creator. */
export const creatingAndRemoving = (
  team: Id,
): readonly [create: () => Promise<Answer>, remove: () => Promise<Answer>] => [
  () =>
    emil.request('POST', '/api/boards', {
      headers: { 'idempotency-key': randomUUID() },
      body: { name: 'Plans', language: 'en', place: { type: 'team', team, project: null } },
    }),
  () => aylin.request('DELETE', memberPath(team, 'emil')),
];

// Inviting

export const invite = (client: Client, board: Id, invitation: object): Promise<Answer> =>
  client.request('POST', `/api/boards/${board}/invitations`, { body: invitation });

/** Emil has made the board and keeps his entry for full access, whatever becomes of his account. */
export async function boardOfFormerMember(
  change: () => Promise<unknown>,
  { owner = aylin, administrator }: { owner?: Client; administrator?: Person } = {},
): Promise<Id> {
  const team = await createTeam(owner);
  await putMember(owner, team, 'emil');
  if (administrator !== undefined) await putMember(owner, team, administrator, 'admin');
  const board = await createBoard(emil, team);
  await change();
  return board;
}

export async function toldAbout(board: Id): Promise<Id[]> {
  const rows = await server.database
    .selectFrom('notification')
    .select('person_id')
    .where('kind', '=', 'access_requested')
    .where('board_id', '=', board)
    .execute();
  return rows.map((row) => row.person_id);
}

export const emilAccount = `/api/organization/accounts/${accountOf('emil')}`;

export const blockAylin = (): Promise<Id> =>
  ask(mira, 'PUT', `/api/organization/accounts/${accountOf('aylin')}/block`);

const setRoleOfJonas = (role: string) =>
  ask(mira, 'PATCH', `/api/organization/accounts/${accountOf('jonas')}`, { role });

/** Jonas belongs to the administration, but not to the team. He may only view the board as an entry says. */
export async function movedWithEntry(team: Id): Promise<Id> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'view');
  const { status } = await move(aylin, board, { type: 'team', team, project: null });
  expect(status).toBe(200);
  return board;
}

export async function promotedAfterEntry(team: Id): Promise<Id> {
  await setRoleOfJonas('member');
  const board = await createBoard(aylin, team);
  await aylin.share(board, accountOf('jonas'), 'view');
  await setRoleOfJonas('admin');
  return board;
}

interface Opened {
  readonly board: Id;
  readonly owner: LiveConnection;
  readonly former: LiveConnection;
}

/** Emil has the board open as a member who may moderate, and is then made a guest. */
export async function openedBeforeDemotion(): Promise<Opened> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'edit');
  const owner = await LiveConnection.join(aylin, board);
  const former = await LiveConnection.join(emil, board);
  await ask(mira, 'PATCH', `/api/organization/accounts/${accountOf('emil')}`, { role: 'guest' });
  return { board, owner, former };
}

export async function prepare(): Promise<void> {
  server = await startServer();
  [mira, aylin, emil, lotte] = await Promise.all([
    server.signIn('mira'),
    server.signIn('aylin'),
    server.signIn('emil'),
    server.signIn('lotte'),
  ]);
}

export async function reset(): Promise<void> {
  resetDeletionOffer();
  await server.close();
}
