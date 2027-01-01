import { createServer, type RequestListener, type Server } from 'node:http';
import { afterAll, expect, it } from 'vitest';
import { Client } from '../test/support/client.ts';
import { Observer } from './support/observer.ts';

const board = '00000000-0000-4000-8000-000000000001';

const servers: Server[] = [];

afterAll(() => {
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
});

/** Somebody who asks a server that answers like this. */
async function observerOf(answer: RequestListener): Promise<Observer> {
  const server = createServer(answer);
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The server has no port');
  return new Observer('mira', new Client(`http://127.0.0.1:${String(address.port)}`), board);
}

it.concurrent.each<[string, RequestListener]>([
  ['no answer', () => undefined],
  [
    'only the beginning of an answer',
    (_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' }).write('{');
    },
  ],
])(
  'with %s should fail with the route and keep nothing',
  async (_case, answer) => {
    const observer = await observerOf(answer);

    const asked = observer.ask('GET /api/boards/:board', `/api/boards/${board}`);

    await expect(asked).rejects.toThrow(
      /^mira got no whole answer in time from GET \/api\/boards\/:board$/,
    );
    expect(observer.heard).toEqual([]);
  },
  30_000,
);

it('with a whole answer should keep it', async () => {
  const observer = await observerOf((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' }).end('{"id":1}');
  });

  await expect(observer.ask('GET /api/me', '/api/me')).resolves.toEqual({ id: 1 });

  expect(observer.heard).toHaveLength(1);
});
