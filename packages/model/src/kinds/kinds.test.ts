import { expect, it } from 'vitest';
import { exampleObject } from '../example-object.ts';
import { newObject } from '../object-changes.ts';
import { isAllowedChange } from '../known-names.ts';
import {
  boardObjectSchema,
  completeObject,
  objectSize,
  propsOf,
  type BoardObject,
} from '../objects.ts';
import type { SentOperation } from '../operations.ts';
import { emptyTextField } from '../rich-text.ts';
import { without } from '../typed-object.ts';
import {
  alice,
  createNote,
  createOperationOf,
  noteObject,
  noteProps,
  objectOf,
  richText,
  testId,
} from '../test-support/factories.ts';
import { entriesOf } from './definition.ts';
import { kinds, objectKinds } from './index.ts';
import { changeNoteFormat, type NoteProps } from './note.ts';

const id = testId(1);
const note: NoteProps = { ...kinds.note.defaults(), ...noteProps({ x: 100, scale: 1.4 }) };
const base = { x: 0, y: 0, order: 'V00000' };

function centreOf(props: NoteProps): number {
  return props.x + kinds.note.size(props).width / 2;
}

/** A browser can send any name, also one that every object has. */
function operationOfKind(kind: string): Extract<SentOperation, { op: 'create' }> {
  return { ...createNote(id), kind };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Only for the text of an object. */
function parsedObject(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  if (!isRecord(parsed)) throw new Error('This is not an object');
  return parsed;
}

it.each(['normal', 'wide'] as const)(
  'NOT-02 AK1: with a change to the format %s should keep height and centre',
  (format) => {
    const other = { ...note, format: format === 'wide' ? 'normal' : 'wide' } as const;

    const changed = { ...other, ...changeNoteFormat(other, format) };

    expect(changed.format).toBe(format);
    expect(centreOf(changed)).toBeCloseTo(centreOf(other));
    expect(kinds.note.size(changed).height).toBe(kinds.note.size(other).height);
  },
);

it('OBJ-14 AK6: with a new shape should put its text in the middle both ways', () => {
  expect(kinds.shape.defaults()).toMatchObject({ align: 'center', verticalAlign: 'middle' });
});

it('OBJ-08: with a new table should have large text in the middle of the height', () => {
  expect(kinds.table.defaults()).toMatchObject({
    fontSize: 26,
    align: 'start',
    verticalAlign: 'middle',
  });
});

it('OBJ-08: with a table from before the look of its text could be chosen should keep the look', () => {
  const table = exampleObject('table', id);
  const props = Object.fromEntries(
    Object.entries(propsOf(table)).filter(
      ([name]) => !['density', 'fontSize', 'align', 'verticalAlign'].includes(name),
    ),
  );

  const read = boardObjectSchema.parse({ ...table, props });

  expect(read.props).toEqual({
    ...props,
    ...{ density: 'compact', fontSize: 16, align: 'start', verticalAlign: 'top' },
  });
});

it('OBJ-08: with one part of the look of a table changed should leave the others alone', () => {
  expect(kinds.table.changeSchema.parse({ align: 'end' })).toEqual({ align: 'end' });
});

it('NOT-02 AK1: with the same format should not move the note', () => {
  expect(changeNoteFormat(note, note.format)).toEqual({ format: note.format, x: note.x });
});

it.each(['width', 'height'])(
  'NOT-02 AK2: with the property %s should not allow the change of a note',
  (name) => {
    expect(isAllowedChange(noteObject(id), { [name]: 300 })).toBe(false);
  },
);

it('NOT-02 AK3: with a width should not create a note', () => {
  const operation = createNote(id);

  const object = newObject(
    createOperationOf(id, operation.kind, { ...operation.props, width: 300 }),
    alice,
    1,
  );

  expect(object).toBeNull();
});

it('with a wide note of any scale should keep the ratio of the format', () => {
  const { width, height } = kinds.note.size({ ...note, format: 'wide', scale: 3 });

  expect(width / Number(height)).toBeCloseTo(1.7);
});

it.each([
  [0.3, true],
  [4, true],
  [0.29, false],
  [4.01, false],
])('with the scale %d should answer %s', (scale, expected) => {
  expect(isAllowedChange(noteObject(id), { scale })).toBe(expected);
});

it.each([
  ['an author', { author: alice }],
  ['an unknown color', { color: 'neon' }],
  ['an invalid order key', { order: 'V' }],
  ['a missing value', { x: undefined }],
  ['a position that is not finite', { x: Number.POSITIVE_INFINITY }],
  ['a position far outside', { x: 1e12 }],
  ['the prototype', parsedObject('{"__proto__":{"x":1}}')],
])('with %s should not allow the change of a note', (_case, props) => {
  expect(isAllowedChange(noteObject(id), props)).toBe(false);
});

it('with the prototype should not allow the change of a kind with entries', () => {
  const props: unknown = JSON.parse('{"__proto__":{"x":1}}');

  expect(kinds.card.changeSchema.safeParse(props).success).toBe(false);
});

it('NOT-08 AK1: with a label should allow it on a note up to 40 characters', () => {
  const name = `labels/${id}`;

  expect(isAllowedChange(noteObject(id), { [name]: 'x'.repeat(40) })).toBe(true);
  expect(isAllowedChange(noteObject(id), { [name]: 'x'.repeat(41) })).toBe(false);
  expect(isAllowedChange(noteObject(id), { [name]: null })).toBe(true);
});

it('with an unknown kind should not create an object', () => {
  const operation = operationOfKind('constructor');

  expect(newObject(operation, alice, 1)).toBeNull();
});

it.each(objectKinds)('with the defaults of the kind %s should fit its own schema', (kind) => {
  expect(kinds[kind].schema.safeParse({ ...base, ...kinds[kind].defaults() }).success).toBe(true);
});

it('with a created note should note the author and an empty text', () => {
  const object = newObject(createNote(id), alice, 7);

  expect(object).toMatchObject({
    props: { author: alice },
    texts: { text: { generation: id, content: { content: [{ type: 'paragraph' }] } } },
    createdSeq: 7,
    changedSeqs: {},
  });
});

it('with a new shape should start in the size of the design', () => {
  expect(kinds.shape.defaults()).toMatchObject({ width: 240, height: 160, fontSize: 26 });
});

const denseKinds = [
  'card',
  'frame',
  'kanban',
  'lanes',
  'link_card',
  'mindmap_node',
  'table',
] as const;

it.each([
  ['nothing written', 184, '', 96],
  ['a single letter', 13, 'A', 96],
  ['a longer text', 200, 'Leihen und zurückbringen', 232],
])('OBJ-11: with %s in a topic should be as wide as it is drawn', (_case, width, text, size) => {
  const topic = exampleObject(
    'mindmap_node',
    id,
    { width },
    { text: { ...emptyTextField(id), content: richText(text) } },
  );

  expect(objectSize(topic).width).toBe(size);
});

it.each(denseKinds)('OBJ-08: with a new %s should be regular', (kind) => {
  expect(kinds[kind].defaults()).toMatchObject({ density: 'regular' });
});

it.each(denseKinds)(
  'OBJ-08: with a %s that says nothing of its density should be compact',
  (kind) => {
    const object = exampleObject(kind, id);
    const props = without(propsOf(object), 'density');

    const read = boardObjectSchema.parse({ ...object, props });

    expect(read.props).toEqual({ ...props, density: 'compact' });
  },
);

it('with another variant should allow the change of a shape', () => {
  const shape = newObject(
    { op: 'create', object: id, kind: 'shape', props: { ...base, ...kinds.shape.defaults() } },
    alice,
    1,
  );

  expect(shape !== null && isAllowedChange(shape, { variant: 'diamond' })).toBe(true);
  expect(shape?.props).not.toHaveProperty('author');
});

it.each<
  [string, Pick<BoardObject, 'kind' | 'props'>, { width: number; height: number | 'content' }]
>([
  ['note', { kind: 'note', props: note }, { width: 280, height: 280 }],
  [
    'shape',
    { kind: 'shape', props: { ...base, ...kinds.shape.defaults() } },
    { width: 240, height: 160 },
  ],
  [
    'text',
    { kind: 'text', props: { ...base, ...kinds.text.defaults() } },
    { width: 624, height: 'content' },
  ],
])('with a %s should return its size', (_case, object, size) => {
  expect(objectSize(object)).toEqual(size);
});

const addedLater = [
  'parent',
  'groups',
  'locked',
  'protected',
  'rotation',
  'fontSize',
  'textColor',
  'verticalAlign',
  'assignee',
];

it('with a shape from before some properties existed should read it with their defaults', () => {
  const shape = objectOf('shape', id);
  // New shapes have a larger text, but whatever is there already keeps its look.
  const complete = { ...shape, props: { ...propsOf(shape), fontSize: 18 } };
  const props = Object.fromEntries(
    Object.entries(complete.props).filter(([name]) => !addedLater.includes(name)),
  );

  expect(boardObjectSchema.parse({ ...complete, props })).toEqual(complete);
  expect(completeObject({ ...complete, props })).toEqual(complete);
});

it('OBJ-05: with a frame from before its look could be chosen should read it with the usual one', () => {
  const frame = objectOf('frame', id);
  const { corners, cornersAt, lineColor, ...others } = propsOf(frame);
  const { edgeTop, edgeRight, edgeBottom, edgeLeft, ...older } = others;
  const usual = { corners, cornersAt, lineColor, edgeTop, edgeRight, edgeBottom, edgeLeft };

  expect(usual).toEqual({
    ...{ corners: 'slight', cornersAt: 'all', lineColor: 'usual' },
    ...{ edgeTop: 'smooth', edgeRight: 'smooth', edgeBottom: 'smooth', edgeLeft: 'smooth' },
  });
  expect(boardObjectSchema.parse({ ...frame, props: older })).toEqual(frame);
  expect(completeObject({ ...frame, props: older })).toEqual(frame);
});

it('OBJ-14 AK12: with a shape that kept the person of the note it has been should name them again', () => {
  const { props, ...shape } = objectOf('shape', id);
  const older = Object.fromEntries(
    Object.entries(propsOf({ props })).filter(([name]) => !addedLater.includes(name)),
  );
  const retained = { assignee: alice, format: 'wide' };

  const complete = completeObject({ ...shape, props: older, retained });

  expect(complete.props).toMatchObject({ assignee: alice, textColor: 'ink' });
  expect(complete.retained).toEqual({ format: 'wide' });
});

it('OBJ-14 AK12: with a saved change from a note to a shape should name the person as well', () => {
  const change = { op: 'convert', object: id, kind: 'shape', previous: 3 } as const;

  const complete = completeObject({
    ...change,
    props: { fill: 'mint' },
    retained: { assignee: alice },
  });

  expect(complete).toMatchObject({ ...change, props: { fill: 'mint', assignee: alice } });
  expect(complete.retained).toEqual({});
});

/** Only the server makes sheets, so they do not come from an operation. */
const sheet: BoardObject = {
  id,
  kind: 'hidden_sheet',
  props: { ...kinds.hidden_sheet.defaults(), x: 0, y: 0, order: 'V00000' },
  texts: {},
  createdSeq: 1,
  changedSeqs: {},
};

it.each(objectKinds)('with a complete object of the kind %s should leave it as it is', (kind) => {
  const object = kind === 'hidden_sheet' ? sheet : objectOf(kind, id);

  expect(completeObject(object)).toBe(object);
  expect(boardObjectSchema.parse(object)).toEqual(object);
});

it('with properties of a newer version should keep them when reading', () => {
  const object = objectOf('frame', id);
  const props = { ...object.props, glow: 'soft' };

  expect(boardObjectSchema.parse({ ...object, props }).props).toEqual(props);
});

it.each([
  ['nine groups in each other', { groups: [0, 1, 2, 3, 4, 5, 6, 7, 8].map(testId) }],
  ['the same group twice', { groups: [testId(1), testId(1)] }],
  ['a full turn', { rotation: 360 }],
  ['a turn to the left', { rotation: -1 }],
])('with %s should not allow the change', (_case, props) => {
  expect(isAllowedChange(objectOf('shape', id), props)).toBe(false);
});

it('OBJ-04: with a place of its own should not allow the change of a connector', () => {
  expect(isAllowedChange(objectOf('connector', id), { x: 5 })).toBe(false);
});

it('OBJ-12 AK2: with an address no browser understands should refuse the card, but read a saved one', () => {
  const url = 'https://a:99999';
  const props = { ...base, ...kinds.link_card.defaults(), url };
  const saved = { ...objectOf('link_card', id), props };

  const created = newObject({ op: 'create', object: id, kind: 'link_card', props }, alice, 1);

  expect(created).toBeNull();
  expect(isAllowedChange(objectOf('link_card', id), { url })).toBe(false);
  expect(boardObjectSchema.safeParse(saved).success).toBe(true);
});

it('with something a newer version keeps below an entry should read the board without it', () => {
  const table = exampleObject('table', testId(1));
  const newer = { ...table, props: { ...table.props, 'columns/x/y': { future: true } } };

  const read = boardObjectSchema.parse(newer);

  expect(read.props).toHaveProperty(['columns/x/y'], { future: true });
  expect(read.kind === 'table' && entriesOf(read.props, 'columns')).toEqual(
    entriesOf(table.props, 'columns'),
  );
});
