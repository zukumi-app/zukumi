import { createHash, randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import type { NoteOrigin } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Client } from '../test/support/client.ts';
import { LiveConnection } from '../test/support/live.ts';
import { hiddenNote, save } from '../test/support/rounds.ts';
import { accountOf, signIn } from '../test/support/server.ts';
import { Scene, writingPerson } from './support/scene.ts';
import { everythingStored, formsOf } from './support/storage.ts';
import { tracesOf, type Heard } from './support/traces.ts';

const person = accountOf(writingPerson);
let scene: Scene;
let opened: LiveConnection[] = [];

beforeEach(async () => {
  scene = await Scene.create();
  await scene.startRound({ names: 'anonymous', others: 'count', where: 'board' });
});

afterEach(async () => {
  for (const { socket } of opened) socket.terminate();
  opened = [];
  await scene.close();
});

async function openTab(client: Client): Promise<LiveConnection> {
  const tab = await LiveConnection.join(client, scene.board);
  opened.push(tab);
  return tab;
}

/** Two notes, both written in two tabs, one of which has been loaded again. */
async function writeInTabs(client: Client): Promise<Id[]> {
  const tabs = [await openTab(client), await openTab(client)] as const;
  const writers: Id[] = [];
  for (const x of [100, 600]) {
    const note = hiddenNote(scene.round, { place: { x, y: 100 } });
    const [one, other, again] = [randomUUID(), randomUUID(), randomUUID()];
    const after = { writer: one, version: 1 };
    const steps: [LiveConnection, NoteOrigin][] = [
      [tabs[0], { writer: one, base: 0 }],
      [tabs[0], { writer: again, base: 0, after }],
      [tabs[1], { writer: other, base: 2 }],
    ];
    for (const [index, [tab, origin]] of steps.entries()) {
      const { status } = await save(tab, { ...note, version: index + 1 }, origin);
      if (status !== 'saved') throw new Error(`The hidden note was not saved: ${status}`);
    }
    writers.push(again, other);
  }
  return writers;
}

/**
 * Everybody hears the random ids of the connections, where a part of a writer would be found by chance.
 * Only these whole ids are taken out, and never one that is a writer.
 */
function withoutConnections(heard: readonly Heard[], writers: readonly Id[]): Heard[] {
  const connections = opened
    .flatMap((tab) => tab.of('welcome'))
    .flatMap(({ connection, people }) => [connection, ...people.map((each) => each.connection)])
    .filter((id) => !writers.includes(id));
  return heard.map((each) => ({
    ...each,
    text: connections.reduce((text, id) => text.replaceAll(id, '<connection>'), each.text),
  }));
}

async function sessionHashes(): Promise<string[]> {
  const rows = await scene.database
    .selectFrom('session')
    .select('token_hash')
    .where('account_id', '=', person)
    .execute();
  return rows.map((row) => row.token_hash.toString('hex'));
}

it('WRK-05 AK2: with notes written in several tabs and sessions should keep every writer in one row and tell nobody', async () => {
  const writers = [
    ...(await writeInTabs(await signIn(scene.owner.url, writingPerson))),
    ...(await writeInTabs(await signIn(scene.owner.url, writingPerson))),
  ];

  const rows = await everythingStored(scene.database);

  const places = writers.map((writer) => rows.filter(({ text }) => text.includes(writer)));
  expect(places.map((found) => found.map(({ table }) => table))).toEqual(
    writers.map(() => ['hidden_note']),
  );
  const heard = opened.flatMap(({ messages }) =>
    messages.map((message) => ({ at: 0, channel: 'own tab', text: JSON.stringify(message) })),
  );
  const others = withoutConnections([...scene.heard, ...heard], writers);
  expect(writers.flatMap((writer) => tracesOf(writer, others))).toEqual([]);
});

it('WRK-05 AK2: with a note written in several tabs should store nothing about the person, the session or the time', async () => {
  await writeInTabs(await signIn(scene.owner.url, writingPerson));

  const { rows } = await sql<{ text: string }>`
    select note::text as text from hidden_note as note
  `.execute(scene.database);

  const known = [
    person,
    ...formsOf(person).map((form) => form.toString('hex')),
    createHash('sha256').update(person).digest('hex'),
    ...(await sessionHashes()),
  ];
  const stored = rows.map(({ text }) => text).join('\n');
  expect(rows).toHaveLength(2);
  expect(known.filter((each) => stored.includes(each))).toEqual([]);
  expect(/\d{4}-\d{2}-\d{2}[ T]\d{2}:/.exec(stored)).toBeNull();
});

it('WRK-05 AK2: with another session of the same person sending the note and its writer should only refuse', async () => {
  const [before, after] = [
    await openTab(await signIn(scene.owner.url, writingPerson)),
    await openTab(await signIn(scene.owner.url, writingPerson)),
  ];
  const note = hiddenNote(scene.round);
  const origin = { writer: randomUUID(), base: 0 };
  await save(before, note, origin);
  const stored = async () =>
    (await everythingStored(scene.database)).filter(({ text }) => text.includes(note.id));
  const rows = await stored();

  const answers = [
    await save(after, note, origin),
    await save(after, { ...note, version: 2 }, { ...origin, base: 1 }),
  ];

  expect(answers).toEqual(
    [1, 2].map((version) => ({ id: note.id, version, status: 'forbidden', place: null })),
  );
  expect(rows).toHaveLength(1);
  expect(await stored()).toEqual(rows);
});

it('WRK-05 AK2, AK3: with the round revealed and a late note added should keep no writer anywhere', async () => {
  const client = await signIn(scene.owner.url, writingPerson);
  const writers = await writeInTabs(client);
  await scene.reveal();
  await scene.untilIncognitoEnds();
  const { id, place, look, content } = hiddenNote(scene.round);

  const { status } = await client.request(
    'POST',
    `/api/boards/${scene.board}/rounds/${scene.round}/late`,
    { body: { id, place, look, content } },
  );

  const rows = await everythingStored(scene.database);
  expect(status).toBe(204);
  expect(writers.filter((writer) => rows.some(({ text }) => text.includes(writer)))).toEqual([]);
});
