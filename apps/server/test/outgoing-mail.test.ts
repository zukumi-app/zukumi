import { setTimeout as pause } from 'node:timers/promises';
import type { Id } from '@zukumi/model';
import { meSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Client } from './support/client.ts';
import { countRows } from './support/keeper.ts';
import { invite, letPass, openPost, startWithMail, type Post } from './support/mail.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { ask, createBoard, createTeam, putMember } from './support/teams.ts';

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
const emil = accountOf('emil');
let post: Post;
let server: TestServer;
let aylin: Client;
let board: Id;

beforeEach(async () => {
  post = await openPost();
  server = await startWithMail(post.configuration);
  aylin = await server.signIn('aylin');
  board = await aylin.createBoard('Secret plans');
});

afterEach(async () => {
  await server.close();
  await post.close();
});

const waiting = (): Promise<number> => countRows(server.database, 'outgoing_mail');
const settled = () => vi.waitUntil(async () => (await waiting()) === 0, { timeout: 5000 });
const until = (command: string, count: number) =>
  vi.waitUntil(() => post.count(command) === count, { timeout: 5000 });
/** Longer than the server takes to look for mail that is due. */
const aWhile = () => pause(700);

async function withdraw(): Promise<void> {
  await server.database.deleteFrom('board_access').where('account_id', '=', emil).execute();
}

it('ZUG-05: with an invitation should send one mail that names the person and not the board', async () => {
  await invite(aylin, board, 'emil');
  await settled();

  const [mail, ...others] = post.mails();
  expect(others).toEqual([]);
  expect(mail?.to).toBe('To: <emil@example.org>');
  expect(mail?.text).toContain('Aylin');
  expect(mail?.text).toContain(`${server.url}/boards/${board}`);
  expect(mail?.text).not.toContain('Secret plans');
  const kept = await server.database.selectFrom('sent_mail').selectAll().execute();
  expect(JSON.stringify(kept)).not.toContain('emil@');
  expect(mail?.id).not.toMatch(new RegExp(`${board}|${emil}`));
});

it('ZUG-05: with a person who reads German should write German', async () => {
  await sql`
    insert into preference (account_id, data, updated_at)
    values (${emil}, '{"language":"de"}', now())
    on conflict (account_id) do update set data = excluded.data
  `.execute(server.database);

  await invite(aylin, board, 'emil');
  await settled();

  expect(post.mails()[0]?.text).toContain('hat Ihnen Zugriff auf ein Board gegeben');
});

it('ZUG-05: without a mail server should not even note a mail', async () => {
  const other = await startServer();
  const client = await other.signIn('aylin');

  await invite(client, await client.createBoard(), 'emil');

  expect(await countRows(other.database, 'outgoing_mail')).toBe(0);
  await other.close();
});

it.each([
  ['no address', { email: null }],
  ['an address nobody has confirmed', { email_confirmed_at: null }],
  ['an address confirmed 91 days ago', { email_confirmed_at: new Date(Date.now() - 91 * dayMs) }],
])('ZUG-05: with %s should send nothing', async (_case, account) => {
  await server.database.updateTable('account').set(account).where('id', '=', emil).execute();

  await invite(aylin, board, 'emil');
  await settled();

  expect(post.count('MAIL')).toBe(0);
});

it.each([
  ['read', sql`update notification set read_at = now()`],
  ['of somebody blocked', sql`update account set blocked_at = now() where id = ${emil}`],
  [
    'by somebody blocked',
    sql`update account set blocked_at = now() where id = ${accountOf('aylin')}`,
  ],
  ['without access any more', sql`delete from board_access where account_id = ${emil}`],
  ['to a board in the trash', sql`update board set trashed_at = now()`],
  [
    'switched off',
    sql`
      insert into preference (account_id, data, updated_at)
      values (${emil}, '{"notifications":{"invited":false}}', now())
      on conflict (account_id) do update set data = excluded.data
    `,
  ],
])(
  'ZUG-05: with an invitation %s before the next attempt should not try again',
  async (...[, change]) => {
    post.answers.set('RCPT', '450 later');
    await invite(aylin, board, 'emil');
    await until('RCPT', 1);

    await change.execute(server.database);
    await letPass(server, 5 * minuteMs);
    await settled();

    expect(post.count('RCPT')).toBe(1);
    expect(await countRows(server.database, 'sent_mail')).toBe(0);
  },
);

