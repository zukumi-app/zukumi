import { randomUUID } from 'node:crypto';
import { kinds, type Id, type Operation } from '@zukumi/model';
import { accessRequestsSchema, meSchema } from '@zukumi/model/service';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';
import { notificationsOf, reply, saying, startThread } from './support/talk.ts';

let server: TestServer;
let aylin: Client;
let jonas: Client;
let board: Id;
let note: Id;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
});

/** A board of Aylin with one note, on which Jonas may write. */
beforeEach(async () => {
  board = await aylin.createBoard('Planning');
  await aylin.share(board, accountOf('jonas'), 'edit');
  note = randomUUID();
  await change('aylin', newNote(note));
});

afterAll(async () => {
  await server.close();
});

async function change(person: Person, ...operations: Operation[]): Promise<void> {
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const results = await copy.submit(accountOf(person), [transaction(...operations)]);
  leave();
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('Not accepted');
}

const giveTo = (person: Person | null): Operation => ({
  op: 'set',
  object: note,
  props: { assignee: person === null ? null : accountOf(person) },
});

async function noticesOf(client: Client) {
  const { items } = await notificationsOf(client);
  return items.filter((item) => item.board.id === board);
}

it('ZUS-08 AK2, OBJ-09 AK2: with something given to somebody should tell them where, but not who it was', async () => {
  await change('aylin', giveTo('jonas'));

  expect(await noticesOf(jonas)).toMatchObject([
    {
      kind: 'assigned',
      board: { id: board, name: 'Planning' },
      target: { object: note },
      by: null,
    },
  ]);
  expect(await noticesOf(aylin)).toEqual([]);
});

it('ZUS-08 AK2, OBJ-14 AK12: with a shape given to somebody should tell them where', async () => {
  const shape = randomUUID();
  const props = { ...kinds.shape.defaults(), x: 400, y: 0, order: 'V00001' };
  await change('aylin', { op: 'create', object: shape, kind: 'shape', props });

  await change('aylin', {
    op: 'set',
    object: shape,
    props: { assignee: accountOf('jonas') },
  });

  expect(await noticesOf(jonas)).toMatchObject([{ kind: 'assigned', target: { object: shape } }]);
});

it('OBJ-09 AK2: with somebody added to those in charge should tell them where', async () => {
  await change('aylin', giveTo('aylin'));

  await change('aylin', {
    ...{ op: 'set', object: note },
    props: { [`assignees/${accountOf('jonas')}`]: { rank: 'V00000' } },
  });

  expect(await noticesOf(jonas)).toMatchObject([{ kind: 'assigned', target: { object: note } }]);
});

it('OBJ-09 AK2: with something taken for oneself should tell nobody', async () => {
  await change('jonas', giveTo('jonas'));

  expect(await noticesOf(jonas)).toEqual([]);
});

it('OBJ-09 AK2: with something given to and fro should tell the person once until they have read it', async () => {
  for (const person of ['jonas', null, 'jonas'] as const) await change('aylin', giveTo(person));
  const unread = await noticesOf(jonas);
  await jonas.request('PUT', '/api/me/notifications/read', {
    body: { ids: unread.map(({ id }) => id) },
  });

  for (const person of [null, 'jonas'] as const) await change('aylin', giveTo(person));

  expect(unread).toHaveLength(1);
  expect((await noticesOf(jonas)).map(({ isRead }) => isRead)).toEqual([false, true]);
});

/** What makes the server tell Jonas something of this kind. */
const causes = {
  mention: () => startThread(aylin, board, saying('Look', accountOf('jonas'))),
  reply: async () => {
    const { id } = await startThread(jonas, board, saying('Who?'));
    await reply(aylin, board, id, saying('Me'));
  },
  assigned: () => change('aylin', giveTo('jonas')),
  invited: async () => {
    await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`);
    await aylin.request('POST', `/api/boards/${board}/invitations`, {
      body: { person: accountOf('jonas'), right: 'view' },
    });
  },
  access_answered: async () => {
    await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`);
    await jonas.request('POST', '/api/access-requests', { body: { board } });
    const path = `/api/boards/${board}/access-requests`;
    const { requests } = await aylin.get(path, accessRequestsSchema);
    const [request] = requests;
    await aylin.request('POST', `/api/access-requests/${request?.id ?? ''}/answer`, {
      body: { right: 'view' },
    });
  },
} as const;

it.each(Object.entries(causes))(
  'ZUS-08 AK3: with the kind "%s" switched off should tell nothing of it, and again once it is on',
  async (kind, cause) => {
    const choose = async (isOn: boolean) => {
      const { preferences } = await jonas.get('/api/me', meSchema);
      const { notifications } = preferences;
      await jonas.request('PATCH', '/api/me/preferences', {
        body: { notifications: { ...notifications, [kind]: isOn } },
      });
    };
    await choose(false);
    await cause();
    const silent = await noticesOf(jonas);
    await choose(true);
    board = await aylin.createBoard('Planning');
    await aylin.share(board, accountOf('jonas'), 'edit');
    note = randomUUID();
    await change('aylin', newNote(note));

    await cause();

    expect(silent).toEqual([]);
    expect((await noticesOf(jonas)).map((notice) => notice.kind)).toEqual([kind]);
  },
);
