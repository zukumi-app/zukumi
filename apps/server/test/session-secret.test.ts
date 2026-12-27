import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Sessions } from '../src/identity/sessions.ts';
import type { Client } from './support/client.ts';
import { startServer, type TestServer } from './support/server.ts';

let server: TestServer;
let mira: Client;

beforeAll(async () => {
  server = await startServer();
  mira = await server.signIn('mira');
});

afterAll(async () => {
  await server.close();
});

async function secretOf({ cookie }: Client): Promise<string> {
  const session = await server.app.get(Sessions).resolve(cookie.split('=')[1] ?? '');
  if (session === null) throw new Error('The session is not valid');
  return session.secret.toString('hex');
}

it('WRK-05 AK2: with the same session should always lead to the same secret', async () => {
  const secrets = [await secretOf(mira), await secretOf(mira)];

  expect(secrets[0]).toMatch(/^[0-9a-f]{64}$/);
  expect(secrets[1]).toBe(secrets[0]);
});

it('WRK-05 AK2: with a new sign-in of the same person should lead to another secret', async () => {
  const again = await server.signIn('mira');

  expect(await secretOf(again)).not.toBe(await secretOf(mira));
});

it('WRK-05 AK2: with everything stored about sessions should not contain the secret', async () => {
  const secret = await secretOf(mira);

  const { rows } = await sql<{ row: string }>`
    select session::text as row from session
  `.execute(server.database);

  expect(rows.length).toBeGreaterThan(0);
  expect(rows.filter(({ row }) => row.includes(secret))).toEqual([]);
});
