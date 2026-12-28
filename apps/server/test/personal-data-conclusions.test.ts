import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { beforeAll, expect, it } from 'vitest';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { dataFileSchema, dataPathOf, type DataFile } from './support/data-file.ts';
import { acceptLink, createLink } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer } from './support/server.ts';

let own: DataFile;
let forAdministration: DataFile;

async function changeInEveryWay(member: Client, board: Id, note: Id): Promise<void> {
  for (const [method, target, body] of [
    ['PATCH', '', { name: 'Renamed' }],
    ['POST', '/versions', { name: 'First' }],
    ['PUT', '/workshop/moderator', { person: accountOf('aylin') }],
    ['POST', `/objects/${note}/hide`, undefined],
  ] as const) {
    const { status } = await member.request(method, `/api/boards/${board}${target}`, {
      headers: { 'if-match': '"1"' },
      ...(body !== undefined && { body }),
    });
    if (status >= 300) throw new Error(`${method} ${target} failed with ${String(status)}`);
  }
}

/** Aylin has used a link. She has renamed an own board, moderates it, hides a note and keeps a version. */
beforeAll(async () => {
  const separate = await startServer();
  const [administrator, member] = await Promise.all([
    separate.signIn('mira'),
    separate.signIn('aylin'),
  ]);
  const { token } = await createLink(administrator, await administrator.createBoard(), 'view');
  await acceptLink(member, token);
  const personal = await member.createBoard();
  const note = randomUUID();
  const live = await LiveConnection.join(member, personal);
  live.send({ type: 'transactions', transactions: [transaction(newNote(note))] });
  await live.next('results');
  live.socket.close();
  await changeInEveryWay(member, personal, note);
  const path = dataPathOf(accountOf('aylin'));
  own = await member.get('/api/me/data', dataFileSchema);
  forAdministration = await administrator.get(path, dataFileSchema);
  await separate.close();
});

it.each([
  ...['sessions', 'ownBoards', 'createdBoards', 'usedLinks'],
  ...['facilitatedBoards', 'hiddenContents', 'boardEvents', 'versions'],
])(
  'VWC-04 AK2: with %s should give them to the person, and only name the section to the administration',
  (section) => {
    expect(own.data[section]).not.toEqual([]);
    expect(own.data[section]).toBeDefined();
    expect(forAdministration.data).not.toHaveProperty(section);
    expect(forAdministration.withheld?.sections).toContain(section);
  },
);
