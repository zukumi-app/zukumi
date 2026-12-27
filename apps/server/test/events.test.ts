import { randomUUID } from 'node:crypto';
import {
  boardEventPageSchema,
  boardVersionSchema,
  emptyTextField,
  kinds,
  type BoardEvent,
  type Id,
} from '@zukumi/model';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import type { Client } from './support/client.ts';
import { createLink } from './support/guests.ts';
import { tablesWith } from './support/keeper.ts';
import { startRound } from './support/rounds.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

let server: TestServer;
let aylin: Client;
let jonas: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
});

afterAll(async () => {
  await server.close();
});

async function rename(client: Client, board: Id, name: string, version = 1) {
  const answer = await client.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': `"${String(version)}"` },
    body: { name },
  });
  // Events are told apart by the millisecond.
  server.advanceTime(1);
  return answer;
}

async function addFrame(board: Id): Promise<void> {
  const id = randomUUID();
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000' };
  const object = { id, kind: 'frame', props, texts: { text: emptyTextField(id) } } as const;
  await server.app
    .get(Documents)
    .change(board, async () => ({ operations: [{ op: 'put', object }], result: null }));
}

async function eventsOf(board: Id, reader = aylin): Promise<BoardEvent[]> {
  return (await reader.get(`/api/boards/${board}/events`, boardEventPageSchema)).items;
}

async function kindsOf(board: Id, reader = aylin): Promise<string[]> {
  return (await eventsOf(board, reader)).map(({ happening }) => happening.kind);
}

async function createTeam(...members: Person[]): Promise<Id> {
  const { body } = await aylin.request('POST', '/api/teams', {
    body: { name: 'Club', color: 'ocean', sign: 'leaf' },
  });
  const { id } = body as { id: Id };
  for (const member of members) {
    const path = `/api/teams/${id}/members/${accountOf(member)}`;
    await aylin.request('PUT', path, { body: { role: 'member' } });
  }
  return id;
}

async function move(board: Id, place: object): Promise<void> {
  const { status } = await aylin.request('PUT', `/api/boards/${board}/place`, { body: place });
  if (status >= 300) throw new Error(`The board was not moved: ${String(status)}`);
  server.advanceTime(1);
}

it('SVE-08 AK1, SPR-04 AK3: with a board renamed should name the new name, the time and the person', async () => {
  const board = await aylin.createBoard('Old');
  await aylin.share(board, accountOf('jonas'), 'edit');
  server.advanceTime(1);

  await rename(jonas, board, 'New');

  expect(await eventsOf(board)).toMatchObject([
    {
      at: expect.any(String) as string,
      by: { id: accountOf('jonas'), name: 'Jonas Perlich' },
      person: null,
      happening: { kind: 'renamed', name: 'New' },
    },
    { by: { id: accountOf('aylin') }, happening: { kind: 'access_changed', right: 'edit' } },
  ]);
});

it('SVE-08 AK1: with the same name or a refused change should tell nothing', async () => {
  const board = await aylin.createBoard('Old');
  await rename(aylin, board, 'Old');

  await rename(aylin, board, 'Too late', 1);

  expect(await eventsOf(board)).toEqual([]);
});

it('SVE-08 AK1: with a vote started and the board in the trash should tell both, newest first', async () => {
  const board = await aylin.createBoard();
  await aylin.request('POST', `/api/boards/${board}/votes`, {
    body: {
      question: 'Which one?',
      perPerson: 3,
      perObject: 1,
      frame: null,
      durationMs: null,
      endsAt: null,
      guestsMayVote: true,
    },
  });
  server.advanceTime(1);
  await aylin.request('POST', `/api/boards/${board}/trash`);
  server.advanceTime(1);
  await aylin.request('DELETE', `/api/boards/${board}/trash`);

  const events = await eventsOf(board);

  expect(events.map(({ happening }) => happening)).toEqual([
    { kind: 'taken_from_trash' },
    { kind: 'trashed' },
    { kind: 'vote_started', question: 'Which one?' },
  ]);
});

it('SVE-08 AK1: with access given, given again and taken away should tell each change once', async () => {
  const board = await aylin.createBoard();
  const path = `/api/boards/${board}/access/${accountOf('jonas')}`;
  await aylin.request('PUT', path, { body: { right: 'view' } });
  server.advanceTime(1);
  await aylin.request('PUT', path, { body: { right: 'view' } });
  server.advanceTime(1);

  await aylin.request('DELETE', path);

  const jonasRef = { id: accountOf('jonas'), name: 'Jonas Perlich' };
  expect(await eventsOf(board)).toMatchObject([
    { person: jonasRef, happening: { kind: 'access_changed', right: null } },
    { person: jonasRef, happening: { kind: 'access_changed', right: 'view' } },
  ]);
});

