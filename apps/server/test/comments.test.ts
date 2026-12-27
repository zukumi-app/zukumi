import { randomUUID } from 'node:crypto';
import { boardPeopleSchema, limits, meSchema, type Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { Browser } from './support/browser.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import {
  askReply,
  askThread,
  commentsOf,
  firstComment,
  notificationsOf,
  pathOf,
  problemOf,
  reply,
  saying,
  somewhere,
  startThread,
} from './support/talk.ts';

let server: TestServer;
let mira: Client;
let jonas: Client;
let aylin: Client;
let lotte: Client;
let emil: Client;
let board: Id;

beforeAll(async () => {
  server = await startServer();
  [mira, jonas, aylin, lotte, emil] = (await Promise.all(
    (['mira', 'jonas', 'aylin', 'lotte', 'emil'] as const).map((person) => server.signIn(person)),
  )) as [Client, Client, Client, Client, Client];
});

/** Aylin's board. Jonas may comment, Lotte is a guest who may comment, Emil may only look. */
beforeEach(async () => {
  // Counts per minute, and every test starts with the same people.
  server.advanceTime(61_000);
  board = await aylin.createBoard('Planning');
  await aylin.share(board, accountOf('jonas'), 'comment');
  await aylin.share(board, accountOf('lotte'), 'comment');
  await aylin.share(board, accountOf('emil'), 'view');
});

afterAll(async () => {
  await server.close();
});

/** As if the round had been started, without depending on the way it is started. */
async function startRound(): Promise<void> {
  await sql`
    insert into round (id, board_id, rect, pointers_at, names, others, starts_at)
    values (
      gen_random_uuid(), ${board}, '{"x":0,"y":0,"width":100,"height":100}', '{"x":0,"y":0}',
      'shown', 'count', now()
    )
  `.execute(server.database);
}

/** Without the server, which would refuse so many at once. Each belongs to a thread of its own. */
async function fillWithComments(like: Id, count: number, text = 'x'.repeat(4_000)): Promise<void> {
  await sql`
    with thread as (
      insert into comment_thread (id, board_id, place, created_at, version)
      select gen_random_uuid(), board_id, place, created_at, version
      from comment_thread cross join generate_series(1, ${count}) where id = ${like}
      returning id
    )
    insert into comment (id, thread_id, author_id, body, created_at)
    select gen_random_uuid(), id, ${accountOf('jonas')}::uuid,
      ${JSON.stringify([{ type: 'text', text }])}::jsonb, now()
    from thread
  `.execute(server.database);
}

async function addNote(): Promise<{ browser: Browser; note: Id }> {
  const browser = await Browser.open(aylin, board);
  const note = randomUUID();
  const creation = transaction(newNote(note));
  browser.submit(creation);
  await expect.poll(() => browser.results.has(creation.id)).toBe(true);
  return { browser, note };
}

it('ZUS-07 AK1: with a comment at a place should show it to everybody on the board', async () => {
  const thread = await startThread(jonas, board, saying('Too late?'));

  const seen = await commentsOf(emil, board);

  expect(seen.threads).toEqual([thread]);
  expect(thread).toMatchObject({ anchor: somewhere, isResolved: false });
  expect(thread.comments).toMatchObject([
    { author: accountOf('jonas'), isEdited: false, body: saying('Too late?') },
  ]);
  expect(seen.people.map(({ name }) => name)).toEqual(['Jonas Perlich']);
});

it('ZUS-07 AK1: with the same request again should change nothing', async () => {
  const ids = { id: randomUUID(), comment: randomUUID() };
  const first = await askThread(jonas, board, saying('Once'), ids);

  const second = await askThread(jonas, board, saying('Once'), ids);

  expect(second.body).toEqual(first.body);
  expect((await commentsOf(jonas, board)).threads).toHaveLength(1);
});

