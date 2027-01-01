import { expect, it } from 'vitest';
import type { Id } from './base.ts';
import { cellField } from './kinds/table.ts';
import { limits } from './limits.ts';
import { withProps } from './object-changes.ts';
import { propsOf, type BoardObject } from './objects.ts';
import type { SentOperation } from './operations.ts';
import { emptyTextField, type TextField } from './rich-text.ts';
import { acceptedBy, applyTo } from './test-support/applying.ts';
import { noteObject, objectOf, richText, testId } from './test-support/factories.ts';
import { textUpdateFrom } from './text/index.ts';

const table = testId(1);
const row = { height: 60, rank: 'V00000' };
const column = { width: 160, rank: 'V00000' };
const most = limits.operationsPerTransaction;

function many<Item>(count: number, make: (index: number) => Item): Item[] {
  return Array.from({ length: count }, (_, index) => make(index));
}

/** As large as a table can get: every cell written, and as many removed rows and columns as fit. */
function largestTable(): BoardObject {
  const names = (first: number): Id[] =>
    many(limits.collectionEntries, (index) => testId(first + index));
  const [rows, columns] = [names(0x10_000), names(0x20_000)];
  const cells = rows
    .slice(0, 100)
    .flatMap((each) => columns.slice(0, 30).map((other) => cellField(each, other)));
  const props = {
    ...Object.fromEntries(rows.map((id, index) => [`rows/${id}`, index < 100 ? row : null])),
    ...Object.fromEntries(
      columns.map((id, index) => [`columns/${id}`, index < 30 ? column : null]),
    ),
  };
  const changed = [...Object.keys(props), ...cells.map((field) => `text:${field}`)];
  return {
    ...withProps(objectOf('table', table), props),
    texts: Object.fromEntries(cells.map((field) => [field, emptyTextField(table)])),
    changedSeqs: Object.fromEntries(changed.map((name) => [name, 5])),
  };
}

function typedIn([field, text]: [string, TextField]): SentOperation {
  const update = textUpdateFrom(richText('Kasse'), text);
  return { op: 'text', object: table, field, generation: text.generation, update };
}

const limitReached = { status: 'rejected', reason: 'limit_reached', object: table };

it('with one object of many entries changed again and again should refuse the transaction', () => {
  const removed = many(700, (index) => [`rows/${testId(0x10_000 + index)}`, null] as const);
  const object = withProps(objectOf('table', table), Object.fromEntries(removed));
  const operations = many(most, (x): SentOperation => ({ op: 'set', object: table, props: { x } }));

  expect(applyTo([object], operations).result).toMatchObject(limitReached);
});

it('with one large object deleted and restored again and again should refuse the transaction', () => {
  const operations = many(most, (index): SentOperation => ({
    op: index % 2 === 0 ? 'delete' : 'restore',
    object: table,
  }));

  expect(applyTo([largestTable()], operations).result).toMatchObject(limitReached);
});

it('with one row of a large table removed and brought back again and again should refuse the transaction', () => {
  const object = largestTable();
  const name = Object.keys(propsOf(object)).find((each) => each.startsWith('rows/')) ?? '';
  const operations = many(most, (index): SentOperation => ({
    op: 'set',
    object: table,
    props: { [name]: index % 2 === 0 ? null : row },
  }));

  expect(applyTo([object], operations).result).toMatchObject(limitReached);
});

it('with all rows of the largest table removed and brought back should save both', () => {
  const object = largestTable();
  const rows = Object.entries(propsOf(object)).filter(
    ([name, value]) => name.startsWith('rows/') && value !== null,
  );
  const removed = Object.fromEntries(rows.map(([name]) => [name, null]));

  const { state } = acceptedBy(
    [object],
    [
      { op: 'set', object: table, props: removed },
      { op: 'set', object: table, props: Object.fromEntries(rows) },
    ],
  );

  expect(Object.keys(state.objects.get(table)?.texts ?? {})).toHaveLength(3_000);
});

it('with the largest table deleted and restored should save both', () => {
  const { state } = acceptedBy(
    [largestTable()],
    [
      { op: 'delete', object: table },
      { op: 'restore', object: table },
    ],
  );

  expect(Object.keys(state.objects.get(table)?.texts ?? {})).toHaveLength(3_000);
});

