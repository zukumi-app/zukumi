import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { repeat } from './support/batches.ts';
import type { Answer, Client } from './support/client.ts';
import { codeOf } from './support/guests.ts';
import { startServer, type TestServer } from './support/server.ts';

let server: TestServer;
const report = { requestId: randomUUID(), browser: 'Firefox 151', version: '1.0.0' };

beforeAll(async () => {
  server = await startServer();
});

afterEach(() => {
  vi.restoreAllMocks();
  server.advanceTime(60 * 60_000);
});

afterAll(async () => {
  await server.close();
});

function send(client: Client, body: unknown = report): Promise<Answer> {
  return client.request('POST', '/api/problems', { body });
}

it('PER-08 AK2: with a problem reported should log what helps and neither person nor board', async () => {
  const warn = vi.spyOn(Logger.prototype, 'warn');
  const aylin = await server.signIn('aylin');

  const { status, body } = await send(aylin);

  expect([status, body]).toEqual([204, undefined]);
  expect(warn.mock.calls).toEqual([
    [
      'problem reported',
      { failedRequestId: report.requestId, browser: 'Firefox 151', version: '1.0.0' },
    ],
  ]);
});

it.each([
  ['a line break, which could imitate a second line of the log', { browser: 'a\nb' }],
  ['a name that is too long', { browser: 'x'.repeat(101) }],
  ['something else', { board: randomUUID() }],
])('with a report that contains %s should refuse it', async (_case, change) => {
  const client = await server.signIn('jonas');

  const answer = await send(client, { ...report, ...change });

  expect([answer.status, codeOf(answer)]).toEqual([400, 'invalid_request']);
});

it('with ten reports of one person within an hour should refuse the next one', async () => {
  const [client, other] = await Promise.all([server.signIn('mira'), server.signIn('emil')]);
  await repeat(10, () => send(client));

  const [refused, accepted] = [await send(client), await send(other)];

  expect([refused.status, codeOf(refused)]).toEqual([429, 'rate_limited']);
  expect(accepted.status).toBe(204);
});