it('ZUS-07 AK1: with the id of a thread of somebody else should refuse it', async () => {
  const { id } = await startThread(aylin, board, saying('Mine'));

  const answer = await askThread(jonas, board, saying('Also mine'), { id });

  expect(problemOf(answer)).toBe('id_taken');
});

it('ZUS-07 AK2: with the object deleted and brought back should hide and show the comment', async () => {
  const { browser, note } = await addNote();
  const thread = await startThread(jonas, board, saying('Why?'), { type: 'object', object: note });
  const deletion = transaction({ op: 'delete', object: note });
  browser.submit(deletion);
  await expect.poll(() => browser.results.has(deletion.id)).toBe(true);
  const hidden = await commentsOf(jonas, board);
  const refused = await askReply(jonas, board, thread.id, saying('Still?'));
  browser.submit(transaction({ op: 'restore', object: note }));

  await expect.poll(async () => (await commentsOf(jonas, board)).threads).toEqual([thread]);

  expect(hidden).toEqual({ threads: [], people: [], readUntil: {} });
  expect(problemOf(refused)).toBe('not_found');
});

it('ZFL-09 AK3: with a protected note should take comments about it', async () => {
  const { browser, note } = await addNote();
  const protection = transaction({ op: 'set', object: note, props: { protected: true } });
  browser.submit(protection);
  await expect.poll(() => browser.results.has(protection.id)).toBe(true);

  const thread = await startThread(jonas, board, saying('Why?'), { type: 'object', object: note });

  expect((await commentsOf(emil, board)).threads).toEqual([thread]);
});

it('ZUS-07 AK1: with an object that is not on the board should refuse the comment', async () => {
  const anchor = { type: 'object', object: randomUUID() } as const;

  const answer = await askThread(jonas, board, saying('Where?'), { anchor });

  expect(problemOf(answer)).toBe('not_found');
});

it('ZUS-07 AK3: with a reply should add it at the end', async () => {
  const { id } = await startThread(jonas, board, saying('Too late?'));

  const thread = await reply(aylin, board, id, saying('No'));

  expect(thread.comments.map(({ body }) => body)).toEqual([saying('Too late?'), saying('No')]);
});

it('ZUS-07 AK3: with an own comment edited should show the new text and that it was edited', async () => {
  const thread = await startThread(jonas, board, saying('To late?'));

  const { body } = await jonas.request('PATCH', pathOf(board, thread, firstComment(thread)), {
    body: { body: saying('Too late?') },
  });

  expect(body).toMatchObject({ comments: [{ isEdited: true, body: saying('Too late?') }] });
});

it('ZUS-07 AK3: with the comment of somebody else should let nobody edit it', async () => {
  const thread = await startThread(jonas, board, saying('Mine'));

  const answer = await aylin.request('PATCH', pathOf(board, thread, firstComment(thread)), {
    body: { body: saying('Changed') },
  });

  expect(problemOf(answer)).toBe('forbidden');
});

it('ZUS-07 AK3: with the last comment deleted should hide the thread until it is restored', async () => {
  const thread = await startThread(jonas, board, saying('Oops'));
  const path = pathOf(board, thread, firstComment(thread));
  await jonas.request('DELETE', path);
  const deleted = await commentsOf(aylin, board);

  const { status } = await jonas.request('POST', `${path}/restore`);

  expect(deleted.threads).toEqual([]);
  expect(status).toBe(200);
  expect((await commentsOf(aylin, board)).threads).toMatchObject([
    { id: thread.id, comments: [{ body: saying('Oops') }] },
  ]);
});

it('ZUS-07 AK3: with one of several comments deleted should no longer deliver its text', async () => {
  const thread = await startThread(jonas, board, saying('Secret slip'));
  await reply(aylin, board, thread.id, saying('What?'));

  await jonas.request('DELETE', pathOf(board, thread, firstComment(thread)));

  const { body } = await aylin.request('GET', `/api/boards/${board}/comments`);
  expect(body).toMatchObject({
    threads: [{ comments: [{ body: null }, { body: saying('What?') }] }],
  });
  expect(JSON.stringify(body)).not.toContain('Secret slip');
});

