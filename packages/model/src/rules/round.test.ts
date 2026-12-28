import { expect, it } from 'vitest';
import type { AppliedTransaction } from '../apply.ts';
import type { Id, Point } from '../base.ts';
import { kinds } from '../kinds/index.ts';
import { withProps, withText } from '../object-changes.ts';
import type { BoardObject } from '../objects.ts';
import type { Operation } from '../operations.ts';
import { emptyTextField } from '../rich-text.ts';
import { applyTo } from '../test-support/applying.ts';
import {
  alice,
  createNote,
  noteObject,
  richText,
  shapeObject,
  testId,
} from '../test-support/factories.ts';
import { newTextField, textUpdateFrom } from '../text/index.ts';
import { personalPadRule, roundFrameRule, roundRule, sheetRule, type RoundArea } from './round.ts';

const frame = testId(1);
const note = testId(2);
const sheet = testId(3);
const added = testId(4);
/** Has been on the board since before the round, without a text. */
const empty = testId(5);
const filled = newTextField(note, richText('Before'));
const area: RoundArea = { rect: { x: 0, y: 0, width: 1_000, height: 800 }, frame };
const inside = { x: 100, y: 100 };
const outside = { x: 5_000, y: 100 };
const place = { ...inside, order: 'V00000' };

function frameObject(): BoardObject {
  const props = {
    ...kinds.frame.defaults(),
    x: 0,
    y: 0,
    order: 'V00000',
    width: 1_000,
    height: 800,
  };
  const texts = { text: emptyTextField(frame) };
  return { id: frame, kind: 'frame', props, texts, createdSeq: 1, changedSeqs: {} };
}

function sheetObject(): BoardObject {
  const props = { ...kinds.hidden_sheet.defaults(), ...place };
  return { id: sheet, kind: 'hidden_sheet', props, texts: {}, createdSeq: 1, changedSeqs: {} };
}

interface Circumstances {
  mayPlaceOpenly?: boolean;
  deleted?: readonly BoardObject[];
  /** Where the open note lies. */
  at?: Point;
  where?: RoundArea;
}

function apply(
  operations: Operation[],
  { mayPlaceOpenly = false, deleted = [], at = inside, where = area }: Circumstances = {},
): AppliedTransaction['result'] {
  const open = noteObject(note, { ...at, parent: null });
  const objects = [
    frameObject(),
    withText(open, 'text', filled),
    noteObject(empty, outside),
    sheetObject(),
  ];
  return applyTo(objects, operations, {
    right: 'full',
    deleted: new Map(deleted.map((object) => [object.id, object])),
    rules: [sheetRule, roundFrameRule(where), roundRule(where, { mayPlaceOpenly })],
  }).result;
}

function writing(object: Id, field = emptyTextField(object)): Operation {
  const update = textUpdateFrom(richText('Later'), field);
  return { op: 'text', object, field: 'text', generation: field.generation, update };
}

const text: Operation = {
  op: 'create',
  object: added,
  kind: 'text',
  props: { ...kinds.text.defaults(), ...place },
};
const shape: Extract<Operation, { op: 'create' }> = {
  op: 'create',
  object: added,
  kind: 'shape',
  props: { ...kinds.shape.defaults(), ...place, ...outside },
};

it.each<[string, Operation[], Circumstances]>([
  ['a new note in the area', [createNote(added, inside)], {}],
  ['a new note anywhere else', [createNote(added, outside)], {}],
  ['a new note of the moderator', [createNote(added, inside)], { mayPlaceOpenly: true }],
  ['another object in the area', [text], {}],
  ['the text of an open note in the area', [writing(note, filled)], {}],
  ['the text of an open note, by the moderator', [writing(note, filled)], { mayPlaceOpenly: true }],
  [
    'the text of an open note that leaves the area',
    [writing(note, filled), { op: 'set', object: note, props: outside }],
    {},
  ],
  [
    'an object created elsewhere that ends up in the frame',
    [shape, { op: 'set', object: added, props: { parent: frame } }],
    {},
  ],
  [
    'a deleted shape that comes back as a note',
    [
      { op: 'restore', object: added },
      { op: 'convert', object: added, kind: 'note' },
    ],
    { deleted: [shapeObject(added, inside)] },
  ],
  [
    'the text of a deleted note that comes back',
    [{ op: 'restore', object: added }, writing(added)],
    { deleted: [noteObject(added, inside)] },
  ],
  ['a shape turned into a note', [shape, { op: 'convert', object: added, kind: 'note' }], {}],
  ['the size of the frame', [{ op: 'set', object: frame, props: { width: 500 } }], {}],
  ['the text of an empty note, wherever it lies', [writing(empty)], { mayPlaceOpenly: true }],
  ['the frame itself', [{ op: 'delete', object: frame }], { mayPlaceOpenly: true }],
  ['the sheet of somebody', [{ op: 'delete', object: sheet }], { mayPlaceOpenly: true }],
])('WRK-04 AK6, AK8: with %s should reject the change', (_case, operations, options) => {
  expect(apply(operations, options)).toMatchObject({
    status: 'rejected',
    reason: 'locked_by_round',
  });
});

