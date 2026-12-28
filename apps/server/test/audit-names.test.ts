import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { auditPageSchema } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { AuditTarget, RecordedValue } from '../src/audit/audit-event.ts';
import { idIn, type Client } from './support/client.ts';
import { acceptLink, createLink } from './support/guests.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const path = '/api/organization/audit?action=board.access_changed';

let server: TestServer;
/** Owner of the organization. */
let mira: Client;
/** Administrator. */
let jonas: Client;
/** Member, whose teams and boards the administration does not belong to. */
let aylin: Client;

beforeEach(async () => {
  server = await startServer();
  [mira, jonas, aylin] = await Promise.all([
    server.signIn('mira'),
    server.signIn('jonas'),
    server.signIn('aylin'),
  ]);
});

afterEach(async () => {
  await server.close();
});

async function create(address: string, body: object): Promise<Id> {
  const answer = await aylin.request('POST', address, {
    headers: { 'idempotency-key': randomUUID() },
    body,
  });
  return idIn(answer);
}

const createTeam = (name: string): Promise<Id> =>
  create('/api/teams', { name, color: 'ocean', sign: 'leaf' });

/** An entry about the target. Which action it is does not matter for the names. */
async function record(
  type: AuditTarget['type'],
  target: Id,
  { before, after }: { before?: RecordedValue; after?: RecordedValue } = {},
): Promise<void> {
  await server.database
    .insertInto('audit_event')
    .values({
      ...{ id: randomUUID(), happened_at: new Date(), actor_id: accountOf('aylin') },
      ...{ action: 'board.access_changed', target_type: type, target_id: target },
      before: before === undefined ? null : JSON.stringify(before),
      after: after === undefined ? null : JSON.stringify(after),
    })
    .execute();
}

async function namesFor(reader: Client): Promise<Record<Id, unknown>> {
  const { items } = await reader.get(path, auditPageSchema);
  return Object.fromEntries(items.map(({ target }) => [target.id ?? '', target.named]));
}

it('VWC-01 AK2: with a team, its project, its board and a link in the log should name them for the administration outside the team', async () => {
  const team = await createTeam('Leihwerk');
  const project = await create(`/api/teams/${team}/projects`, { name: 'Umzug' });
  const board = await create('/api/boards', {
    ...{ name: 'Quarzgarten', language: 'en' },
    place: { type: 'team', team, project },
  });
  const { link } = await createLink(aylin, board);
  await record('team', team);
  await record('project', project);
  await record('board', board);
  await record('link', link.id);

  const names = await namesFor(mira);

  const look = { id: team, name: 'Leihwerk', color: 'ocean', sign: 'leaf' };
  expect(names).toEqual({
    [team]: { name: 'Leihwerk', isPersonalBoard: false, team: look },
    [project]: { name: 'Umzug', isPersonalBoard: false },
    [board]: { name: 'Quarzgarten', isPersonalBoard: false },
    [link.id]: { name: 'Quarzgarten', isPersonalBoard: false },
  });
});

it('VWC-01 AK2, SPR-04 AK3: with a personal board of somebody else should not tell its name, not even through its link', async () => {
  const board = await aylin.createBoard('Quarzgarten');
  const { link } = await createLink(aylin, board);
  await record('board', board);
  await record('link', link.id);

  const { body } = await mira.request('GET', path);

  expect(await namesFor(mira)).toEqual({
    [board]: { name: null, isPersonalBoard: true },
    [link.id]: { name: null, isPersonalBoard: true },
  });
  expect(JSON.stringify(body)).not.toContain('Quarzgarten');
});

it('VWC-01 AK2: with a personal board should tell its name only to the reader who has access', async () => {
  const board = await aylin.createBoard('Quarzgarten');
  await aylin.share(board, accountOf('jonas'), 'view');
  await record('board', board);

  const [forMira, forJonas] = [await namesFor(mira), await namesFor(jonas)];

  expect(forMira).toEqual({ [board]: { name: null, isPersonalBoard: true } });
  expect(forJonas).toEqual({ [board]: { name: 'Quarzgarten', isPersonalBoard: true } });
});

