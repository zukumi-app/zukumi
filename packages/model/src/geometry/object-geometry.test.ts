import { expect, it } from 'vitest';
import type { ConnectorEnd } from '../kinds/connector.ts';
import { withText } from '../object-changes.ts';
import type { BoardObject, ObjectOf } from '../objects.ts';
import { noteObject, objectOf, richText, shapeObject, testId } from '../test-support/factories.ts';
import { connectorEnds, movedBy, objectRect, outerRect, type Lookup } from './object-geometry.ts';

const [left, right, line] = [testId(1), testId(2), testId(3)];

function to(object: string | null, end: Partial<ConnectorEnd> = {}): ConnectorEnd {
  return { object, anchor: null, x: 0, y: 0, ...end };
}

function connector(start: ConnectorEnd, end: ConnectorEnd): ObjectOf<'connector'> {
  const object = objectOf('connector', line, { start, end });
  if (object.kind !== 'connector') throw new Error('unreachable');
  return object;
}

function among(...objects: BoardObject[]): Lookup {
  return (id) => objects.find((object) => object.id === id);
}

it('OBJ-04 AK2: with two notes side by side should connect the sides that face each other', () => {
  const get = among(noteObject(left), noteObject(right, { x: 500 }));

  expect(connectorEnds(connector(to(left), to(right)), get)).toEqual({
    start: { x: 200, y: 100, side: 'right' },
    end: { x: 500, y: 100, side: 'left' },
  });
});

it('OBJ-04 AK2: with a scaled note should end at its new edge', () => {
  const get = among(noteObject(left, { scale: 2 }), noteObject(right, { x: 900 }));

  expect(connectorEnds(connector(to(left), to(right)), get).start).toMatchObject({ x: 400 });
});

it('OBJ-04 AK2: with a triangle should end at its slanted side, not at the box around it', () => {
  const triangle = shapeObject(left, { variant: 'triangle', width: 200, height: 100 });
  const get = among(triangle, noteObject(right, { x: 500, y: -50 }));

  expect(connectorEnds(connector(to(left), to(right)), get).start).toMatchObject({ x: 150, y: 50 });
});

it('OBJ-08 AK5: with a table higher than its rows were made should be as high as it is shown', () => {
  const table = objectOf('table', left, {});

  expect(objectRect(table, among(), () => 300).height).toBe(300);
});

it('OBJ-04 AK2: with a chosen place should keep it however far away the other end is', () => {
  const get = among(noteObject(left), noteObject(right, { x: 500 }));
  const start = to(left, { anchor: { x: 0, y: 0.5 } });

  expect(connectorEnds(connector(start, to(right)), get).start).toEqual({
    x: 0,
    y: 100,
    side: 'left',
  });
});

it('OBJ-04 AK2: with a turned object should turn place and side along', () => {
  const get = among(shapeObject(left, { width: 200, height: 100, rotation: 90 }));
  const start = to(left, { anchor: { x: 0.5, y: 0 } });

  const ends = connectorEnds(connector(start, to(null, { x: 900 })), get);

  expect(ends.start.side).toBe('right');
  expect(ends.start.x).toBeCloseTo(150);
  expect(ends.start.y).toBeCloseTo(50);
});

it('OBJ-04 AK7: with a missing object should end where the connector was saved', () => {
  const ends = connectorEnds(connector(to(left, { x: 7, y: 8 }), to(null, { x: 90 })), among());

  expect(ends).toEqual({ start: { x: 7, y: 8, side: null }, end: { x: 90, y: 0, side: null } });
});

it('OBJ-04 AK2: with a table that has no rows yet should still end at its place', () => {
  const get = among(objectOf('table', left, { x: 40, y: 50 }));

  const { start } = connectorEnds(connector(to(left), to(null, { x: 900 })), get);

  expect(start).toMatchObject({ x: 40, y: 50 });
});

it('OBJ-04: with both ends at the same object should use two different sides', () => {
  const { start, end } = connectorEnds(connector(to(left), to(left)), among(noteObject(left)));

  expect(start.side).not.toBe(end.side);
});

it('with a connector should take the area between its ends as its place', () => {
  const free = connector(to(null, { x: 90, y: 10 }), to(null, { x: 20, y: 60 }));

  expect(objectRect(free, among())).toEqual({ x: 20, y: 10, width: 70, height: 50 });
});

it('with text nobody has measured should estimate the height from its lines', () => {
  const text = { generation: left, content: richText('one', 'two'), state: '' };
  const object = withText(objectOf('text', left, { fontSize: 20 }), 'text', text);

  expect(objectRect(object, among()).height).toBe(52);
  expect(objectRect(object, among(), () => 99).height).toBe(99);
});

it('with a frame that grows in the same step should not take the height from before', () => {
  const frame = objectOf('frame', left, { width: 240, height: 460 });

  expect(objectRect(frame, among(), () => 240).height).toBe(460);
});

it('ZFL-06: with a turned shape should return the upright area around it', () => {
  const { width, height } = outerRect(
    shapeObject(left, { width: 200, height: 100, rotation: 90 }),
    among(),
  );

  expect(width).toBeCloseTo(100);
  expect(height).toBeCloseTo(200);
});

it('OBJ-04 AK2: with a connector being moved should shift only its free end', () => {
  const object = connector(to(left), to(null, { x: 10, y: 20 }));

  expect(movedBy(object, { x: 5, y: 5 })).toEqual({ end: to(null, { x: 15, y: 25 }) });
});

it('with a move beyond the edge should stay within the coordinates a board allows', () => {
  expect(movedBy(noteObject(left, { x: 9_999_999 }), { x: 100, y: 0.000_4 })).toEqual({
    x: 10_000_000,
    y: 0,
  });
});
