import type { Id } from '@zukumi/model';
import { accessListSchema, projectAccessSchema } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Answer } from './support/client.ts';
import { queueBehindLock } from './support/locks.ts';
import { accountOf } from './support/server.ts';
import {
  ask,
  aylin,
  createBoard,
  createTeam,
  emil,
  prepare,
  putMember,
  reset,
  rightOf,
  server,
} from './support/teams.ts';

let team: Id;

beforeEach(async () => {
  await prepare();
  team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
});

afterEach(reset);

const entryPath = (place: string): string => `${place}/access/${accountOf('emil')}`;

const give = (place: string, right: string, before?: string): Promise<Answer> =>
  aylin.request('PUT', `${entryPath(place)}${before === undefined ? '' : `?before=${before}`}`, {
    body: { right },
  });

const remove = (place: string, before: string): Promise<Answer> =>
  aylin.request('DELETE', `${entryPath(place)}?before=${before}`);

async function boardEntry(board: Id): Promise<string | null | undefined> {
  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
  return entries.find(({ person }) => person.id === accountOf('emil'))?.entry;
}

it('ZUG-12 AK3: with a ban set meanwhile should keep it when the former entry is removed', async () => {
  const board = await createBoard(aylin, team);
  const place = `/api/boards/${board}`;
  await give(place, 'view', 'no_entry');

  const answers = await queueBehindLock(server.database, board, [
    () => give(place, 'none', 'view'),
    () => remove(place, 'view'),
  ]);

  expect(answers.map(({ status }) => status)).toEqual([204, 412]);
  expect(await boardEntry(board)).toBe('none');
  expect(await rightOf(emil, board)).toBe('404');
});

it('ZUG-12 AK3: with a ban set meanwhile should not replace it by another right', async () => {
  const board = await createBoard(aylin, team);
  const place = `/api/boards/${board}`;
  await give(place, 'none', 'no_entry');

  const refused = await give(place, 'full', 'no_entry');

  expect(refused.status).toBe(412);
  expect(await boardEntry(board)).toBe('none');
});

it('ZUG-12 AK3: with a ban the person sees should lift it, and take the same request twice', async () => {
  const board = await createBoard(aylin, team);
  const place = `/api/boards/${board}`;
  await give(place, 'none', 'no_entry');

  const answers = [await give(place, 'edit', 'none'), await give(place, 'edit', 'none')];

  expect(answers.map(({ status }) => status)).toEqual([204, 204]);
  expect(await boardEntry(board)).toBe('edit');
});

it('ZUG-12 AK3: with an older tab, which does not say what it saw, should still change the entry', async () => {
  const board = await createBoard(aylin, team);
  const place = `/api/boards/${board}`;
  await give(place, 'view');

  const answer = await give(place, 'edit');

  expect(answer.status).toBe(204);
  expect(await boardEntry(board)).toBe('edit');
});

it('ZUG-10: with a ban set in a project meanwhile should keep it', async () => {
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  const place = `/api/projects/${project}`;
  const board = await createBoard(aylin, team, project);
  await give(place, 'view', 'no_entry');
  await give(place, 'none', 'view');

  const answers = [await remove(place, 'view'), await give(place, 'edit', 'view')];

  const { entries } = await aylin.get(`${place}/access`, projectAccessSchema);
  expect(answers.map(({ status }) => status)).toEqual([412, 412]);
  expect(entries.map(({ right }) => right)).toEqual(['none']);
  expect(await rightOf(emil, board)).toBe('404');
});