it('ZUS-07 AK3: with full access should delete the comment of somebody else', async () => {
  const thread = await startThread(jonas, board, saying('Rude'));

  const { status } = await aylin.request('DELETE', pathOf(board, thread, firstComment(thread)));

  expect(status).toBe(204);
  expect((await commentsOf(jonas, board)).threads).toEqual([]);
});

it('ZUS-07 AK3: with a comment deleted by the owner should not let the author restore it', async () => {
  const thread = await startThread(jonas, board, saying('Rude'));
  const path = pathOf(board, thread, firstComment(thread));
  await aylin.request('DELETE', path);

  const answer = await jonas.request('POST', `${path}/restore`);

  expect(problemOf(answer)).toBe('forbidden');
});

it('ZUS-07 AK3: with a thread resolved and reopened should show both', async () => {
  const thread = await startThread(jonas, board, saying('Done?'));
  const path = `${pathOf(board, thread)}/resolved`;

  const resolved = await lotte.request('PUT', path, { body: { isResolved: true } });
  const reopened = await jonas.request('PUT', path, { body: { isResolved: false } });

  expect(resolved.body).toMatchObject({ isResolved: true });
  expect(reopened.body).toMatchObject({ isResolved: false });
});

it('ZUS-07 AK6: with a thread read should tell only the person itself', async () => {
  const thread = await startThread(jonas, board, saying('Look'));
  const until = thread.comments[0]?.at;

  await aylin.request('PUT', `${pathOf(board, thread)}/read`, { body: { until } });

  expect((await commentsOf(aylin, board)).readUntil).toEqual({ [thread.id]: until });
  expect((await commentsOf(jonas, board)).readUntil).toEqual({});
});

it('ZUS-07 AK6: with an older mark arriving later should keep the newer one', async () => {
  const thread = await startThread(jonas, board, saying('Look'));
  const until = thread.comments[0]?.at;
  const path = `${pathOf(board, thread)}/read`;
  await aylin.request('PUT', path, { body: { until } });

  await aylin.request('PUT', path, { body: { until: '2026-01-01T00:00:00Z' } });

  expect((await commentsOf(aylin, board)).readUntil).toEqual({ [thread.id]: until });
});

it('ZUG-11 AK1: with the right to view should read but not write', async () => {
  const thread = await startThread(jonas, board, saying('Look'));
  const path = pathOf(board, thread);
  const comment = `${path}/${firstComment(thread)}`;

  const answers = await Promise.all([
    askThread(emil, board, saying('Me too')),
    askReply(emil, board, thread.id, saying('Me too')),
    emil.request('PATCH', comment, { body: { body: saying('Changed') } }),
    emil.request('DELETE', comment),
    emil.request('POST', `${comment}/restore`),
    emil.request('PUT', `${path}/resolved`, { body: { isResolved: true } }),
  ]);

  expect(answers.map(problemOf)).toEqual(answers.map(() => 'forbidden'));
  expect((await commentsOf(emil, board)).threads).toEqual([thread]);
});

it('ZUG-11 AK1: with no access should not even learn that there are comments', async () => {
  const thread = await startThread(aylin, board, saying('Internal'));
  const path = pathOf(board, thread);

  const answers = await Promise.all([
    mira.request('GET', `/api/boards/${board}/comments`),
    askThread(mira, board, saying('Hello')),
    askReply(mira, board, thread.id, saying('Hello')),
    mira.request('PUT', `${path}/read`, { body: { until: new Date().toISOString() } }),
  ]);

  expect(answers.map(problemOf)).toEqual(answers.map(() => 'not_found'));
});