it('SVE-08 AK1: with a link created and revoked should tell both, but never the link', async () => {
  const board = await aylin.createBoard();
  const { link, token } = await createLink(aylin, board, 'comment');
  server.advanceTime(1);

  await aylin.request('DELETE', `/api/boards/${board}/links/${link.id}`);

  const events = await eventsOf(board);
  expect(events.map(({ happening }) => happening)).toEqual([
    { kind: 'link_revoked' },
    { kind: 'link_created', right: 'comment' },
  ]);
  expect(JSON.stringify(events)).not.toContain(token);
});

it('SVE-08 AK1: with another default for the team should tell it without a person', async () => {
  const team = await aylin.request('POST', '/api/teams', {
    body: { name: 'Club', color: 'ocean', sign: 'leaf' },
  });
  const { body } = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: {
      name: 'Plans',
      language: 'en',
      place: { type: 'team', team: (team.body as { id: Id }).id, project: null },
    },
  });
  const board = (body as { id: Id }).id;

  // The second time nothing changes any more.
  for (let count = 0; count < 2; count += 1) {
    await aylin.request('PATCH', `/api/boards/${board}/access`, {
      body: { memberDefault: 'view' },
    });
  }

  expect(await eventsOf(board)).toMatchObject([
    { person: null, happening: { kind: 'team_access_changed', right: 'view' } },
  ]);
});

it('SVE-08 AK1: with a version kept and brought back should tell both, but no safeguard', async () => {
  const board = await aylin.createBoard();
  const versions = `/api/boards/${board}/versions`;
  await aylin.request('POST', versions, { body: { name: null } });
  const { body } = await aylin.request('POST', versions, { body: { name: 'Milestone' } });
  const version = boardVersionSchema.parse(body);
  server.advanceTime(1);
  await addFrame(board);

  await aylin.request('POST', `${versions}/${version.id}/restore`);

  const events = await eventsOf(board);
  expect(events.map(({ happening }) => happening)).toEqual([
    { kind: 'version_restored', madeAt: version.at },
    { kind: 'version_kept', name: 'Milestone' },
  ]);
});

it('SVE-08 AK1: with a hidden round should tell who has started it', async () => {
  const board = await aylin.createBoard();

  await startRound(aylin, board, { names: 'anonymous', others: 'count' });

  expect(await eventsOf(board)).toMatchObject([
    { by: { id: accountOf('aylin') }, happening: { kind: 'round_started' } },
  ]);
});

it.each([
  ['view', ['renamed']],
  ['comment', ['renamed']],
  ['edit', ['renamed']],
  ['full', ['link_revoked', 'link_created', 'renamed', 'access_changed']],
] as const)('SVE-08 AK2: with the right to %s should tell only %j', async (right, kindsSeen) => {
  const board = await aylin.createBoard('Old');
  await aylin.share(board, accountOf('jonas'), right);
  server.advanceTime(1);
  await rename(aylin, board, 'New');
  const { link } = await createLink(aylin, board, 'view');
  server.advanceTime(1);
  await aylin.request('DELETE', `/api/boards/${board}/links/${link.id}`);

  const seen = await kindsOf(board, jonas);

  expect(seen).toEqual(kindsSeen);
});

it('SVE-08 AK2: with more than a page of changes to access should not let a viewer notice', async () => {
  const board = await aylin.createBoard('Old');
  await rename(aylin, board, 'New');
  await aylin.share(board, accountOf('jonas'), 'view');
  const now = Date.now();
  await server.database
    .insertInto('board_event')
    .values(
      Array.from({ length: 150 }, (_, index) => ({
        id: randomUUID(),
        board_id: board,
        happened_at: new Date(now + 1000 + index),
        person_id: accountOf('aylin'),
        subject_id: accountOf('emil'),
        happening: JSON.stringify({ kind: 'access_changed', right: 'none' }),
      })),
    )
    .execute();

  const page = await jonas.get(`/api/boards/${board}/events`, boardEventPageSchema);

  expect(page.items.map(({ happening }) => happening.kind)).toEqual(['renamed']);
  expect(page.next).toBeNull();
});

it('SVE-08 AK1: with a board moved into teams and out again should tell who gets access', async () => {
  const [one, two] = [await createTeam(), await createTeam()];
  const board = await aylin.createBoard();
  await move(board, { type: 'team', team: one, project: null });
  await move(board, { type: 'team', team: two, project: null });
  await move(board, { type: 'team', team: two, project: null, memberDefault: 'view' });
  await move(board, { type: 'personal' });

  const events = await eventsOf(board);

  expect(events.map(({ happening }) => happening)).toEqual([
    { kind: 'taken_out_of_team' },
    { kind: 'team_access_changed', right: 'view' },
    { kind: 'moved_to_team', right: 'edit' },
    { kind: 'moved_to_team', right: 'edit' },
  ]);
});

