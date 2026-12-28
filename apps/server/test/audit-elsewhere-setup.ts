import { randomUUID } from 'node:crypto';
import { emptyTextField, idSchema, kinds, type Id } from '@zukumi/model';
import type { TemplateAudience } from '@zukumi/model/service';
import { afterEach, beforeEach } from 'vitest';
import { z } from 'zod';
import { Documents } from '../src/document/documents.ts';
import { resetDeletionOffer } from './support/account-deletion.ts';
import { idIn, type Answer, type Client } from './support/client.ts';
import { createLink } from './support/guests.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

export type Ask = () => Promise<{ readonly status: number }>;

export let server: TestServer;
/** Owner of the organization. */
export let mira: Client;
export let aylin: Client;

/** Sends what a later request needs. Returns the id in the answer, if there is one. */
export async function made(
  client: Client,
  method: string,
  path: string,
  body?: unknown,
): Promise<Id> {
  const answer = await client.request(method, path, { body });
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${String(answer.status)}`);
  const something = z.object({ id: idSchema }).safeParse(answer.body);
  return something.success ? something.data.id : '';
}

export const look = { name: 'Club', color: 'ocean', sign: 'leaf' };
export const newTeam = (): Promise<Id> => made(aylin, 'POST', '/api/teams', look);
export const newProject = (team: Id): Promise<Id> =>
  made(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
export const accountPath = (person: Person, rest = ''): string =>
  `/api/organization/accounts/${accountOf(person)}${rest}`;
export const newKey = (): Record<string, string> => ({ 'idempotency-key': randomUUID() });
export const linkToken = async (): Promise<string> =>
  (await createLink(aylin, await aylin.createBoard())).token;

/** Nothing can be saved from an empty board. */
export async function boardWithNote(client: Client): Promise<Id> {
  const [board, id] = [await client.createBoard(), randomUUID()];
  const props = { ...kinds.note.defaults(), x: 0, y: 0, order: 'V00000' };
  const note = { id, kind: 'note', props, texts: { text: emptyTextField(id) } } as const;
  await server.app
    .get(Documents)
    .change(board, () =>
      Promise.resolve({ operations: [{ op: 'put', object: note }], result: null }),
    );
  return board;
}

export const saveTemplate = (
  client: Client,
  board: Id,
  audience: TemplateAudience = { type: 'personal' },
): Promise<Answer> =>
  client.request('POST', '/api/own-templates', {
    headers: newKey(),
    body: { board, frame: null, name: 'Plans', audience },
  });

export async function deletionOfTemplate(
  client: Client,
  audience?: TemplateAudience,
): Promise<Ask> {
  const { status, body } = await saveTemplate(client, await boardWithNote(client), audience);
  if (status !== 201) throw new Error(`The template was refused with ${String(status)}`);
  return () => client.request('DELETE', `/api/own-templates/${idIn({ body })}`);
}

/** Has to be called at the top of every file with tests. */
export function prepareTests(): void {
  beforeEach(async () => {
    server = await startServer();
    [mira, aylin] = await Promise.all([server.signIn('mira'), server.signIn('aylin')]);
  });

  afterEach(async () => {
    resetDeletionOffer();
    await server.close();
  });
}
