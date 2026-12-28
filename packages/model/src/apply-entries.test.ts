import { expect, it } from 'vitest';
import { applyEntry, type AppliedTransaction } from './apply.ts';
import type { Id } from './base.ts';
import { columnsOf, rowsOf, type TableProps } from './kinds/table.ts';
import { limits } from './limits.ts';
import { textOf, withProps, withText } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import type { Operation } from './operations.ts';
import { emptyTextField, plainText, type TextField } from './rich-text.ts';
import { acceptedBy, applyTo } from './test-support/applying.ts';
import {
  boardState,
  createOperationOf,
  noteObject,
  objectOf,
  richText,
  testId,
  createKindOf,
} from './test-support/factories.ts';
import { textUpdateFrom } from './text/index.ts';
import { keysOf } from './typed-object.ts';

const table = testId(1);
const [first, second, column, unknown] = [testId(11), testId(12), testId(21), testId(99)];
const row = { rank: 'V00000', height: 48 };
const cell = `cell/${first}/${column}`;

function tableObject(entries: Record<string, unknown> = {}): BoardObject {
  return withProps(objectOf('table', table), {
    [`rows/${first}`]: row,
    [`columns/${column}`]: { rank: 'V00000', width: 160 },
    ...entries,
  });
}

function tablePropsOf(object: BoardObject | undefined): TableProps {
  if (object?.kind !== 'table') throw new Error('The object is not a table');
  return object.props;
}

function set(props: Record<string, unknown>): Operation {
  return { op: 'set', object: table, props };
}

function write(field: string, text: string): Operation {
  const empty = emptyTextField(table);
  const update = textUpdateFrom(richText(text), empty);
  return { op: 'text', object: table, field, generation: empty.generation, update };
}

function objectAfter(applied: Extract<AppliedTransaction, { state: unknown }>): BoardObject {
  const object = applied.state.objects.get(table);
  if (object === undefined) throw new Error('The table is still there');
  return object;
}

/** A table whose only cell has been written. */
function writtenTable(): BoardObject {
  return objectAfter(acceptedBy([tableObject()], [write(cell, 'Kasse')]));
}

it('OBJ-08 AK1: with two people who each add a row should keep both in the order of their rank', () => {
  const added = { rank: 'V00002', height: 48 };
  const once = objectAfter(acceptedBy([tableObject()], [set({ [`rows/${unknown}`]: added })]));

  const twice = objectAfter(
    acceptedBy([once], [set({ [`rows/${second}`]: { ...row, rank: 'V00001' } })]),
  );

  expect(rowsOf(tablePropsOf(twice)).map(({ id }) => id)).toEqual([first, second, unknown]);
});

/** Every way two people can drag at the same time, whoever comes first. */
const drags = {
  'the first one behind the second': { [`columns/${column}`]: { rank: 'V00001V', width: 160 } },
  'the second one to the front': { [`columns/${second}`]: { rank: 'UzzzzzV', width: 160 } },
  'the first one between the others': { [`columns/${column}`]: { rank: 'V00001V', width: 160 } },
  'the last one between the others': { [`columns/${unknown}`]: { rank: 'V00000V', width: 160 } },
  'the width of the first one': { [`columns/${column}`]: { rank: 'V00000', width: 300 } },
};
const names = keysOf(drags);

it.each(names.flatMap((one) => names.map((other) => [one, other] as const)))(
  'OBJ-08 AK5, OBJ-10 AK5: with "%s" and "%s" dragged at the same time should keep every column once',
  (one, other) => {
    const object = tableObject({
      [`columns/${second}`]: { rank: 'V00001', width: 160 },
      [`columns/${unknown}`]: { rank: 'V00002', width: 160 },
    });
    const dragged = acceptedBy([object], [set(drags[one])]);

    const { state, entry } = acceptedBy([objectAfter(dragged)], [set(drags[other])]);

    const props = tablePropsOf(state.objects.get(table));
    const ids = columnsOf(props).map(({ id }) => id);
    expect(ids.toSorted()).toEqual([second, column, unknown].toSorted());
    // Everybody else sees the same table.
    const followed = applyEntry(boardState([objectAfter(dragged)]), entry).objects.get(table);
    expect(followed?.props).toEqual(props);
  },
);

it('OBJ-08: with the first character in a cell should create its text', () => {
  expect(plainText(textOf(writtenTable(), cell)?.content ?? richText(''))).toBe('Kasse');
});

it('OBJ-08: with a cell of a row someone else has removed should overrule only the text', () => {
  const object = tableObject({ [`rows/${first}`]: null });

  const { result } = acceptedBy([object], [write(cell, 'Kasse'), set({ header: false })]);

  expect(result.overruled).toEqual([{ object: table, field: cell, cause: 'deleted' }]);
});

it('B17: with a removed row should take its texts out of the document and hand them over', () => {
  const object = writtenTable();

  const applied = acceptedBy([object], [set({ [`rows/${first}`]: null })]);

  expect(objectAfter(applied).texts).toEqual({});
  expect([...applied.removedTexts]).toEqual([[`${table}/${cell}`, object.texts[cell]]]);
});