it('with a long text saved again and again should refuse the transaction', () => {
  const long = { ...emptyTextField(table), content: richText('x'.repeat(limits.textCharacters)) };
  const note: BoardObject = { ...noteObject(table), texts: { text: long } };
  const operations = many(most, (index): SentOperation => ({
    op: index % 2 === 0 ? 'delete' : 'restore',
    object: table,
  }));

  expect(applyTo([note], operations).result).toMatchObject(limitReached);
});

/** The largest table with looks somebody else has given meanwhile, and a late change of two cells per row. */
function lateLooks(): { object: BoardObject; change: SentOperation; looks: string[] } {
  const bare = largestTable();
  const present = (collection: string): string[] =>
    Object.entries(propsOf(bare)).flatMap(([name, value]) =>
      name.startsWith(collection) && value !== null ? [name.slice(collection.length)] : [],
    );
  const [free = '', taken = '', ...others] = present('columns/');
  const looks = present('rows/').map((id) => `looks/${id}`);
  const each = (value: unknown): Record<string, unknown> =>
    Object.fromEntries(looks.map((name) => [name, value]));
  const theirs = Object.fromEntries([taken, ...others].map((id) => [id, { fontSize: 12 }]));
  const filled = withProps(bare, each(theirs));
  return {
    looks,
    object: { ...filled, changedSeqs: { ...filled.changedSeqs, ...withNumber(looks, 5) } },
    change: {
      op: 'set',
      object: table,
      props: each({ [free]: { fontSize: 40 }, [taken]: { fontSize: 40 } }),
      basis: each({}),
      ifUnchangedSince: withNumber(looks, 4),
    },
  };
}

function withNumber(names: readonly string[], seq: number): Record<string, number> {
  return Object.fromEntries(names.map((name) => [name, seq]));
}

it('OBJ-08 AK7: with late looks for all rows of the largest table should add them and keep those of others', () => {
  const { object, change, looks } = lateLooks();

  const { state } = acceptedBy([object], [change]);

  const saved = propsOf(state.objects.get(table) ?? object);
  const sizes = looks.map((name) =>
    JSON.stringify(saved[name])
      .match(/"fontSize":\d+/gu)
      ?.sort(),
  );
  const wanted = [...many(29, () => '"fontSize":12'), '"fontSize":40'];
  expect(sizes).toEqual(many(100, () => wanted));
});

it('OBJ-08 AK7: with late looks for all rows sent again and again should refuse the transaction', () => {
  const { object, change } = lateLooks();

  const { result } = applyTo(
    [object],
    many(100, () => change),
  );

  expect(result).toMatchObject(limitReached);
});

it('with as many texts as allowed written into the largest table should save all of them', () => {
  const object = largestTable();
  const cells = Object.entries(object.texts).slice(0, limits.textUpdatesPerTransaction);

  const { entry } = acceptedBy([object], cells.map(typedIn));

  expect(entry.operations).toHaveLength(limits.textUpdatesPerTransaction);
});

it('with each row and column of the largest table changed by itself should save all of them', () => {
  const object = largestTable();
  const operations = Object.entries(propsOf(object)).flatMap(([name, value]): SentOperation[] =>
    name.includes('/') && value !== null
      ? [{ op: 'set', object: table, props: { [name]: value } }]
      : [],
  );

  expect(operations).toHaveLength(130);
  expect(acceptedBy([object], operations).entry.operations).toHaveLength(130);
});

const notes = many(most, (index) => noteObject(testId(0x30_000 + index)));

it.each<[string, (id: Id) => SentOperation]>([
  ['moved', (object) => ({ op: 'set', object, props: { x: 7, y: 8 } })],
  ['converted', (object) => ({ op: 'convert', object, kind: 'card' })],
  ['deleted', (object) => ({ op: 'delete', object })],
])('with as many objects as allowed %s at once should save all of them', (_change, change) => {
  const { entry } = acceptedBy(
    notes,
    notes.map(({ id }) => change(id)),
  );

  expect(entry.operations).toHaveLength(most);
});

it('with as many objects as allowed brought back at once should save all of them', () => {
  const deleted = new Map(notes.map((note) => [note.id, note]));
  const operations = notes.map(({ id }): SentOperation => ({ op: 'restore', object: id }));

  const { state } = acceptedBy([], operations, { deleted });

  expect(state.objects.size).toBe(most);
});

it('with one note changed as often as allowed should save all of it', () => {
  const operations = many(most, (x): SentOperation => ({ op: 'set', object: table, props: { x } }));

  const { state } = acceptedBy([noteObject(table)], operations);

  expect(state.objects.get(table)?.props.x).toBe(most - 1);
});