it('ZUG-05: with a mail server that asks for patience should try again as the same mail', async () => {
  post.answers.set('content', '451 later');
  await invite(aylin, board, 'emil');
  await until('DATA', 1);
  await aWhile();
  const early = post.count('DATA');

  post.answers.set('content', '250 queued');
  await letPass(server, 5 * minuteMs);
  await settled();

  expect(early).toBe(1);
  const ids = post.mails().map(({ id }) => id);
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(1);
});

it('ZUG-05: with an address the mail server refuses should give up and leave room for another mail', async () => {
  post.answers.set('RCPT', '550 unknown');
  await invite(aylin, board, 'emil');
  await settled();

  post.answers.set('RCPT', '250 ok');
  await withdraw();
  await invite(aylin, board, 'emil');
  await settled();

  expect(post.mails()).toHaveLength(1);
});

it('ZUG-05: with a refused sign-in should let all mails wait for five minutes', async () => {
  post.answers.set('AUTH', '535 no');
  await invite(aylin, board, 'emil');
  await until('AUTH', 1);
  await aWhile();

  post.answers.set('AUTH', '235 welcome');
  await invite(aylin, board, 'jonas');
  await letPass(server, 4 * minuteMs);
  await aWhile();
  const during = post.count('AUTH');
  await letPass(server, minuteMs);
  await settled();

  expect(during).toBe(1);
  expect(post.mails()).toHaveLength(2);
});

it('ZUG-05: with a mail that waits should tell the operator since when', async () => {
  post.answers.set('RCPT', '450 later');
  await invite(aylin, board, 'emil');
  await until('RCPT', 1);
  await sql`update outgoing_mail set created_at = now() - interval '3 hours'`.execute(
    server.database,
  );

  const text = await (await fetch(new URL('/health/metrics', server.url))).text();

  const [, seconds] = /^zukumi_oldest_mail_seconds (\S+)$/m.exec(text) ?? [];
  expect(Math.round(Number(seconds) / 3600)).toBe(3);
});

it('ZUG-05: with a mail server that never takes the mail should give up after a day', async () => {
  post.answers.set('RCPT', '450 later');
  await invite(aylin, board, 'emil');
  await until('RCPT', 1);

  await letPass(server, dayMs);
  await settled();

  expect(post.count('RCPT')).toBe(1);
});

it('ZUG-05: with the same person invited again within a day should send no second mail', async () => {
  await invite(aylin, board, 'emil');
  await settled();

  await withdraw();
  await invite(aylin, board, 'emil');
  await settled();
  const sameDay = post.mails().length;
  await letPass(server, dayMs);
  await withdraw();
  // A new session, because the one from yesterday has ended.
  await invite(await server.signIn('aylin'), board, 'emil');
  await settled();

  expect([sameDay, post.mails().length]).toEqual([1, 2]);
});

it('ZUG-05: with invitations to eleven boards within an hour should send ten mails', async () => {
  const boards = [board];
  while (boards.length < 11) boards.push(await aylin.createBoard());

  for (const each of boards) await invite(aylin, each, 'emil');
  await vi.waitUntil(async () => (await waiting()) === 0, { timeout: 15_000 });

  expect(post.mails()).toHaveLength(10);
});

it('ZUG-05: with two servers should send each mail once', async () => {
  const second = await startWithMail(post.configuration, server.databaseUrl);

  for (const person of ['emil', 'jonas', 'lotte'] as const) await invite(aylin, board, person);
  await settled();

  expect(
    post
      .mails()
      .map(({ to }) => to)
      .toSorted(),
  ).toEqual(['To: <emil@example.org>', 'To: <jonas@example.org>', 'To: <lotte@example.org>']);
  await second.close();
});

it('ZUG-05: with a silent mail server should invite at once, use two connections and end quickly', async () => {
  post.answers.set('AUTH', null);
  const began = performance.now();
  for (const person of ['emil', 'jonas', 'lotte'] as const) await invite(aylin, board, person);
  const invited = performance.now() - began;
  await until('AUTH', 2);
  await aWhile();
  const connections = post.count('AUTH');

  const stopping = performance.now();
  await server.app.close();
  const stopped = performance.now() - stopping;

  expect(connections).toBe(2);
  expect(invited).toBeLessThan(5000);
  expect(stopped).toBeLessThan(5000);
  expect(await waiting()).toBe(3);
});