it('ZUS-01 AK3: with a removed row should leave the same object with everybody', () => {
  const object = writtenTable();

  const { state, entry } = acceptedBy([object], [set({ [`rows/${first}`]: null })]);

  const followed = applyEntry(boardState([object]), entry).objects.get(table);
  expect(followed).toEqual(state.objects.get(table));
});

it('ZFL-13 AK1: with a removed row brought back should bring its texts back to everybody', () => {
  const object = writtenTable();
  const removed = acceptedBy([object], [set({ [`rows/${first}`]: null })]);

  const { state, entry } = acceptedBy([objectAfter(removed)], [set({ [`rows/${first}`]: row })], {
    removedTexts: removed.removedTexts,
  });

  expect(state.objects.get(table)?.texts).toEqual(object.texts);
  const followed = applyEntry(boardState([objectAfter(removed)]), entry).objects.get(table);
  expect(followed).toEqual(state.objects.get(table));
});

it('ZFL-13 AK1: with row and column of a cell brought back one after the other should bring its text back with the second', () => {
  const width = { rank: 'V00000', width: 160 };
  const object = writtenTable();
  const removing = { [`rows/${first}`]: null, [`columns/${column}`]: null };

  const removed = acceptedBy([object], [set(removing)]);
  const { removedTexts } = removed;
  const withRow = acceptedBy([objectAfter(removed)], [set({ [`rows/${first}`]: row })], {
    removedTexts,
  });
  const withBoth = acceptedBy([objectAfter(withRow)], [set({ [`columns/${column}`]: width })], {
    removedTexts,
  });

  expect([objectAfter(removed).texts, objectAfter(withRow).texts]).toEqual([{}, {}]);
  expect(objectAfter(withBoth).texts).toEqual(object.texts);
});

it('with texts of another object should not bring them into the table', () => {
  const text: TextField = { ...emptyTextField(table), content: richText('foreign') };
  const removedTexts = new Map([[`${unknown}/${cell}`, text]]);
  const object = tableObject({ [`rows/${first}`]: null });

  const applied = acceptedBy([object], [set({ [`rows/${first}`]: row })], { removedTexts });

  expect(objectAfter(applied).texts).toEqual({});
});

it('ZFL-13 AK2: with a conditional change of one row should not stand in the way of another', () => {
  const object = { ...tableObject(), changedSeqs: { [`rows/${first}`]: 8 } };
  const props = { [`rows/${first}`]: null, [`rows/${second}`]: row };
  const ifUnchangedSince = Object.fromEntries(Object.keys(props).map((name) => [name, 5]));

  const { result } = acceptedBy([object], [{ op: 'set', object: table, props, ifUnchangedSince }]);

  expect(result.overruled).toEqual([{ object: table, props: [`rows/${first}`], cause: 'changed' }]);
});

it.each([
  ['an entry of a collection the kind does not have', { [`lanes/${first}`]: row }],
  ['an entry without a valid id', { 'rows/first': row }],
  ['an entry that lacks its rank', { [`rows/${second}`]: { height: 48 } }],
  ['a part of an entry', { [`rows/${first}/height`]: 90 }],
])('with %s should reject the transaction', (_case, props) => {
  expect(applyTo([tableObject()], [set(props)]).result).toMatchObject({ reason: 'invalid' });
});

function manyRows(count: number, value: unknown = row): Record<string, unknown> {
  return Object.fromEntries(
    Array.from(Array.from({ length: count }).keys(), (index) => [
      `rows/${testId(1_000 + index)}`,
      value,
    ]),
  );
}

it('OBJ-08: with more rows than a table may have should reject the transaction', () => {
  const object = tableObject(manyRows(99));

  expect(applyTo([object], [set({ [`rows/${second}`]: row })]).result).toMatchObject({
    reason: 'limit_reached',
  });
});

it('OBJ-08: with a new table of more rows than allowed should reject the transaction', () => {
  const { props } = tableObject(manyRows(100));
  const creation = createOperationOf(table, 'table', props);

  expect(applyTo([], [creation]).result).toMatchObject({ reason: 'limit_reached', object: table });
});

it('with a text that is too long should reject the transaction even if its row is removed next', () => {
  const operations = [
    write(cell, 'x'.repeat(limits.textCharacters + 1)),
    set({ [`rows/${first}`]: null }),
  ];

  expect(applyTo([tableObject()], operations).result).toMatchObject({
    ...{ reason: 'limit_reached', object: table, field: cell },
  });
});

it('OBJ-08: with a full table and a removed row should let somebody add another one', () => {
  const object = tableObject(manyRows(99));
  const props = { [`rows/${first}`]: null, [`rows/${second}`]: row };

  expect(applyTo([object], [set(props)]).result.status).toBe('accepted');
});

it('with rows added and removed without end should stop at some point', () => {
  const object = tableObject(manyRows(limits.collectionEntries - 1, null));

  expect(applyTo([object], [set({ [`rows/${second}`]: row })]).result).toMatchObject({
    reason: 'limit_reached',
  });
});

