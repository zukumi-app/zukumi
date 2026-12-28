import { randomUUID } from 'node:crypto';
import {
  emptyTextField,
  limits,
  orderBetween,
  type BoardObject,
  type BoardState,
  type Id,
  type TextField,
  type Transaction,
} from '@zukumi/model';
import { openTextDoc, readRichText } from '@zukumi/model/text';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import * as Y from 'yjs';
import { connect, type Database } from '../src/database/database.ts';
import { applySubmissions } from '../src/document/apply-submissions.ts';
import { newNote, textChange, transaction, typeScattered } from '../test/support/changes.ts';
import { LiveConnection } from '../test/support/live.ts';
import { signIn } from '../test/support/server.ts';
import { describeLoad } from './machine.ts';
import { createBoardWith, createNote } from './prepare.ts';
import { report, times } from './report.ts';

const inARow = 60;
const place = { x: 0, y: 0, order: orderBetween(null, null) };
let database: Database;

beforeAll(() => {
  database = connect(inject('measuredDatabase'));
});

afterAll(async () => {
  await database.destroy();
});

function fieldOf(id: Id, doc: Y.Doc): TextField {
  return {
    generation: id,
    content: readRichText(doc),
    state: Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64'),
  };
}

interface Case {
  readonly field: TextField;
  readonly changes: readonly Transaction[];
}

/** Each change is as large as allowed and goes into an own, almost empty note. */
function largeUpdates(ids: readonly Id[]): Map<Id, Case> {
  const sample = typeScattered(openTextDoc(emptyTextField(randomUUID())), 1_000);
  const characters = Math.floor((limits.textUpdateBytes / sample.length) * 950);
  return new Map(
    ids.map((id) => {
      const change = textChange(id, typeScattered(openTextDoc(emptyTextField(id)), characters));
      return [id, { field: emptyTextField(id), changes: [change] }];
    }),
  );
}

/** Each change is a single character, but the text is as scattered as the server accepts. */
function largeField(id: Id): Case {
  const isAccepted = ({ field, changes }: Case): boolean => {
    const note = createNote(id, randomUUID(), place, { createdSeq: 1, text: field });
    return !timeAlone([note], changes).statuses.has('rejected');
  };
  for (let characters = limits.textCharacters - inARow; characters > 0; characters -= 500) {
    const doc = openTextDoc(emptyTextField(id));
    typeScattered(doc, characters);
    const field = fieldOf(id, doc);
    const typing = openTextDoc(field);
    const changes = Array.from({ length: inARow }, () => textChange(id, typeScattered(typing, 1)));
    const largest = { field, changes };
    if (isAccepted(largest)) {
      report('Largest scattered text that can still be changed', { characters });
      return largest;
    }
  }
  throw new Error('No text can be changed');
}

it('B19: largest allowed changes to texts', { timeout: 280_000 }, async () => {
  const updateIds = Array.from({ length: inARow }, () => randomUUID());
  const cases = new Map(largeUpdates(updateIds));
  const fieldId = randomUUID();
  cases.set(fieldId, largeField(fieldId));
  const objects = (owner: Id) =>
    [...cases].map(([id, { field }], index) =>
      createNote(id, owner, place, { createdSeq: index + 1, text: field }),
    );

  for (const [name, ids] of [
    ['changes of almost 64 KiB', updateIds],
    ['one character in a text of the largest size', [fieldId]],
  ] as const) {
    const changes = ids.flatMap((id) => cases.get(id)?.changes ?? []);
    const { durations: alone } = timeAlone(objects(randomUUID()), changes);
    const { sender, neighbour, resting, statuses } = await sendInARow(objects, changes);
    report(`${String(changes.length)} ${name}`, {
      ...times('merging, each', alone),
      'merging, worst ms': Math.max(...alone),
      'all confirmed after ms': sender,
      ...times('another board at rest', resting),
      ...times('another board meanwhile', neighbour),
      'another board meanwhile, worst ms': Math.max(...neighbour),
      'load of the machine': describeLoad(),
    });
    expect(statuses).toEqual(new Set(['accepted']));
  }
});

/** Without network and database, in this process. */
function timeAlone(
  objects: readonly BoardObject[],
  changes: readonly Transaction[],
): { durations: number[]; statuses: Set<string> } {
  const actor = randomUUID();
  let state: BoardState = {
    epoch: randomUUID(),
    seq: objects.length,
    objects: new Map(objects.map((object) => [object.id, object])),
  };
  const statuses = new Set<string>();
  const durations = changes.map((change) => {
    const startedAt = performance.now();
    const applied = applySubmissions(state, [{ actor, transactions: [change] }], {
      rights: new Map([[actor, 'edit']]),
      saved: new Map(),
      deleted: new Map(),
      rulesFor: () => [],
      media: new Set(),
      accounts: new Set(),
      removedTexts: new Map(),
      objectLimit: limits.objectsPerBoard,
    });
    const duration = performance.now() - startedAt;
    ({ state } = applied);
    for (const { status } of applied.results.flat()) statuses.add(status);
    return duration;
  });
  return { durations, statuses };
}

/** One connection sends everything at once while somebody else works on another board. */
async function sendInARow(
  objects: (owner: Id) => BoardObject[],
  changes: readonly Transaction[],
): Promise<{ sender: number; neighbour: number[]; resting: number[]; statuses: Set<string> }> {
  const client = await signIn(inject('instances')[0] ?? '', 'mira');
  const board = await createBoardWith(database, 'Texts', objects);
  const [busy, quiet] = [
    await LiveConnection.join(client, board),
    await LiveConnection.join(client, await client.createBoard()),
  ];
  const probe = async (): Promise<number> => {
    const change = transaction(newNote(randomUUID()));
    const startedAt = performance.now();
    quiet.send({ type: 'transactions', transactions: [change] });
    await quiet.next('results', ({ results }) => results[0]?.transaction === change.id);
    return performance.now() - startedAt;
  };
  const resting: number[] = [];
  while (resting.length < 30) resting.push(await probe());

  const startedAt = performance.now();
  for (const change of changes) busy.send({ type: 'transactions', transactions: [change] });
  const neighbour: number[] = [];
  const answers = (): string[] =>
    busy.of('results').flatMap(({ results }) => results.map(({ status }) => status));
  while (answers().length < changes.length) neighbour.push(await probe());
  const sender = performance.now() - startedAt;

  busy.socket.terminate();
  quiet.socket.terminate();
  return { sender, neighbour, resting, statuses: new Set(answers()) };
}
