import type { Id } from '@zukumi/model';
import {
  boardSharingSchema,
  invitationSchema,
  meSchema,
  type BoardSharing,
  type Invitation,
} from '@zukumi/model/service';
import { Client, type Answer } from './client.ts';
import { fromNewAddress } from './guests.ts';
import { startServer, type TestServer } from './server.ts';

export let server: TestServer;

export let aylin: Client;

export let jonas: Client;

/** Server of its own on the same data, for tests that move the clock by days. */
export async function withOwnClock<T>(test: (own: TestServer) => Promise<T>): Promise<T> {
  const own = await startServer({ databaseUrl: server.databaseUrl });
  try {
    return await test(own);
  } finally {
    await own.close();
  }
}

export function sharingOf(board: Id): Promise<BoardSharing> {
  return aylin.get(`/api/boards/${board}/links`, boardSharingSchema);
}

export function openLink(client: Client, token: string): Promise<Answer> {
  return client.request('POST', '/api/invitations', { body: { token }, headers: fromNewAddress() });
}

export async function look(client: Client, token: string): Promise<Invitation> {
  return invitationSchema.parse((await openLink(client, token)).body);
}

export function stranger(): Client {
  return new Client(server.url);
}

export function revoke(board: Id, link: Id): Promise<Answer> {
  return aylin.request('DELETE', `/api/boards/${board}/links/${link}`);
}

export function replace(board: Id, link: Id): Promise<Answer> {
  return aylin.request('POST', `/api/boards/${board}/links/${link}/replace`);
}

export async function idOf(client: Client): Promise<Id> {
  return (await client.get('/api/me', meSchema)).person.id;
}

export async function setUp(): Promise<void> {
  server = await startServer();
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
}

export function reset(): void {
  // The limit of requests per person starts over.
  server.advanceTime(60_000);
}

export async function tearDown(): Promise<void> {
  await server.close();
}
