import {
  creationLike,
  emptyTextField,
  type BoardObject,
  type Id,
  type Operation,
  type PropsByKind,
} from '@zukumi/model';
import { beforeEach, expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { stackUp } from '../kinds/stack/stack-operations';
import { highestOrder } from './adoption';
import { adopt, type AdoptionOptions } from './old-change';
import { newId } from './test-support';

const content = {
  type: 'doc' as const,
  content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Ladder' }] }],
};
let objects: Map<Id, BoardObject>;
let options: AdoptionOptions;
let note: BoardObject;

beforeEach(() => {
  note = boardObject('note', {}, { id: newId() });
  objects = new Map([[note.id, note]]);
  options = {
    view: {
      get: (id) => objects.get(id),
      ids: () => objects.keys(),
      get size() {
        return objects.size;
      },
    },
    renamed: new Map(),
    place: { x: 7, y: 8 },
    newId,
    textUpdate: () => 'update',
  };
});

const waiting = (operations: Operation[], texts: Parameters<typeof adopt>[0]['texts'] = []) => ({
  transaction: { id: newId(), operations },
  base: { epoch: newId(), seq: 1 },
  createdAt: 0,
  texts,
  conditional: true,
  own: {},
});

it('ZUS-04 AK3: with values and deletions should apply them without their old conditions', () => {
  const { operations } = adopt(
    waiting([
      { op: 'set', object: note.id, props: { x: 1 }, ifUnchangedSince: { x: 1 } },
      { op: 'delete', object: note.id, ifUnchangedSince: 3 },
    ]),
    options,
  );

  expect(operations).toEqual([
    { op: 'set', object: note.id, props: { x: 1 } },
    { op: 'delete', object: note.id },
  ]);
});

it('OBJ-02 AK2: with a deletion meant for a blank object should keep that condition', () => {
  const { operations } = adopt(
    waiting([{ op: 'delete', object: note.id, ifUnchangedSince: 3, onlyIfBlank: true }]),
    options,
  );

  expect(operations).toEqual([{ op: 'delete', object: note.id, onlyIfBlank: true }]);
});

it.each([
  ['words of somebody else', 'Ladder', 0],
  ['nothing', '', 1],
])(
  'OBJ-04 AK22: with a text on a connector left empty and %s in it by now should clear away only an empty one',
  (_case, text, count) => {
    const [field, entry] = [`caption/${note.id}`, `captions/${note.id}`];
    const words = text === '' ? [] : content.content;
    const line = boardObject('connector', { [entry]: { at: 0.25, offset: 0 } }, { id: newId() });
    const written = { ...emptyTextField(line.id), content: { ...content, content: words } };
    objects.set(line.id, { ...line, texts: { [field]: written } });

    const { operations } = adopt(
      waiting([
        {
          op: 'set',
          object: line.id,
          props: { [entry]: null },
          ifUnchangedSince: { [`text:${field}`]: 1 },
        },
      ]),
      options,
    );

    expect(operations).toHaveLength(count);
  },
);

it('ZFL-13 AK2: with a creation taken back should keep it from taking comments along', () => {
  const { operations } = adopt(
    waiting([{ op: 'delete', object: note.id, ifUnchangedSince: 3, unlessDiscussed: true }]),
    options,
  );

  expect(operations).toEqual([{ op: 'delete', object: note.id, unlessDiscussed: true }]);
});

it('ZUS-04 AK3: with an object converted should convert it instead of deleting it', () => {
  const { operations } = adopt(
    waiting([{ op: 'convert', object: note.id, kind: 'shape', ifUnchangedSince: 3 }]),
    options,
  );

  expect(operations).toEqual([{ op: 'convert', object: note.id, kind: 'shape' }]);
});

it('ZUS-04 AK3: with an object that is gone should leave out what concerns it', () => {
  const gone = newId();

  const { operations } = adopt(
    waiting([
      { op: 'set', object: gone, props: { x: 1 } },
      { op: 'delete', object: gone },
      { op: 'restore', object: note.id },
    ]),
    options,
  );

  expect(operations).toEqual([]);
});

it('ZUS-04 AK3: with a deleted object to restore should restore it', () => {
  const gone = newId();

  const { operations } = adopt(waiting([{ op: 'restore', object: gone }]), options);

  expect(operations).toEqual([{ op: 'restore', object: gone }]);
});

it('ZUS-04 AK3: with an object created and changed should give it a new id for all that follows', () => {
  const former = newId();

  const { operations } = adopt(
    waiting([
      creationLike(boardObject('note'), former),
      { op: 'set', object: former, props: { x: 5 } },
    ]),
    options,
  );
  const later = adopt(waiting([{ op: 'set', object: former, props: { x: 9 } }]), {
    ...options,
    view: { ...options.view, get: () => note, size: 1 },
  });

  const renamed = operations[0]?.object;
  expect(renamed).not.toBe(former);
  expect(operations[1]).toEqual({ op: 'set', object: renamed, props: { x: 5 } });
  expect(later.operations[0]?.object).toBe(renamed);
});

it('ZUS-04 AK3: with text for an object that is still there should replace its text as a whole', () => {
  const field = { object: note.id, field: 'text', content };

  const { operations, texts } = adopt(
    waiting(
      [{ op: 'text', object: note.id, field: 'text', generation: note.id, update: 'old' }],
      [field],
    ),
    options,
  );

  const { generation } = note.texts['text'] ?? emptyTextField(note.id);
  expect(operations).toEqual([
    { op: 'text', object: note.id, field: 'text', generation, update: 'update' },
  ]);
  expect(texts).toEqual([field]);
});

it('ZUS-04 AK3: with text for an object that is gone should put it on a new note on top', () => {
  const { operations, texts } = adopt(
    waiting([], [{ object: newId(), field: 'text', content }]),
    options,
  );

  const [created, written] = operations;
  expect(created).toMatchObject({ op: 'create', kind: 'note', props: { x: 7, y: 8 } });
  expect(written).toMatchObject({ op: 'text', object: created?.object, update: 'update' });
  expect(texts[0]?.object).toBe(created?.object);
  const order = created?.op === 'create' ? created.props['order'] : undefined;
  expect(typeof order === 'string' && order > note.props.order).toBe(true);
});

it('OBJ-08, ZUS-04 AK3: with text of a table row that is gone should put it on a new note', () => {
  const table = boardObject('table', {}, { id: newId() });
  objects.set(table.id, table);

  const { operations, texts } = adopt(
    waiting([], [{ object: table.id, field: `cell/${newId()}/${newId()}`, content }]),
    options,
  );

  expect(operations).toMatchObject([
    { op: 'create', kind: 'note' },
    { op: 'text', object: operations[0]?.object, field: 'text' },
  ]);
  expect(texts).toEqual([{ object: operations[0]?.object, field: 'text', content }]);
});

it('OBJ-08, ZUS-04 AK3: with one row gone should leave everything else with the table', () => {
  const [row, column] = [newId(), newId()];
  // One property per row and column, which the types only know as a pattern.
  const rows: Pick<PropsByKind['table'], `rows/${string}`> = {
    [`rows/${row}`]: { rank: 'V00000', height: 40 },
  };
  const columns: Pick<PropsByKind['table'], `columns/${string}`> = {
    [`columns/${column}`]: { rank: 'V00000', width: 120 },
  };
  const table = boardObject('table', { ...rows, ...columns }, { id: newId() });
  objects.set(table.id, table);
  const present = { object: table.id, field: `cell/${row}/${column}`, content };
  adopt(waiting([], [{ ...present, field: `cell/${newId()}/${column}` }]), options);

  const { texts } = adopt(waiting([], [present]), options);
  const { operations } = adopt(
    waiting([
      { op: 'set', object: table.id, props: { x: 5 } },
      { op: 'delete', object: table.id },
    ]),
    options,
  );

  expect(texts).toEqual([present]);
  expect(operations.map(({ object }) => object)).toEqual([table.id, table.id]);
});

it('OBJ-08, ZUS-04 AK3: with several cells of a table that is gone should give each its own note', () => {
  const table = newId();
  const cell = () => ({ object: table, field: `cell/${newId()}/${newId()}`, content });

  const { operations, texts } = adopt(waiting([], [cell(), cell()]), options);
  const later = adopt(waiting([{ op: 'delete', object: table }]), options);

  expect(operations.map(({ op }) => op)).toEqual(['create', 'text', 'create', 'text']);
  expect(new Set(texts.map(({ object }) => object)).size).toBe(2);
  expect(texts.every(({ field }) => field === 'text')).toBe(true);
  // Deleting the table long ago is no reason to delete what has just been saved.
  expect(later.operations).toEqual([]);
});

it('with an empty board should have no topmost object', () => {
  objects.clear();

  expect(highestOrder(options.view)).toBeNull();
});

it('ZUS-04 AK3: with notes put on a new stack should lay them on it under its new id', () => {
  const other = boardObject('note', {}, { id: newId() });
  objects.set(other.id, other);
  const former = newId();
  const stacked = stackUp([note, other], options.view, former);

  const { operations } = adopt(waiting(stacked?.operations ?? []), options);

  const stack = operations.find(({ op }) => op === 'create')?.object;
  const parents = operations.flatMap((each) => (each.op === 'set' ? each.props['parent'] : []));
  expect(stack).not.toBe(former);
  expect(parents).toEqual([stack, stack]);
});

it('ZUS-04 AK3: with an object named before it is created should name it by its new id', () => {
  const frame = newId();
  const { props } = boardObject('frame');

  const { operations } = adopt(
    waiting([
      { op: 'set', object: note.id, props: { parent: frame } },
      { op: 'create', object: frame, kind: 'frame', props },
    ]),
    options,
  );

  expect(operations[0]).toEqual({
    op: 'set',
    object: note.id,
    props: { parent: operations[1]?.object },
  });
});
