import { randomUUID } from 'node:crypto';
import { limits } from '@zukumi/model';
import { boardPeopleSchema, meSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { expect, it, vi } from 'vitest';
import { byText } from './by-text.ts';
import { Browser } from './support/browser.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf } from './support/server.ts';
import {
  askThread,
  commentsOf,
  firstComment,
  notificationsOf,
  pathOf,
  problemOf,
  reply,
  saying,
  startThread,
} from './support/talk.ts';
import { aylin, board, emil, jonas, lotte, prepareTests, server } from './comments-setup.ts';

prepareTests();

it('ZUS-08 AK2, SPR-04 AK3: with a mention and a reply should notify each person once', async () => {
  const thread = await startThread(jonas, board, saying('Who?'));
  await reply(lotte, board, thread.id, saying('Not me'));

  await reply(aylin, board, thread.id, saying('You', accountOf('jonas')));

  const [first] = (await notificationsOf(jonas)).items;
  expect(first).toMatchObject({
    kind: 'mention',
    isRead: false,
    board: { id: board, name: 'Planning' },
    target: { thread: thread.id },
    by: { id: accountOf('aylin') },
  });
  const about = async (client: Client) =>
    (await notificationsOf(client)).items
      .filter((each) => each.board.id === board)
      .map(({ kind }) => kind);
  expect(await about(jonas)).toEqual(['mention', 'reply']);
  expect(await about(lotte)).toEqual(['reply']);
  expect(await about(aylin)).toEqual([]);
});

it('SPR-04 AK3: with a notification should contain nothing of the comment', async () => {
  await startThread(aylin, board, saying('Quittengelee', accountOf('jonas')));

  const page = await notificationsOf(jonas);

  const { rows } = await sql`
    select from notification where notification::text like '%Quittengelee%'
  `.execute(server.database);
  expect(page.unread).toBeGreaterThan(0);
  expect(JSON.stringify(page)).not.toContain('Quittengelee');
  expect(rows).toHaveLength(0);
});

it('ZUS-08 AK1: with somebody mentioned who has no access should refuse the comment', async () => {
  const answers = await Promise.all([
    askThread(jonas, board, saying('Look', accountOf('mira'))),
    askThread(jonas, board, saying('Look', randomUUID())),
  ]);

  expect(answers.map(problemOf)).toEqual(['invalid_request', 'invalid_request']);
  expect((await commentsOf(jonas, board)).threads).toEqual([]);
});

it('ZUS-08 AK1: with a mention added while editing should notify only the new person', async () => {
  const thread = await startThread(aylin, board, saying('Look', accountOf('jonas')));
  const before = (await notificationsOf(jonas)).unread;

  await aylin.request('PATCH', pathOf(board, thread, firstComment(thread)), {
    body: { body: saying('Look', accountOf('jonas'), accountOf('emil')) },
  });

  expect((await notificationsOf(jonas)).unread).toBe(before);
  expect((await notificationsOf(emil)).items[0]).toMatchObject({
    kind: 'mention',
    target: { thread: thread.id },
  });
});

it('ZUS-08 AK2: with access lost should no longer show notifications of the board', async () => {
  await startThread(aylin, board, saying('Look', accountOf('emil')));
  const before = await notificationsOf(emil);

  await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('emil')}`);

  const after = await notificationsOf(emil);
  expect(before.items.some((each) => each.board.id === board)).toBe(true);
  expect(after.items.some((each) => each.board.id === board)).toBe(false);
  expect(after.unread).toBe(before.unread - 1);
});

it('ZUS-08 AK2: with the comment deleted should take the notification back', async () => {
  const thread = await startThread(aylin, board, saying('Look', accountOf('jonas')));
  const before = (await notificationsOf(jonas)).unread;

  await aylin.request('DELETE', pathOf(board, thread, firstComment(thread)));

  expect((await notificationsOf(jonas)).unread).toBe(before - 1);
});

it('ZUS-07 AK2: with the note turned into a card should keep its comments', async () => {
  const note = randomUUID();
  const browser = await Browser.open(aylin, board);
  browser.submit(transaction(newNote(note)));
  await vi.waitUntil(() => browser.waiting === 0);
  const anchor = { type: 'object', object: note } as const;
  const { id } = await startThread(aylin, board, saying('Who does it?'), anchor);

  browser.submit(transaction({ op: 'convert', object: note, kind: 'card' }));

  await vi.waitUntil(() => browser.waiting === 0);
  await browser.cutConnection();
  const { threads } = await commentsOf(jonas, board);
  expect([...browser.results.values()].map(({ status }) => status)).toEqual([
    'accepted',
    'accepted',
  ]);
  expect(threads).toMatchObject([{ id, anchor }]);
});

it('ZUS-08 AK3: with a kind switched off should not notify about it', async () => {
  const { preferences } = await lotte.get('/api/me', meSchema);
  const { notifications } = preferences;
  await lotte.request('PATCH', '/api/me/preferences', {
    body: { notifications: { ...notifications, mention: false } },
  });
  const before = (await notificationsOf(lotte)).unread;

  await startThread(aylin, board, saying('Look', accountOf('lotte')));

  expect((await notificationsOf(lotte)).unread).toBe(before);
  await lotte.request('PATCH', '/api/me/preferences', { body: { notifications } });
});

it('ZUS-08 AK2: with one notification marked as read should leave the others unread', async () => {
  await startThread(aylin, board, saying('One', accountOf('jonas')));
  await startThread(aylin, board, saying('Two', accountOf('jonas')));
  const { items, unread } = await notificationsOf(jonas);

  const { body } = await jonas.request('PUT', '/api/me/notifications/read', {
    body: { ids: [items[0]?.id] },
  });

  expect(body).toEqual({ unread: unread - 1 });
  const after = (await notificationsOf(jonas)).items;
  expect(after.slice(0, 2).map(({ isRead }) => isRead)).toEqual([true, false]);
});

it('ZUS-08 AK2: with the notification of somebody else should not mark it as read', async () => {
  await startThread(aylin, board, saying('Look', accountOf('jonas')));
  const { items, unread } = await notificationsOf(jonas);

  await emil.request('PUT', '/api/me/notifications/read', { body: { ids: [items[0]?.id] } });

  expect((await notificationsOf(jonas)).unread).toBe(unread);
});

it('ZUS-08 AK2: with more than one page should deliver every notification once', async () => {
  await sql`
    insert into notification (id, person_id, kind, board_id, created_at)
    select gen_random_uuid(), ${accountOf('emil')}::uuid, 'invited', ${board}::uuid,
      date_trunc('milliseconds', now()) + interval '1 day'
    from generate_series(1, ${limits.notificationsPerPage + 5})
  `.execute(server.database);

  const first = await notificationsOf(emil);
  const second = await notificationsOf(emil, first.next ?? undefined);

  const ids = [...first.items, ...second.items].map(({ id }) => id);
  expect(first.items).toHaveLength(limits.notificationsPerPage);
  expect(second.items.length).toBeGreaterThanOrEqual(5);
  expect(new Set(ids).size).toBe(ids.length);
});

/** Names somebody can mention on the board. */
async function mentionable(client: Client): Promise<(string | null)[]> {
  const path = `/api/boards/${board}/comments/people`;
  const { people } = await client.get(path, boardPeopleSchema);
  return people.map(({ name }) => name).toSorted(byText);
}

it('ZUS-08 AK1: with an account should offer everybody with access except the person itself', async () => {
  const { token } = await createLink(aylin, board, 'comment');
  await joinedGuest(server.url, token, 'Robin');

  const names = await mentionable(jonas);

  expect(names).toEqual(['Aylin Torun', 'Emil Brandstetter', 'Lotte Winkelried', 'Robin']);
});

it('ZUG-06 AK2: with a guest should offer only people who are on the board', async () => {
  const { token } = await createLink(aylin, board, 'comment');
  const guest = await joinedGuest(server.url, token, 'Robin');
  const alone = await mentionable(guest);
  const connection = await LiveConnection.join(jonas, board);

  await expect.poll(() => mentionable(guest)).toEqual(['Jonas Perlich']);

  connection.socket.terminate();
  expect(alone).toEqual([]);
});

it('ZUS-08 AK1: with the right to view only should offer nobody', async () => {
  const answer = await emil.request('GET', `/api/boards/${board}/comments/people`);

  expect(problemOf(answer)).toBe('forbidden');
});

it('ZUG-06 AK2: with a guest mentioned should show the guest only the own notification', async () => {
  const { token } = await createLink(aylin, board, 'comment');
  const guest = await joinedGuest(server.url, token, 'Robin');
  const { person } = await guest.get('/api/me', meSchema);

  const thread = await startThread(aylin, board, saying('Look', person.id));

  expect(await notificationsOf(guest)).toMatchObject({
    unread: 1,
    items: [{ kind: 'mention', target: { thread: thread.id } }],
  });
});

it('ZUG-06 AK2: with comments of people who are not here should tell a guest their names and no others', async () => {
  const thread = await startThread(jonas, board, saying('Who brings the ladder?'));
  await reply(lotte, board, thread.id, saying('I do'));
  const { token } = await createLink(aylin, board, 'comment');
  const guest = await joinedGuest(server.url, token, 'Robin');

  const { threads, people } = await commentsOf(guest, board);

  const nameOf = new Map(people.map(({ id, name }) => [id, name]));
  expect(threads[0]?.comments.map(({ author }) => nameOf.get(author))).toEqual([
    'Jonas Perlich',
    'Lotte Winkelried',
  ]);
  expect(people).toHaveLength(2);
});

it('ZUG-06 AK3: with the comment of a guest should name and mark the guest', async () => {
  const { token } = await createLink(aylin, board, 'comment');
  const guest = await joinedGuest(server.url, token, 'Robin');

  await startThread(guest, board, saying('Hello'));

  expect((await commentsOf(aylin, board)).people).toMatchObject([
    { name: 'Robin', label: 'guest' },
  ]);
});

it('ZUS-08 AK3: with a kind switched off by a guest should not notify the guest', async () => {
  const { token } = await createLink(aylin, board, 'comment');
  const guest = await joinedGuest(server.url, token, 'Robin');
  const { person, preferences } = await guest.get('/api/me', meSchema);
  await guest.request('PATCH', '/api/me/preferences', {
    body: { notifications: { ...preferences.notifications, mention: false } },
  });

  await startThread(aylin, board, saying('Look', person.id));

  expect((await notificationsOf(guest)).unread).toBe(0);
});