it('SVE-08 AK1: with a board moved within its team should tell nothing about access', async () => {
  const team = await createTeam();
  const board = await aylin.createBoard();
  await move(board, { type: 'team', team, project: null });

  await move(board, { type: 'team', team, project: null });

  expect(await kindsOf(board)).toEqual(['moved_to_team']);
});

it('SVE-08 AK1: with a board moved into a project of its team should tell that access can change', async () => {
  const team = await createTeam();
  const { body } = await aylin.request('POST', `/api/teams/${team}/projects`, {
    body: { name: 'Spring' },
  });
  const board = await aylin.createBoard();
  await move(board, { type: 'team', team, project: null });

  await move(board, { type: 'team', team, project: (body as { id: Id }).id });

  expect(await kindsOf(board)).toEqual(['project_changed', 'moved_to_team']);
});

it('SVE-08 AK1: with the project and the default changed at once should tell both', async () => {
  const team = await createTeam();
  const { body } = await aylin.request('POST', `/api/teams/${team}/projects`, {
    body: { name: 'Spring' },
  });
  const board = await aylin.createBoard();
  await move(board, { type: 'team', team, project: null });

  await move(board, {
    type: 'team',
    team,
    project: (body as { id: Id }).id,
    memberDefault: 'view',
  });

  // Both happen at the same moment, so their order is left to chance.
  const [first, second, ...earlier] = await kindsOf(board);
  expect(new Set([first, second])).toEqual(new Set(['project_changed', 'team_access_changed']));
  expect(earlier).toEqual(['moved_to_team']);
});

it('SVE-08 AK1: with somebody leaving the team should tell that their access has ended', async () => {
  const emil = await server.signIn('emil');
  const team = await createTeam('emil');
  const board = await aylin.createBoard();
  await move(board, { type: 'team', team, project: null });
  await aylin.share(board, accountOf('emil'), 'full');
  server.advanceTime(1);

  await emil.request('DELETE', `/api/teams/${team}/members/${accountOf('emil')}`);

  const [latest] = await eventsOf(board);
  expect(latest).toMatchObject({
    by: { id: accountOf('emil') },
    person: { id: accountOf('emil') },
    happening: { kind: 'access_changed', right: null },
  });
});

it.each([
  ['view', null],
  ['edit', 'Milestone'],
] as const)(
  'SVE-08 AK2: with the right to %s should tell of a version with the name %s',
  async (right, name) => {
    const board = await aylin.createBoard();
    await aylin.share(board, accountOf('jonas'), right);
    await aylin.request('POST', `/api/boards/${board}/versions`, { body: { name: 'Milestone' } });

    const events = await eventsOf(board, jonas);

    expect(events.map(({ happening }) => happening)).toEqual([{ kind: 'version_kept', name }]);
  },
);

it('SVE-08 AK2: with a version deleted should forget its name', async () => {
  const board = await aylin.createBoard();
  const versions = `/api/boards/${board}/versions`;
  const { body } = await aylin.request('POST', versions, { body: { name: 'Secret name' } });
  await aylin.request('DELETE', `${versions}/${boardVersionSchema.parse(body).id}`);

  const events = await eventsOf(board);

  expect(events.map(({ happening }) => happening)).toEqual([{ kind: 'version_kept', name: null }]);
  expect(await tablesWith(server.database, 'Secret name')).toEqual([]);
});

it('SVE-08 AK1: with more events than fit on a page should list each exactly once', async () => {
  const board = await aylin.createBoard();
  for (let version = 1; version <= 101; version += 1) {
    await rename(aylin, board, `Name ${String(version)}`, version);
  }
  const first = await aylin.get(`/api/boards/${board}/events`, boardEventPageSchema);

  const second = await aylin.get(
    `/api/boards/${board}/events?cursor=${first.next ?? ''}`,
    boardEventPageSchema,
  );

  const ids = [...first.items, ...second.items].map(({ id }) => id);
  expect(new Set(ids).size).toBe(101);
  expect(second.next).toBeNull();
});

it.each([
  ['a guest', 'lotte', 'edit', 403],
  ['somebody who may view', 'jonas', 'view', 200],
  ['somebody without access', 'jonas', null, 404],
] as const)(
  'SVE-08 AK1: with %s should answer as it is due',
  async (_case, person, right, status) => {
    const board = await aylin.createBoard();
    if (right !== null) await aylin.share(board, accountOf(person), right);

    const answer = await (
      await server.signIn(person)
    ).request('GET', `/api/boards/${board}/events`);

    expect(answer.status).toBe(status);
  },
);
