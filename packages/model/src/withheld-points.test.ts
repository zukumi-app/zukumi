import { expect, it } from 'vitest';
import type { Id } from './base.ts';
import type { DocumentView } from './client/index.ts';
import { linePointsFrom } from './geometry/line-points.ts';
import { objectRect } from './geometry/object-geometry.ts';
import type { ConnectorEnd } from './kinds/connector.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject, BoardState } from './objects.ts';
import { remainingObjects } from './references.ts';
import type { SentOperation } from './operations.ts';
import { applyServerChange } from './server-change.ts';
import { acceptedBy } from './test-support/applying.ts';
import { boardState, noteObject, objectOf, testId } from './test-support/factories.ts';
import { releaseContents, withholdContents, withholdObject, type Withholding } from './withheld.ts';

const [frame, note, outside, line] = [testId(1), testId(2), testId(3), testId(4)];
const change = { transaction: testId(0x101) };
const at = (object: Id): ConnectorEnd => ({ object, anchor: null, x: 0, y: 0 });
const places = [
  { x: 500, y: 40 },
  { x: 700, y: 40 },
];

/** A frame with a note in it, and a line from there to the outside that leads through both places. */
function board(x: number, y: number): BoardState {
  const objects = [
    objectOf('frame', frame, { width: 400, height: 400 }),
    noteObject(note, { parent: frame, x, y }),
    noteObject(outside, { x: 1_000, y: 90 }),
  ];
  const connector = objectOf('connector', line, { start: at(note), end: at(outside) });
  if (connector.kind !== 'connector') throw new Error('unreachable');
  const get = (id: Id) => objects.find((object) => object.id === id);
  const points = linePointsFrom(connector, places, get, (target) => objectRect(target, get));
  return boardState([...objects, withProps(connector, { points })]);
}

type Hidden = Withholding & { readonly state: BoardState };

function hidden(state: BoardState, id: Id): Hidden {
  const object = state.objects.get(id);
  if (object === undefined) throw new Error('unreachable');
  const withholding =
    object.kind === 'frame' ? withholdContents(state, object) : withholdObject(state, object);
  return { ...withholding, state: applyServerChange(state, withholding.operations, change).state };
}

const released = (state: BoardState, withheld: Hidden, id: Id | null): BoardState =>
  applyServerChange(state, releaseContents(state, withheld, id), change).state;

const lineIn = ({ objects }: BoardState): BoardObject['props'] | undefined =>
  objects.get(line)?.props;
const viewOf = ({ objects }: BoardState): DocumentView => ({
  size: objects.size,
  get: (id) => objects.get(id),
  ids: () => objects.keys(),
});

it('WRK-13 AK6: with the note elsewhere in the frame should send the same to everybody', () => {
  const [one, other] = [board(0, 0), board(150, 190)].map((state) => hidden(state, frame));

  expect(one?.operations).toEqual(other?.operations);
  expect(lineIn(one?.state ?? boardState([]))).toMatchObject({ points: [] });
});

it.each([
  ['a frame', frame, frame],
  ['a single object', note, null],
])('WRK-13 AK5: with %s shown again should bring the points back', (_case, id, veiled) => {
  const before = board(150, 190);
  const withheld = hidden(before, id);

  expect(lineIn(released(withheld.state, withheld, veiled))).toEqual(lineIn(before));
});

it('WRK-13 AK6: with the other end hidden as well should keep the points back', () => {
  const first = hidden(board(150, 190), note);
  const second = hidden(first.state, outside);

  expect(lineIn(released(second.state, first, null))).toMatchObject({ points: [] });
});

it('WRK-13 AK5: with both ends hidden and shown in reverse should bring the points back', () => {
  const before = board(150, 190);
  const first = hidden(before, note);
  const second = hidden(first.state, outside);

  const shown = released(released(second.state, second, null), first, null);

  expect(lineIn(shown)).toEqual(lineIn(before));
});

it('WRK-13 AK6: with a first point set before without a connection should not take it any more', () => {
  const led = board(150, 190);
  const before = boardState(
    [...led.objects.values()].map((object) =>
      object.id === line ? withProps(object, { points: [] }) : object,
    ),
  );
  const { state } = hidden(before, frame);
  const connector = led.objects.get(line);
  if (connector?.kind !== 'connector') throw new Error('unreachable');
  const props = { points: connector.props.points };
  const late: SentOperation = {
    op: 'set',
    object: line,
    props,
    ifUnchangedSince: { points: before.seq },
  };

  const { state: after, result } = acceptedBy([...state.objects.values()], [late]);

  expect(result).toMatchObject({ overruled: [{ object: line, props: ['points'] }] });
  expect(lineIn(after)).toMatchObject({ points: [] });
});

it('WRK-13 AK6: with an earlier state of the board should show the points of today', () => {
  const before = board(150, 190);
  const { state } = hidden(before, frame);

  const found = remainingObjects(viewOf(before), viewOf(state)).find(({ id }) => id === line);

  expect(found?.props).toMatchObject({ points: [] });
});
