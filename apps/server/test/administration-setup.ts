import {
  meSchema,
  type Me,
  accountPageSchema,
  auditPageSchema,
  type AccountRow,
  type AuditEvent,
} from '@zukumi/model/service';
import { afterEach, beforeEach } from 'vitest';
import type { Answer, Client } from './support/client.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

export const hour = 60 * 60 * 1000;
export let server: TestServer;
/** Owner of the organization. */
export let mira: Client;
/** Administrator. */
export let jonas: Client;
export let aylin: Client;

export function pathOf(person: Person, rest = ''): string {
  return `/api/organization/accounts/${accountOf(person)}${rest}`;
}

export async function rowOf(person: Person): Promise<AccountRow | undefined> {
  const { items } = await mira.get('/api/organization/accounts', accountPageSchema);
  return items.find((row) => row.person.id === accountOf(person));
}

export function changeRole(client: Client, person: Person, role: string): Promise<Answer> {
  return client.request('PATCH', pathOf(person), { body: { role } });
}

export async function eventsOf(action: string): Promise<AuditEvent[]> {
  const { items } = await mira.get(`/api/organization/audit?action=${action}`, auditPageSchema);
  return items;
}

export async function changeSettings(client: Client, patch: object, version = 0): Promise<Answer> {
  return client.request('PATCH', '/api/organization', {
    headers: { 'if-match': `"${String(version)}"` },
    body: patch,
  });
}

/** Has to be called at the top of every file with tests. */
export function prepareTests(): void {
  beforeEach(async () => {
    server = await startServer();
    [mira, jonas, aylin] = await Promise.all([
      server.signIn('mira'),
      server.signIn('jonas'),
      server.signIn('aylin'),
    ]);
  });

  afterEach(async () => {
    await server.close();
  });
}

export function meOf(...clients: Client[]): Promise<Me[]> {
  return Promise.all(clients.map((client) => client.get('/api/me', meSchema)));
}