it.each<[string, Operation[], Circumstances]>([
  ['another object of the moderator in the area', [text], { mayPlaceOpenly: true }],
  ['another object outside of the area', [shape], {}],
  ['an open note moved', [{ op: 'set', object: note, props: { x: 300 } }], {}],
  ['an open note deleted', [{ op: 'delete', object: note }], {}],
  ['the text of an open note elsewhere', [writing(note, filled)], { at: outside }],
  [
    'a deleted note brought back',
    [{ op: 'restore', object: added }],
    { deleted: [noteObject(added, inside)] },
  ],
])('with %s should allow the change', (_case, operations, options) => {
  expect(apply(operations, options)).toMatchObject({ status: 'accepted' });
});

it('WRK-04 AK6: with the sheet of an ended note should not let anybody bring it back', () => {
  const { result } = applyTo([frameObject()], [{ op: 'restore', object: sheet }], {
    deleted: new Map([[sheet, sheetObject()]]),
    rules: [sheetRule],
  });

  expect(result).toMatchObject({ status: 'rejected', reason: 'locked_by_round' });
});

it('with a new object that needs a layer next to a sheet should allow the change', () => {
  const orders = ['1', '2', '3'].map((digit) => `V00000${'0'.repeat(50)}${digit}`);
  const [below = '', between = '', above = ''] = orders;
  const sheets = [sheetObject(), { ...sheetObject(), id: note }].map((object, index) =>
    withProps(object, { order: index === 0 ? below : above }),
  );
  const created = { ...shape, props: { ...shape.props, order: between } };

  const applied = applyTo(sheets, [created], {
    rules: [sheetRule, roundRule({ ...area, frame: null }, { mayPlaceOpenly: false })],
  });

  expect(applied.result).toMatchObject({ status: 'accepted' });
});

it('with a sheet should not let any browser create or change one', () => {
  const create = { op: 'create', object: added, kind: 'hidden_sheet', props: place };

  expect(kinds.hidden_sheet.createSchema.safeParse(create.props).success).toBe(false);
  expect(apply([{ op: 'set', object: sheet, props: { x: 1 } }])).toMatchObject({
    status: 'rejected',
  });
});

const everywhere: RoundArea = { rect: null, frame: null, from: { x: 0, y: 0 } };

it.each<[string, Operation[]]>([
  ['a new note', [createNote(added, outside)]],
  ['a shape turned into a note', [shape, { op: 'convert', object: added, kind: 'note' }]],
  ['the sheet of somebody', [{ op: 'delete', object: sheet }]],
  ['the text of an empty note', [writing(empty)]],
])('WRK-04 AK6, AK8: with a round on the whole board should reject %s', (_case, operations) => {
  expect(apply(operations, { where: everywhere, mayPlaceOpenly: true })).toMatchObject({
    status: 'rejected',
    reason: 'locked_by_round',
  });
});

it.each<[string, Operation[]]>([
  ['another object', [text]],
  ['the text of a written note', [writing(note, filled)]],
  ['an empty note moved', [{ op: 'set', object: empty, props: inside }]],
  ['a frame', [{ op: 'set', object: frame, props: { width: 500 } }]],
])('WRK-04 AK8: with a round on the whole board should still allow %s', (_case, operations) => {
  expect(apply(operations, { where: everywhere })).toMatchObject({ status: 'accepted' });
});

const pad = testId(6);
/** Whose pad it is, and who takes a note from it. */
const person = alice;

function padObject(assignee: Id | null): BoardObject {
  const props = { ...kinds.pad.defaults(), ...place, assignee };
  return { id: pad, kind: 'pad', props, texts: {}, createdSeq: 1, changedSeqs: {} };
}

function takeNote(assignee: Id | null, deleted: BoardObject[] = []): AppliedTransaction['result'] {
  const operation: Operation =
    deleted.length === 0
      ? {
          op: 'create',
          object: added,
          kind: 'note',
          props: { ...place, format: 'normal', scale: 1, color: 'straw', pad },
        }
      : { op: 'restore', object: added };
  return applyTo([padObject(assignee)], [operation], {
    right: 'full',
    actor: person,
    accounts: new Set([person]),
    deleted: new Map(deleted.map((object) => [object.id, object])),
    rules: [personalPadRule],
  }).result;
}

it('NOT-09 AK4: with Incognito turned on should refuse a note from a personal pad', () => {
  expect(takeNote(person)).toMatchObject({ status: 'rejected', reason: 'locked_by_round' });
});

it('NOT-09 AK4: with Incognito turned on should still give notes from a shared pad', () => {
  expect(takeNote(null)).toMatchObject({ status: 'accepted' });
});

it('NOT-09 AK4: with Incognito turned on should bring back a note that everybody has seen before', () => {
  const taken = noteObject(added, { ...inside, pad });

  expect(takeNote(person, [taken])).toMatchObject({ status: 'accepted' });
});
