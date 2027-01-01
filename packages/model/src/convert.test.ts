import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { paperColors } from './colors.ts';
import { convertible, convertObject, type ConvertibleKind } from './convert.ts';
import { kinds } from './kinds/index.ts';
import { withProps, withText } from './object-changes.ts';
import { boardObjectSchema, objectSize, type BoardObject } from './objects.ts';
import {
  alice,
  bob,
  noteObject,
  objectOf,
  richText,
  shapeObject,
  testId,
} from './test-support/factories.ts';

const id = testId(1);
const seed = 20_261_223;

function converted(object: BoardObject, kind: ConvertibleKind): BoardObject {
  const result = convertObject(object, kind, bob);
  if (result === null) throw new Error('Both kinds can be converted');
  return result;
}

function centreOf(object: BoardObject): { x: number; y: number } {
  const { width, height } = objectSize(object);
  return { x: object.props.x + width / 2, y: object.props.y + Number(height) / 2 };
}

it('OBJ-09 AK1: with a note should become a shape of the same size and colour with its text', () => {
  const text = { generation: id, content: richText('Kasse'), state: 'AAAA' };
  const note = withText(noteObject(id, { scale: 1.4, color: 'mint', x: 10 }), 'text', text);

  const shape = converted(note, 'shape');

  expect(shape).toMatchObject({
    id,
    kind: 'shape',
    props: { x: 10, width: 280, height: 280, fill: 'mint', order: note.props.order },
    texts: { text },
  });
});

it('OBJ-09 AK1: with a note converted there and back should be the same note', () => {
  const note = withProps(noteObject(id, { format: 'wide', scale: 0.77, fontSizeLimit: 14 }), {
    x: 3.217,
    author: alice,
  });

  const { props } = converted(converted(note, 'shape'), 'note');

  expect(props).toEqual(note.props);
});

it('OBJ-09 AK1: with a shape converted there and back should keep fill, border and size', () => {
  const shape = shapeObject(id, {
    variant: 'star',
    fill: 'none',
    stroke: 'brick',
    width: 333,
    height: 90,
  });

  const { props } = converted(converted(shape, 'note'), 'shape');

  expect(props).toMatchObject({
    variant: 'star',
    fill: 'none',
    stroke: 'brick',
    width: 333,
    height: 90,
  });
});

const directions = convertible.flatMap((from) =>
  convertible.filter((to) => to !== from).map((to) => [from, to] as const),
);

it.each(directions)(
  'OBJ-14 AK12: with a %s turned into a %s should keep who takes care of it',
  (from, to) => {
    const people = { assignee: alice, [`assignees/${bob}`]: { rank: 'V00000' } };
    const object = withProps(objectOf(from, id), people);

    expect(converted(object, to).props).toMatchObject(people);
  },
);

it('OBJ-14 AK12: with a new person at the shape should name them at the note as well', () => {
  const shape = converted(noteObject(id, { assignee: alice }), 'shape');

  const { props } = converted(withProps(shape, { assignee: bob }), 'note');

  expect(props).toMatchObject({ assignee: bob });
});

it('OBJ-09 AK1: with a colour changed in between should keep the new one', () => {
  const note = converted(shapeObject(id, { fill: 'none', stroke: 'brick' }), 'note');

  const { props } = converted(withProps(note, { color: 'sky' }), 'shape');

  expect(props).toMatchObject({ fill: 'sky', stroke: 'brick' });
});

it('OBJ-09 AK1: with a card turned into a note should keep due date, labels and description', () => {
  const label = `labels/${testId(7)}`;
  const description = { generation: id, content: richText('Details'), state: 'AAAA' };
  const card = withText(
    withProps(converted(noteObject(id), 'card'), { due: '2027-01-15', [label]: 'Kasse' }),
    'description',
    description,
  );

  const back = converted(converted(card, 'note'), 'card');

  expect(back.props).toMatchObject({ due: '2027-01-15', [label]: 'Kasse' });
  expect(back.texts['description']).toEqual(description);
});

it('OBJ-09 AK1: with a card kept without a density should come back compact', () => {
  const note = converted(objectOf('card', id, { width: 240 }), 'note');
  const retained = Object.fromEntries(
    Object.entries(note.retained ?? {}).filter(([name]) => name !== 'density'),
  );

  const { props } = converted({ ...note, retained }, 'card');

  expect(props).toMatchObject({ width: 240, density: 'compact' });
});

it('OBJ-09 AK1: with a note that has never been a card should become a regular one', () => {
  expect(converted(noteObject(id), 'card').props).toMatchObject({ density: 'regular' });
});

it('NOT-02 AK3: with any shape should become a note of one of the two formats', async () => {
  const length = fc.integer({ min: 10, max: 50_000 }).map((value) => value / 10);
  await fc.assert(
    fc.property(length, length, fc.constantFrom(...paperColors), (width, height, fill) => {
      const shape = shapeObject(id, { width, height, fill });

      const note = converted(shape, 'note');

      expect(kinds.note.schema.safeParse(note.props).success).toBe(true);
      expect(note.props).not.toHaveProperty('width');
      expect(centreOf(note).x).toBeCloseTo(centreOf(shape).x, 2);
      expect(centreOf(note).y).toBeCloseTo(centreOf(shape).y, 2);
    }),
    { seed },
  );
});

it('NOT-02 AK3: with a wide shape should become a wide note', () => {
  expect(converted(shapeObject(id, { width: 340, height: 200 }), 'note').props).toMatchObject({
    format: 'wide',
    scale: 1,
  });
});

it('NOT-07: with a shape nobody has written as a note should name who converts it', () => {
  expect(converted(shapeObject(id), 'note').props).toMatchObject({ author: bob });
});

it.each(['shape', 'card'] as const)(
  'NOT-07 AK3: with an anonymous note turned into a %s and back by somebody should name nobody',
  (other) => {
    const note = withProps(noteObject(id), { author: null });

    const { props } = converted(converted(note, other), 'note');

    expect(props).toMatchObject({ author: null });
  },
);

it('with a shape at the very edge should stay within the coordinates a board allows', () => {
  const shape = shapeObject(id, { x: 10_000_000, width: 100_000, height: 100_000 });

  expect(boardObjectSchema.safeParse(converted(shape, 'note')).success).toBe(true);
});

it.each(['text', 'connector', 'frame'] as const)(
  'with the kind %s should refuse to convert',
  (kind) => {
    expect(convertObject(noteObject(id), kind, bob)).toBeNull();
  },
);

it('OBJ-04 AK2: with any of the convertible kinds should stay connectable and hold nothing', () => {
  const abilities = convertible.map((kind) => kinds[kind].abilities);

  expect(abilities.map(({ connectable, holds }) => ({ connectable, holds }))).toEqual(
    convertible.map(() => ({ connectable: true, holds: [] })),
  );
});

it('with values another version has written should keep them instead of failing', () => {
  const strange = { glow: 'soft', color: 'glitter', fontSizeLimit: -1 };
  const card = { ...converted(noteObject(id), 'card'), retained: strange };

  const back = converted(card, 'note');

  expect(back.kind).toBe('note');
  expect(back.props).toMatchObject({ fontSizeLimit: -1 });
  expect(back.retained).toMatchObject({ glow: 'soft' });
});