it('OBJ-10 AK2: with two people moving the same card should leave one card in the last slot', () => {
  const card = objectOf('card', table);
  const move = (rank: string): Operation => set({ slot: { column, rank } });

  const once = objectAfter(acceptedBy([card], [move('V00001')]));
  const { state } = acceptedBy([once], [move('V00002')]);

  expect(state.objects.size).toBe(1);
  expect(state.objects.get(table)?.props).toMatchObject({ slot: { column, rank: 'V00002' } });
});

it('OBJ-06 AK4: with a line someone else has erased already should not leave pieces of it', () => {
  const operations: Operation[] = [
    { op: 'delete', object: first },
    createKindOf(second, 'stroke', { x: 5 }),
  ];

  const { state, entry, result } = acceptedBy([noteObject(table)], operations, { onlyIf: [first] });

  expect([...state.objects.keys()]).toEqual([table]);
  expect(entry.operations).toEqual([]);
  expect(result.overruled).toEqual([
    { object: first, cause: 'deleted' },
    { object: second, cause: 'deleted' },
  ]);
});

it('with a missing object the transaction builds on should report everything it wanted to change', () => {
  const operations: Operation[] = [
    set({ locked: true }),
    write(cell, 'Kasse'),
    { op: 'convert', object: second, kind: 'card' },
  ];
  const objects = [tableObject(), noteObject(second)];

  const { state, result } = acceptedBy(objects, operations, { onlyIf: [unknown] });

  expect([...state.objects.values()]).toEqual(objects);
  expect(result.overruled).toEqual([
    { object: table, props: ['locked'], cause: 'deleted' },
    { object: table, field: cell, cause: 'deleted' },
    { object: second, props: ['kind'], cause: 'deleted' },
  ]);
});

it('OBJ-06 AK4: with a line that is still there should replace it by its pieces', () => {
  const operations: Operation[] = [{ op: 'delete', object: first }, createKindOf(second, 'stroke')];

  const { state } = acceptedBy([objectOf('stroke', first)], operations, { onlyIf: [first] });

  expect([...state.objects.keys()]).toEqual([second]);
});

it('OBJ-06: with other points for a line that is there should reject the transaction', () => {
  const operation: Operation = { op: 'set', object: first, props: { points: 'AAAAAAAAAAD/' } };

  expect(applyTo([objectOf('stroke', first)], [operation]).result).toMatchObject({
    reason: 'invalid',
  });
});

it.each([
  ['on this board', new Set([unknown]), 'accepted'],
  ['nobody has stored for this board', new Set<Id>(), 'rejected'],
])('B16: with an image %s should answer that it is %s', (_case, media, status) => {
  const props = { ...objectOf('image', table).props, media: unknown };
  const operation = createOperationOf(table, 'image', props);

  expect(applyTo([], [operation], { media }).result.status).toBe(status);
});

it.each([
  ['with access', new Set([unknown]), 'accepted'],
  ['without access', new Set<Id>(), 'rejected'],
])(
  'OBJ-09: with a person %s made responsible should answer that it is %s',
  (_case, accounts, status) => {
    const results = (['card', 'note', 'shape'] as const).map(
      (kind) =>
        applyTo([objectOf(kind, table)], [set({ assignee: unknown })], { accounts }).result.status,
    );

    expect(results).toEqual([status, status, status]);
  },
);

it('with a text only another kind has should keep it when the object is converted', () => {
  const description = { ...emptyTextField(table), content: richText('Details') };
  const card = withText(objectOf('card', table), 'description', description);

  const { state } = acceptedBy([card], [{ op: 'convert', object: table, kind: 'note' }]);

  expect(state.objects.get(table)?.texts['description']).toEqual(description);
});

it('HIS-01: with the height of a row changed should not bring back a text it once had', () => {
  const removedTexts = new Map([
    [`${table}/${cell}`, textOf(writtenTable(), cell) ?? emptyTextField(table)],
  ]);

  const { state } = acceptedBy(
    [tableObject()],
    [set({ [`rows/${first}`]: { ...row, height: 96 } })],
    {
      removedTexts,
    },
  );

  expect(state.objects.get(table)?.texts).toEqual(tableObject().texts);
});

it('OBJ-06 AK4: with a line moved by somebody before a part of it is erased should leave out the pieces', () => {
  const [line, piece] = [testId(0x81), testId(0x82)];
  const moved = { ...objectOf('stroke', line), changedSeqs: { x: 9 } };
  const operations: Operation[] = [
    { op: 'delete', object: line, ifUnchangedSince: 5 },
    createKindOf(piece, 'stroke'),
  ];

  const { state, result } = acceptedBy([moved], operations, { onlyIf: [line] });

  expect([...state.objects.keys()]).toEqual([line]);
  expect(result.overruled).toMatchObject([
    { object: line, cause: 'changed' },
    { object: piece, cause: 'changed' },
  ]);
});
