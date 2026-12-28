import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { accountOf } from './support/server.ts';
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
  startThread,
} from './support/talk.ts';
import { aylin, board, emil, jonas, prepareTests, server } from './comments-setup.ts';

prepareTests();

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