it('ZUG-05: with an invitation withdrawn while its mail is under way should still count the mail', async () => {
  post.answers.set('content', null);
  await invite(aylin, board, 'emil');
  await until('.', 1);
  await server.database.deleteFrom('notification').execute();

  post.answers.set('content', '250 queued');
  post.release();
  await vi.waitUntil(async () => (await countRows(server.database, 'sent_mail')) === 1);
  await withdraw();
  await invite(aylin, board, 'emil');
  await settled();

  expect(post.mails()).toHaveLength(1);
});

it('ZUG-05: with somebody removed and invited again while the mail is under way should send no second one', async () => {
  post.answers.set('content', null);
  await invite(aylin, board, 'emil');
  await until('.', 1);
  const second = await startWithMail(post.configuration, server.databaseUrl);

  await ask(aylin, 'DELETE', `/api/boards/${board}/access/${emil}`);
  await invite(aylin, board, 'emil');
  await aWhile();
  const attempts = post.count('.');
  post.answers.set('content', '250 queued');
  post.release();
  await settled();
  await second.close();

  expect(attempts).toBe(1);
  expect(post.mails()).toHaveLength(1);
});

it('ZUG-05: with somebody removed and invited again after a failed attempt should send the new mail', async () => {
  post.answers.set('RCPT', '450 later');
  await invite(aylin, board, 'emil');
  await until('RCPT', 1);
  await aWhile();

  await ask(aylin, 'DELETE', `/api/boards/${board}/access/${emil}`);
  post.answers.set('RCPT', '250 ok');
  await invite(aylin, board, 'emil');
  await settled();

  expect(post.mails()).toHaveLength(1);
});

it('ZUG-05: with a second server whose clock is ahead should still send the mail once', async () => {
  post.answers.set('content', null);
  await invite(aylin, board, 'emil');
  await until('.', 1);

  const second = await startWithMail(post.configuration, server.databaseUrl);
  second.advanceTime(10 * minuteMs);
  await aWhile();
  const attempts = post.count('.');
  post.answers.set('content', '250 queued');
  post.release();
  await settled();
  await second.close();

  expect(attempts).toBe(1);
  expect(post.mails()).toHaveLength(1);
});

it('ZUG-05: with an entry removed should send no mail about it, even if the team still gives access', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const shared = await createBoard(aylin, team);
  await sql`update board set member_default = 'view' where id = ${shared}`.execute(server.database);
  post.answers.set('RCPT', '450 later');
  await ask(aylin, 'POST', `/api/boards/${shared}/invitations`, { person: emil, right: 'edit' });
  await until('RCPT', 1);

  await ask(aylin, 'DELETE', `/api/boards/${shared}/access/${emil}`);

  expect(await waiting()).toBe(0);
});

it('ZUG-05: with ten mails to a person still waiting should let the next one wait as well', async () => {
  post.answers.set('RCPT', '452 no space');
  const boards = [board];
  while (boards.length < 11) boards.push(await aylin.createBoard());

  for (const each of boards) await invite(aylin, each, 'emil');
  await vi.waitUntil(
    async () => {
      const { rows } = await sql`select from outgoing_mail where attempts = 0`.execute(
        server.database,
      );
      return rows.length === 0;
    },
    { timeout: 15_000 },
  );
  await aWhile();

  expect(await waiting()).toBe(11);
});

it('ZUG-05: with mail switched off should drop what waits and keep the notice in Zukumi', async () => {
  post.answers.set('RCPT', '450 later');
  await invite(aylin, board, 'emil');
  await until('RCPT', 1);

  const without = await startServer({ databaseUrl: server.databaseUrl });
  await settled();
  await without.close();

  expect(await countRows(server.database, 'sent_mail')).toBe(0);
  expect(await countRows(server.database, 'notification')).toBe(1);
});

it('ZUG-05: with a mail server should tell the page that people hear about invitations by mail', async () => {
  const silent = await startServer();
  const elsewhere = await silent.signIn('aylin');

  const { sendsMail: withServer } = await aylin.get('/api/me', meSchema);
  const { sendsMail: withoutServer } = await elsewhere.get('/api/me', meSchema);

  await silent.close();
  expect([withServer, withoutServer]).toEqual([true, false]);
});
