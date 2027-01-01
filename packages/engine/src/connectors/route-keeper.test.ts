import '../test-support.ts';
import { expect, it } from 'vitest';
import { RouteKeeper } from './route-keeper.ts';
import type { RouteInput } from './route-input.ts';
import { routeConnector } from './route.ts';

const between = { x: 120, y: -30, width: 60, height: 60 };
const farAway = { x: 5_000, y: 5_000, width: 60, height: 60 };

function input(values: Partial<RouteInput> = {}): RouteInput {
  return {
    start: { x: 0, y: 0 },
    startSide: 'right',
    end: { x: 300, y: 0 },
    endSide: 'left',
    obstacles: [between],
    route: 'elbow',
    ...values,
  };
}

/** A clock that advances with every look at it. */
function clock(step: number): () => number {
  let time = 0;
  return () => {
    time += step;
    return time;
  };
}

const straight = [
  ['M', 0, 0],
  ['L', 300, 0],
];

it('OBJ-04 AK1: with a new connector should run straight until its way is found', () => {
  const keeper = new RouteKeeper(clock(1));

  const path = keeper.pathOf('a', input());

  expect(path).toEqual(straight);
  expect(keeper.isWaiting).toBe(true);
});

it('OBJ-04 AK1: with time to work should find the way around the obstacle', () => {
  const keeper = new RouteKeeper(clock(1));
  keeper.pathOf('a', input());

  const found = keeper.work(5);

  expect(found).toEqual(['a']);
  expect(keeper.pathOf('a', input())).toEqual(routeConnector(input()));
  expect(keeper.isWaiting).toBe(false);
});

it('Q-01: with more connectors than time should leave the rest for the next frame', () => {
  const keeper = new RouteKeeper(clock(1));
  for (const id of ['a', 'b', 'c', 'd']) keeper.pathOf(id, input());

  const frames = [keeper.work(2), keeper.work(2), keeper.work(2)];

  expect(frames).toEqual([['a', 'b'], ['c', 'd'], []]);
});

it('Q-01: with no time left should still find one way in every frame', () => {
  const keeper = new RouteKeeper(clock(100));
  for (const id of ['a', 'b']) keeper.pathOf(id, input());

  expect([keeper.work(0), keeper.work(0)]).toEqual([['a'], ['b']]);
});

it('OBJ-04 AK3: with unlimited time should find all ways at once', () => {
  const keeper = new RouteKeeper(clock(1_000));
  for (const id of ['a', 'b', 'c']) keeper.pathOf(id, input());

  expect(keeper.work(Infinity)).toEqual(['a', 'b', 'c']);
});

it('Q-02: with ends and obstacles moved together should move the way without searching again', () => {
  const keeper = new RouteKeeper(clock(1));
  keeper.pathOf('a', input());
  keeper.work(5);
  const moved = input({
    start: { x: 50.5, y: 7 },
    end: { x: 350.5, y: 7 },
    obstacles: [{ ...between, x: between.x + 50.5, y: between.y + 7 }],
  });

  const path = keeper.pathOf('a', moved);

  expect(keeper.isWaiting).toBe(false);
  expect(path).toEqual(routeConnector(moved));
});

it('OBJ-04 AK2: with a moved end should search again', () => {
  const keeper = new RouteKeeper(clock(1));
  keeper.pathOf('a', input());
  keeper.work(5);

  keeper.pathOf('a', input({ end: { x: 310, y: 0 } }));

  expect(keeper.isWaiting).toBe(true);
});

it('Q-01: with a change far away should keep the way', () => {
  const keeper = new RouteKeeper(clock(1));
  keeper.pathOf('a', input());
  keeper.work(5);

  const path = keeper.pathOf('a', input({ obstacles: [between, farAway] }));

  expect(path).toEqual(routeConnector(input()));
  expect(keeper.isWaiting).toBe(false);
});

it('OBJ-04 AK2: with an object dragged there and back should not search in vain', () => {
  const keeper = new RouteKeeper(clock(1));
  keeper.pathOf('a', input());
  keeper.work(5);
  keeper.pathOf('a', input({ end: { x: 310, y: 0 } }));

  keeper.pathOf('a', input());

  expect(keeper.work(5)).toEqual([]);
});

it.each(['straight', 'curved'] as const)(
  'OBJ-04 AK1: with a %s connector should not have to wait',
  (route) => {
    const keeper = new RouteKeeper(clock(1));

    const path = keeper.pathOf('a', input({ route }));

    expect(path).toEqual(routeConnector(input({ route })));
    expect(keeper.isWaiting).toBe(false);
  },
);

it('with a deleted connector should not search its way any more', () => {
  const keeper = new RouteKeeper(clock(1));
  keeper.pathOf('a', input());

  keeper.forget('a');

  expect(keeper.work(5)).toEqual([]);
});

it('OBJ-04 AK1: with another bend should search the way again', () => {
  const keeper = new RouteKeeper(clock(1));
  keeper.pathOf('a', input());
  keeper.work(5);

  keeper.pathOf('a', input({ bend: 40 }));
  keeper.work(5);

  expect(keeper.pathOf('a', input({ bend: 40 }))).toEqual(routeConnector(input({ bend: 40 })));
});