it('ZUG-11 AK1: with a thread of another board in the address should not find it', async () => {
  const other = await jonas.createBoard();
  const thread = await startThread(aylin, board, saying('Internal'));

  const answer = await askReply(jonas, other, thread.id, saying('Hello'));

  expect(problemOf(answer)).toBe('not_found');
});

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
  const { notifications } = (
    (await lotte.request('GET', '/api/me')).body as {
      preferences: { notifications: Record<string, boolean> };
    }
  ).preferences;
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
  return people.map(({ name }) => name).toSorted();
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

it('ZUS-07 AK5: with a hidden round should refuse every change and keep comments readable', async () => {
  const thread = await startThread(jonas, board, saying('Before the round'));
  const comment = firstComment(thread);
  await startRound();

  const answers = await Promise.all([
    askThread(jonas, board, saying('New')),
    askReply(jonas, board, thread.id, saying('Reply')),
    jonas.request('PATCH', pathOf(board, thread, comment), { body: { body: saying('Edited') } }),
    jonas.request('PUT', `${pathOf(board, thread)}/resolved`, { body: { isResolved: true } }),
    jonas.request('DELETE', pathOf(board, thread, comment)),
  ]);

  expect(answers.map(problemOf)).toEqual(Array(5).fill('round_running'));
  expect((await commentsOf(emil, board)).threads).toEqual([thread]);
});

it('ZUS-07 AK5: with a hidden round should notify nobody about a refused mention', async () => {
  const before = await notificationsOf(jonas);
  await startRound();

  await askThread(aylin, board, saying('Look', accountOf('jonas')));

  expect(await notificationsOf(jonas)).toEqual(before);
});

it('ZUS-07 AK5: with a comment saved before the round and sent again should confirm it', async () => {
  const ids = { id: randomUUID(), comment: randomUUID() };
  const first = await askThread(jonas, board, saying('Once'), ids);
  await startRound();

  const second = await askThread(jonas, board, saying('Once'), ids);

  expect(second.body).toEqual(first.body);
});

it('with a board full of comments should refuse more until one is deleted', async () => {
  const thread = await startThread(jonas, board, saying('Room for one'));
  const comment = firstComment(thread);
  const deleted = await reply(jonas, board, thread.id, saying('Deleted'));
  const last = deleted.comments.at(-1)?.id ?? '';
  await jonas.request('DELETE', pathOf(board, thread, last));
  await fillWithComments(thread.id, 480);

  const answers = [
    await askThread(jonas, board, saying('x'.repeat(4_000))),
    await askReply(jonas, board, thread.id, saying('x'.repeat(4_000))),
    await jonas.request('PATCH', pathOf(board, thread, comment), {
      body: { body: saying('x'.repeat(4_000)) },
    }),
    await jonas.request('POST', `${pathOf(board, thread, last)}/restore`),
  ];
  await sql`
    update comment set deleted_at = now(), deleted_by = author_id
    where id in (
      select comment.id from comment join comment_thread as thread on thread.id = thread_id
      where board_id = ${board} and comment.id not in (${comment}, ${last}) limit 10
    )
  `.execute(server.database);
  const afterwards = await askThread(jonas, board, saying('x'.repeat(4_000)));

  expect(answers.map(problemOf)).toEqual(Array(4).fill('quota_exceeded'));
  expect(afterwards.status).toBe(201);
});

it('with many short comments should count each like a longer one', async () => {
  const thread = await startThread(jonas, board, saying('Short'));
  await fillWithComments(thread.id, 9_000, 'x');

  const answer = await askReply(jonas, board, thread.id, saying('x'));

  expect(problemOf(answer)).toBe('quota_exceeded');
});

it('with 60 comments in a minute should refuse the next one', async () => {
  const { id } = await startThread(jonas, board, saying('1'));
  for (let count = 2; count <= 60; count += 1) {
    await reply(jonas, board, id, saying(String(count)));
  }

  const answer = await askReply(jonas, board, id, saying('61'));

  expect(problemOf(answer)).toBe('rate_limited');
});
