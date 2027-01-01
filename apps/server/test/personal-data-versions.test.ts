import { randomUUID } from 'node:crypto';
import { idSchema, without, type Id } from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { z } from 'zod';
import { newNote, newText } from './support/changes.ts';
import { dataFileSchema, type DataFile } from './support/data-file.ts';
import { accountOf } from './support/server.ts';
import {
  aylin,
  boardWithFrame,
  change,
  first,
  hide,
  jonas,
  mira,
  prepare,
  reset,
  setUp,
  show,
  tearDown,
  waitUntilShown,
} from './support/withheld.ts';

beforeAll(setUp);

beforeEach(prepare);

afterEach(reset);

afterAll(tearDown);

const assignmentsSchema = z.array(z.looseObject({ board: idSchema, id: idSchema }));

const fileOfMira = (): Promise<DataFile> => mira.get('/api/me/data', dataFileSchema);

const assignmentsOn = ({ data }: DataFile, place: Id) =>
  assignmentsSchema.parse(data['assignments']).filter(({ board }) => board === place);

async function keepVersion(board: Id, name: string): Promise<void> {
  const { status } = await aylin.request('POST', `/api/boards/${board}/versions`, {
    body: { name },
  });
  if (status >= 300) throw new Error(`The version failed with ${String(status)}`);
}

const entryOfMira = (): string => `assignees/${accountOf('mira')}`;

/** Mira takes care of a note in the frame. Nobody is told about what comes with a new object. */
async function noteFor(board: Id, frame: Id): Promise<Id> {
  const note = randomUUID();
  const inCharge = { [entryOfMira()]: { rank: 'V00000' } };
  await change(aylin, board, newNote(note, { parent: frame, ...inCharge }));
  return note;
}

it('VWC-04 AK2, WRK-13 AK2: with something hidden the person takes care of should give the same file as without it', async () => {
  const { board, frame } = await boardWithFrame();
  const before = await fileOfMira();
  await noteFor(board, frame);
  await keepVersion(board, 'With the note');
  await hide(jonas, board, frame);

  const after = await fileOfMira();

  const undated = [before, after].map((each) => without({ ...each, createdAt: '' }, 'createdAt'));
  expect(undated[1]).toEqual(undated[0]);
  expect(after.whileHidden).toEqual({
    missingIn: ['writtenNotes', 'objectInfo', 'assignments'],
    availableOnce: 'shown',
  });
});

it('VWC-04 AK2, WRK-13 AK2: with a note deleted before its frame was hidden should only give it once the frame is shown', async () => {
  const { board, frame } = await boardWithFrame();
  const note = await noteFor(board, frame);
  await keepVersion(board, 'With the note');
  await change(aylin, board, { op: 'delete', object: note });
  await hide(jonas, board, frame);

  const hidden = await fileOfMira();
  await show(jonas, board, frame);
  waitUntilShown();
  const shown = await fileOfMira();

  expect(assignmentsOn(hidden, board)).toEqual([]);
  expect(assignmentsOn(shown, board)).toEqual([
    { board, id: note, kind: 'note', isRemoved: false, isDeleted: true },
  ]);
});

/** What the file says about the note, or how many there are without access. */
const sectionOn = ({ data }: DataFile, section: string, place: Id) =>
  z
    .array(z.looseObject({ board: idSchema }))
    .parse(data[section])
    .filter(({ board }) => board === place);

/** Mira has written a note in the frame and deleted it, and then the frame was hidden. */
async function deletedNoteOfMira(): Promise<{ board: Id; frame: Id; note: Id }> {
  const { board, frame } = await boardWithFrame();
  const { status } = await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': '"1"' },
    body: { recordsChanges: true },
  });
  if (status !== 200) throw new Error(`The setting failed with ${String(status)}`);
  const note = randomUUID();
  await change(mira, board, newNote(note, { parent: frame }), newText(note, 'Mondlampe'));
  await change(mira, board, { op: 'delete', object: note });
  await hide(jonas, board, frame);
  return { board, frame, note };
}

it('VWC-04 AK2, WRK-13 AK2: with an own note deleted before its frame was hidden should only give it once the frame is shown', async () => {
  const { board, frame, note } = await deletedNoteOfMira();

  const hidden = await fileOfMira();
  await show(jonas, board, frame);
  waitUntilShown();
  const shown = await fileOfMira();

  expect(sectionOn(hidden, 'writtenNotes', board)).toEqual([]);
  expect(sectionOn(hidden, 'objectInfo', board)).toEqual([]);
  expect(sectionOn(shown, 'writtenNotes', board)).toEqual([
    { board, id: note, isDeleted: true, text: 'Mondlampe' },
  ]);
  expect(sectionOn(shown, 'objectInfo', board)).toMatchObject([{ object: note }]);
});

it('VWC-04 AK2, WRK-13 AK2: with access withdrawn should not count an own deleted note while its frame is hidden', async () => {
  const { board, frame } = await deletedNoteOfMira();
  await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('mira')}`);

  const hidden = await fileOfMira();
  await show(jonas, board, frame);
  waitUntilShown();
  const shown = await fileOfMira();

  expect(sectionOn(hidden, 'writtenNotes', board)).toEqual([]);
  expect(sectionOn(shown, 'writtenNotes', board)).toEqual([{ board, notes: 1 }]);
});

it('VWC-04 AK2: with 200 newer versions on each of three boards should still find what only the oldest names', async () => {
  const places = await Promise.all([1, 2, 3].map(() => boardWithFrame()));
  const expected = await Promise.all(
    places.map(async ({ board, frame }) => {
      const note = await noteFor(board, frame);
      await keepVersion(board, 'With the note');
      await change(aylin, board, { op: 'delete', object: note });
      await sql`
        insert into board_version (id, board_id, seq, kind, name, created_at, created_by, objects)
        select gen_random_uuid(), board_id, seq, 'automatic', null,
          created_at + make_interval(secs => number), null, '[]'
        from board_version, generate_series(1, 200) as number
        where board_id = ${board}
      `.execute(first.database);
      return { board, note };
    }),
  );
  await first.database.deleteFrom('deleted_object').execute();

  const file = await fileOfMira();

  for (const { board, note } of expected) {
    expect(assignmentsOn(file, board)).toMatchObject([{ id: note, isOnlyInVersion: true }]);
  }
});

it('VWC-04 AK2: with an object that names the person in three versions only should give it once', async () => {
  const { board, note } = await boardWithFrame();
  await change(aylin, board, {
    op: 'set',
    object: note,
    props: { assignee: accountOf('mira') },
  });
  for (const name of ['First', 'Second', 'Third']) await keepVersion(board, name);
  await change(aylin, board, { op: 'set', object: note, props: { assignee: null } });

  const file = await fileOfMira();

  expect(assignmentsOn(file, board)).toEqual([
    { board, id: note, kind: 'note', isRemoved: false, isOnlyInVersion: true },
  ]);
});

it('VWC-04 AK2: with the person taken off on the board and still there in a version should tell how it is now', async () => {
  const { board, frame } = await boardWithFrame();
  const note = await noteFor(board, frame);
  await keepVersion(board, 'With the note');
  await change(aylin, board, { op: 'set', object: note, props: { [entryOfMira()]: null } });

  const file = await fileOfMira();

  expect(assignmentsOn(file, board)).toEqual([
    { board, id: note, kind: 'note', isRemoved: true, isDeleted: false },
  ]);
});
