import { expect, it } from 'vitest';
import { besideContent, outerArea, placeBeside, withoutProtection } from './template.ts';
import { boardState, noteObject, objectOf, testId } from './test-support/factories.ts';

const [frame, inside, line] = [testId(1), testId(2), testId(3)];

const added = [
  objectOf('frame', frame, { x: 50, y: 60, width: 400, height: 300 }),
  noteObject(inside, { x: 90, y: 100, parent: frame }),
  objectOf('connector', line, {
    start: { object: inside, anchor: null, x: 0, y: 0 },
    end: { object: null, anchor: null, x: 300, y: 200 },
  }),
];

it('BRD-06 AK2: with an empty board should start at its origin', () => {
  const placed = placeBeside(boardState(), added);

  expect(outerArea(placed)).toEqual({ x: 0, y: 0, width: 400, height: 300 });
});

it('BRD-06 AK2: with content on the board should land on free space to its right', () => {
  const state = boardState([
    noteObject(testId(8), { x: -500, y: -40 }),
    noteObject(testId(9), { x: 1_000, y: 700 }),
  ]);

  const placed = placeBeside(state, added);

  expect(outerArea(placed)).toEqual({ x: 1_400, y: -40, width: 400, height: 300 });
});

it('with an object inside of a frame should move both by the same distance', () => {
  const state = boardState([noteObject(testId(9), { x: 1_000 })]);

  const placed = placeBeside(state, added);

  expect(placed.map(({ props }) => props)).toMatchObject([
    { x: 1_400, y: 0 },
    { x: 1_440, y: 40, parent: frame },
    { start: { object: inside }, end: { x: 1_650, y: 140 } },
  ]);
});

it('with other layers and frames on the board should come after all of them', () => {
  const [oldFrame, oldNote] = [testId(8), testId(9)];
  const state = boardState([
    objectOf('frame', oldFrame, { position: 'X00000', order: 'V00000' }),
    noteObject(oldNote, { order: 'Y00000' }),
  ]);

  const placed = placeBeside(state, added);

  const orders = ['Y00000', ...placed.map(({ props }) => props.order)];
  expect(orders).toEqual(orders.toSorted());
  const [placedFrame] = placed;
  if (placedFrame?.kind !== 'frame') throw new Error('The frame is missing');
  const { position } = placedFrame.props;
  expect(position > 'X00000').toBe(true);
});

it('with content on the board should find room to the right of it', () => {
  const objects = [
    noteObject(testId(1), { x: -500, y: 300 }),
    noteObject(testId(2), { x: 100, y: -40 }),
  ];

  expect(besideContent(objects)).toEqual({ x: 500, y: -40 });
  expect(besideContent([])).toBeNull();
});

it('BRD-06 AK5: with an own template of somebody without full access should only lock what is protected', () => {
  const objects = [
    noteObject(testId(1), { locked: true, protected: true }),
    noteObject(testId(2), { locked: false, protected: false }),
  ];

  const placed = withoutProtection(objects);

  expect(placed.map(({ props }) => [props.locked, props.protected])).toEqual([
    [true, false],
    [false, false],
  ]);
});
