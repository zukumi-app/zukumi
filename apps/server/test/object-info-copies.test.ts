import { randomUUID } from 'node:crypto';
import { boardDocumentSchema } from '@zukumi/model';
import { boardDetailsSchema, boardVersionSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, newText } from './support/changes.ts';
import { accountOf } from './support/server.ts';
import {
  server,
  aylin,
  board,
  setTo,
  change,
  move,
  newCard,
  infoOf,
  storedRows,
  nothing,
  sealed,
  shownRound,
  turnOffIncognito,
  noteOfRound,
  copyBoard,
  openCopy,
  saveTemplate,
  insertInto,
  startFromTemplate,
  onlyNoteFromTemplate,
  noteFromTemplate,
  setUp,
  prepare,
  tearDown,
} from './support/object-info.ts';

beforeAll(setUp);

beforeEach(prepare);

afterAll(tearDown);

it.each([
  ['a copy of it', copyBoard],
  ['a board begun with a template from it', startFromTemplate],
])(
  'BRD-09 AK4, OBJ-15 AK6: with it turned on should have it turned off and nobody named on %s',
  async (...[, make]) => {
    await change('jonas', newCard(randomUUID()));

    const made = await make();

    const { recordsChanges } = await aylin.get(`/api/boards/${made}`, boardDetailsSchema);
    const { objects } = await aylin.get(`/api/boards/${made}/document`, boardDocumentSchema);
    const { rows } = await sql`
      select from object_info
      where board_id = ${made} and (created_at is not null or changed_at is not null)
    `.execute(server.database);
    expect(recordsChanges).toBe(false);
    expect(objects).toHaveLength(1);
    expect(JSON.stringify(objects)).not.toContain(accountOf('jonas'));
    expect(rows).toEqual([]);
  },
);

it.each(['anonymous', 'withheld'] as const)(
  'OBJ-15 AK3: with a template from a board with a round %s should never name whoever wrote a note and changes it there, also in a template of that',
  async (names) => {
    await noteOfRound(names);
    const first = await onlyNoteFromTemplate();
    await change('jonas', move(first));
    const inFirst = [await infoOf(first), await storedRows()];

    const second = await onlyNoteFromTemplate();
    await change('jonas', move(second));

    expect(inFirst).toEqual([nothing, [sealed(first)]]);
    expect([await infoOf(second), await storedRows()]).toEqual([nothing, [sealed(second)]]);
  },
);

it('OBJ-15 AK3: with a template from before anybody kept whether a note in it is anonymous should not name anybody', async () => {
  await change('jonas', newNote(randomUUID()));
  const template = await saveTemplate();
  await sql`update template set has_anonymous = default where id = ${template}`.execute(
    server.database,
  );
  const [note = ''] = await insertInto(board, template);

  await change('jonas', move(note));

  expect(await infoOf(note)).toEqual(nothing);
});

it('OBJ-15 AK3: with a copy of a board with a note from a template should not name anybody for it, also not whoever changes it', async () => {
  await noteFromTemplate();
  await openCopy();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await setTo({ recordsChanges: true });
  const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
  const [{ id: note } = { id: '' }] = objects;

  await change('jonas', move(note));

  expect(await infoOf(note)).toEqual(nothing);
});

it('OBJ-15 AK1: with a template made from a board begun with a template should still say where the note comes from', async () => {
  await noteFromTemplate();

  const note = await onlyNoteFromTemplate();

  expect(await infoOf(note)).toEqual({ ...nothing, isFromTemplate: true });
});

it('OBJ-15 AK1: with a note from a template should say so, and then who has changed it', async () => {
  const note = await noteFromTemplate();
  const before = await infoOf(note);

  await change('jonas', move(note));

  expect(before).toEqual({ ...nothing, isFromTemplate: true });
  expect(await infoOf(note)).toMatchObject({
    isFromTemplate: true,
    created: null,
    changed: { by: { id: accountOf('jonas') } },
  });
});

it('BRD-09 AK4: with the setting turned off and on again should forget who has changed a note from a template, but not where it comes from', async () => {
  const note = await noteFromTemplate();
  await change('jonas', move(note));

  await setTo({ recordsChanges: false });

  expect(JSON.stringify(await storedRows())).not.toContain(accountOf('jonas'));
  await setTo({ recordsChanges: true });
  expect(await infoOf(note)).toEqual({ ...nothing, isFromTemplate: true });
});

it('OBJ-15 AK3: with a template used during Incognito should never name anybody for its notes', async () => {
  await change('aylin', newNote(randomUUID()));
  const template = await saveTemplate();
  const round = await shownRound();
  const [note = ''] = await insertInto(board, template);
  await turnOffIncognito(round);

  await change('jonas', move(note));

  expect(await infoOf(note)).toEqual(nothing);
  expect(await storedRows()).toContainEqual(sealed(note));
});

it('OBJ-15 AK6: with an object of somebody else should name nobody in the document an export is made of, in a version, a template and the search', async () => {
  const card = randomUUID();
  await change('jonas', newCard(card), newText(card, 'Quittengelee'));
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.saveSnapshot();
  leave();
  const { body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
    body: { name: 'Now' },
  });
  const { id: kept } = boardVersionSchema.parse(body);
  const template = await saveTemplate();

  const answers = await Promise.all(
    [
      `/api/boards/${board}/document`,
      `/api/boards/${board}/versions/${kept}`,
      '/api/search?text=Quittengelee',
    ].map((path) => aylin.request('GET', path)),
  );

  const { rows } = await sql`select objects from template where id = ${template}`.execute(
    server.database,
  );
  const contents = [...answers.map((answer) => answer.body), rows].map((content) =>
    JSON.stringify(content),
  );
  // Otherwise nothing would be proven.
  expect(contents.map((content) => content.includes('Quittengelee'))).toEqual([
    ...[true, true, true, true],
  ]);
  expect(contents.filter((content) => content.includes(accountOf('jonas')))).toEqual([]);
});