it('VWC-01 AK2: with the access through a link revoked should no longer tell the name of a personal board', async () => {
  const board = await aylin.createBoard('Quarzgarten');
  const { link, token } = await createLink(aylin, board, 'view');
  await acceptLink(jonas, token);
  await record('board', board);
  const before = await namesFor(jonas);

  await aylin.request('DELETE', `/api/boards/${board}/links/${link.id}`);

  expect(before).toEqual({ [board]: { name: 'Quarzgarten', isPersonalBoard: true } });
  expect(await namesFor(jonas)).toEqual({ [board]: { name: null, isPersonalBoard: true } });
});

it('VWC-01 AK2: with places and ended rights in the log should name them like targets', async () => {
  const team = await createTeam('Leihwerk');
  const shared = await create('/api/boards', {
    ...{ name: 'Quarzgarten', language: 'en' },
    place: { type: 'team', team, project: null },
  });
  const personal = await aylin.createBoard('Mondlampe');
  await record('board', shared, { before: { type: 'team', id: team } });
  await record('team', team, {
    before: {
      person: accountOf('emil'),
      rights: [
        { type: 'board', id: shared, right: 'edit' },
        { type: 'board', id: personal, right: 'view' },
      ],
    },
  });

  const { items } = await mira.get(path, auditPageSchema);

  const [ended, moved] = items;
  expect(moved?.from).toMatchObject({ id: team, named: { name: 'Leihwerk' } });
  expect(ended?.ended).toEqual([
    {
      ...{ type: 'board', id: shared, right: 'edit' },
      named: { name: 'Quarzgarten', isPersonalBoard: false },
    },
    {
      ...{ type: 'board', id: personal, right: 'view' },
      named: { name: null, isPersonalBoard: true },
    },
  ]);
});

it('VWC-01 AK2: with an ended right on a personal board should tell its name only to the reader who has access', async () => {
  const board = await aylin.createBoard('Mondlampe');
  await aylin.share(board, accountOf('jonas'), 'view');
  const right = { type: 'board', id: board, right: 'edit' } as const;
  await record('board', board, { before: { person: accountOf('emil'), rights: [right] } });

  const [forMira, forJonas] = [
    await mira.get(path, auditPageSchema),
    await jonas.get(path, auditPageSchema),
  ];

  // Sharing the board is in the log as well, but has ended nothing.
  const endedIn = ({ items }: typeof forMira) => items.flatMap(({ ended = [] }) => ended);
  expect(endedIn(forMira)).toEqual([{ ...right, named: { name: null, isPersonalBoard: true } }]);
  expect(endedIn(forJonas)).toEqual([
    { ...right, named: { name: 'Mondlampe', isPersonalBoard: true } },
  ]);
  expect(JSON.stringify(forMira)).not.toContain('Mondlampe');
});

it('VWC-01 AK2: with something that is gone should keep its id without a name', async () => {
  const [team, board, link] = [randomUUID(), randomUUID(), randomUUID()];
  await record('team', team);
  await record('board', board);
  await record('link', link);

  const { items } = await mira.get(path, auditPageSchema);

  expect(items.map(({ target }) => target)).toEqual([
    { type: 'link', id: link, person: null },
    { type: 'board', id: board, person: null },
    { type: 'team', id: team, person: null },
  ]);
});

it('VWC-01 AK2: with names shown to a reader should not write them into the log', async () => {
  const team = await createTeam('Leihwerk');
  await record('team', team);

  const names = await namesFor(mira);

  const stored = await server.database.selectFrom('audit_event').selectAll().execute();
  expect(names).toMatchObject({ [team]: { name: 'Leihwerk' } });
  expect(JSON.stringify(stored)).not.toContain('Leihwerk');
});
