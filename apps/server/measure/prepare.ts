import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  emptyTextField,
  kinds,
  orderBetween,
  type BoardObject,
  type Id,
  type NoteProps,
  type TextField,
} from '@zukumi/model';
import { openTextDoc, readRichText, textFragment } from '@zukumi/model/text';
import * as Y from 'yjs';
import type { Database } from '../src/database/database.ts';
import { Client } from '../test/support/client.ts';

const words = [
  ...['Suppe', 'Feuerschale', 'Lichterketten', 'Hof', 'Nachbarn', 'Strom', 'Aushang', 'Werkzeug'],
  ...['Ausleihe', 'Schlitten', 'Termin', 'Helfer', 'Becher', 'Musik', 'Kinder', 'Regen'],
];

/** The same sequence in every run. */
export function createRandom(seed = 42): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) & 0x7f_ff_ff_ff;
    return state / 0x7f_ff_ff_ff;
  };
}

/** Creates people who are already signed in and may edit the board. */
export async function createPeople(
  database: Database,
  board: Id,
  count: number,
): Promise<{ id: Id; cookie: string }[]> {
  const { organization_id: organization } = await database
    .selectFrom('account')
    .select('organization_id')
    .executeTakeFirstOrThrow();
  const now = new Date();
  const people = Array.from({ length: count }, (_, index) => ({
    id: randomUUID(),
    name: `Person ${String(index)}`,
    token: randomBytes(32).toString('base64url'),
  }));
  await database
    .insertInto('account')
    .values(
      people.map(({ id, name }) => ({
        id,
        organization_id: organization,
        issuer: 'measure',
        subject: id,
        display_name: name,
        color: 'ocean' as const,
        role: 'member' as const,
        created_at: now,
      })),
    )
    .execute();
  await database
    .insertInto('session')
    .values(
      people.map(({ id, token }) => ({
        token_hash: createHash('sha256').update(token).digest(),
        account_id: id,
        created_at: now,
        expires_at: new Date(now.getTime() + 3_600_000),
      })),
    )
    .execute();
  await database
    .insertInto('board_access')
    .values(people.map(({ id }) => ({ board_id: board, account_id: id, access_right: 'edit' })))
    .execute();
  return people.map(({ id, token }) => ({ id, cookie: `zukumi_session=${token}` }));
}

export function clientOf(url: string, cookie: string): Client {
  const client = new Client(url);
  client.cookie = cookie;
  return client;
}

/** Creates a board that everybody on it has already written, without going through the server. */
export async function createBoardWith(
  database: Database,
  name: string,
  create: (owner: Id) => BoardObject[],
): Promise<Id> {
  const { id: owner, organization_id: organization } = await database
    .selectFrom('account')
    .select(['id', 'organization_id'])
    .where('subject', '=', 'mira')
    .executeTakeFirstOrThrow();
  const board = randomUUID();
  const objects = create(owner);
  await database
    .insertInto('board')
    .values({
      id: board,
      organization_id: organization,
      owner_id: owner,
      created_by: owner,
      name,
      language: 'de',
      epoch: randomUUID(),
      seq: objects.length,
      creation_key: randomUUID(),
    })
    .execute();
  await database
    .insertInto('board_snapshot')
    .values({
      board_id: board,
      seq: objects.length,
      objects: JSON.stringify(objects),
      created_at: new Date(),
    })
    .execute();
  return board;
}

/** Notes of 40 characters. Every tenth has been changed 200 times. */
export function createFilledBoard(database: Database, notes: number): Promise<Id> {
  const random = createRandom();
  return createBoardWith(database, `${String(notes)} notes`, (owner) => {
    let order = orderBetween(null, null);
    return Array.from({ length: notes }, (_, index) => {
      order = orderBetween(order, null);
      const place = { x: (index % 100) * 220, y: Math.floor(index / 100) * 220, order };
      const id = randomUUID();
      return createNote(id, owner, place, {
        createdSeq: index + 1,
        text: writtenText(id, random, index % 10 === 0 ? 200 : 0),
      });
    });
  });
}

export function createNote(
  id: Id,
  author: Id,
  place: Pick<NoteProps, 'x' | 'y' | 'order'>,
  { createdSeq, text }: { readonly createdSeq: number; readonly text: TextField },
): BoardObject {
  const props = { ...kinds.note.defaults(), ...place, author };
  return { id, kind: 'note', props, texts: { text }, createdSeq, changedSeqs: {} };
}

function writtenText(id: Id, random: () => number, changes: number): TextField {
  const doc = openTextDoc(emptyTextField(id));
  const text = new Y.XmlText();
  const paragraph = textFragment(doc).get(0);
  if (!(paragraph instanceof Y.XmlElement)) throw new Error('A new text has one paragraph');
  paragraph.insert(0, [text]);
  while (text.length < 40) text.insert(text.length, `${wordOf(random)} `);
  for (let change = 0; change < changes; change += 1) {
    const place = Math.floor(random() * (text.length - 4));
    if (change % 3 === 2) text.delete(place, 4);
    else text.insert(place, wordOf(random).slice(0, 2));
  }
  return {
    generation: id,
    content: readRichText(doc),
    state: Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64'),
  };
}

function wordOf(random: () => number): string {
  return words[Math.floor(random() * words.length)] ?? '';
}
