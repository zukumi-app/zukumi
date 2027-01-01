import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { expect, it } from 'vitest';
import { Browser } from './support/browser.ts';
import { newNote, transaction } from './support/changes.ts';
import { accountOf } from './support/server.ts';
import {
  askReply,
  askThread,
  commentsOf,
  firstComment,
  pathOf,
  problemOf,
  reply,
  saying,
  somewhere,
  startThread,
} from './support/talk.ts';
import { aylin, board, emil, jonas, lotte, mira, prepareTests } from './comments-setup.ts';

prepareTests();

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

it('ZUS-07 AK3: with a comment changed in another tab meanwhile should refuse the change, but not a repeated one', async () => {
  const thread = await startThread(jonas, board, saying('Before'));
  const change = (text: string) =>
    jonas.request('PATCH', pathOf(board, thread, firstComment(thread)), {
      body: { body: saying(text), from: saying('Before') },
    });
  await change('One tab');

  const refused = await change('Other tab');
  const repeated = await change('One tab');

  expect(problemOf(refused)).toBe('version_mismatch');
  expect(repeated.body).toMatchObject({ comments: [{ body: saying('One tab') }] });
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
