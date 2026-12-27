import { once } from 'node:events';
import { createServer } from 'node:net';

/** For servers that have to know their own address before they listen. */
export async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  server.close();
  await once(server, 'close');
  if (address === null || typeof address === 'string') throw new Error('No port assigned');
  return address.port;
}
