import type { PresentPerson } from '@zukumi/model';
import { expect, it } from 'vitest';
import type { SizeOf } from '../kinds/kind-view.ts';
import { Scene } from '../scene/scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import { glowOf, gripsOf, guideMarks, type Marked, marksOf } from './marks.ts';

const scene = new Scene(() => undefined);
scene.load(
  new TestDocument(
    testObject('a', 'note'),
    testObject('b', 'note', { x: 300 }),
    testObject('f', 'note', { x: 600, y: 300 }),
    testObject('c', 'shape', { x: 600 }),
    testObject('d', 'shape', { x: 900, rotation: 90, strokeWidth: 4 }),
    testObject('l', 'connector', {
      route: 'straight',
      start: { object: null, anchor: null, x: 0, y: 500 },
      end: { object: null, anchor: null, x: 400, y: 600 },
    }),
    testObject('h', 'connector', {
      route: 'straight',
      start: { object: null, anchor: null, x: 0, y: 700 },
      end: { object: null, anchor: null, x: 400, y: 700 },
    }),
    testObject('e', 'connector', { route: 'curved' }),
    testObject('pad', 'pad', { x: 1300 }),
  ),
);

function entry(id: string): SceneObject {
  const found = scene.get(id);
  if (found === undefined) throw new Error('There is no such object.');
  return found;
}

const other: PresentPerson = {
  connection: 'c1',
  account: 'p1',
  name: 'Person B',
  color: 'plum',
  label: null,
  presence: { pointer: null, selection: ['a'], writing: 'b', moving: null },
};

const sizeOf: SizeOf = () => ({ width: 0, height: 0 });

function marksWith(changes: Partial<Marked>): ReturnType<typeof marksOf> {
  return marksOf({
    selection: [],
    focus: null,
    target: null,
    dock: null,
    resizable: null,
    line: null,
    chosenGrip: null,
    chosenCaption: null,
    scalable: null,
    connectionPoints: [],
    people: [],
    theme: 'light',
    zoom: 1,
    entryOf: (id) => scene.get(id) ?? null,
    surroundingsOf: () => ({ sizeOf }),
    ...changes,
  });
}

/**
 * What is seen from the edge of an object outwards, one entry for each pixel. Focus and selection
 * have the same colour in both schemes, so here they are nothing but lines.
 */
function seenAround({ box }: SceneObject, marks: ReturnType<typeof marksOf>): string[] {
  const seen: string[] = [];
  for (const mark of marks) {
    if (mark.type !== 'frame' || mark.rect.x !== box.x || mark.rect.y !== box.y) continue;
    for (let pixel = 0; pixel < mark.gap + mark.width; pixel += 1) {
      seen[pixel] = pixel < mark.gap ? 'gap' : 'line';
    }
  }
  return seen;
}

it('WRK-09 AK1: with something dragged over an object should frame it more strongly', () => {
  const [selected, target] = [
    marksWith({ selection: [entry('a')] }),
    marksWith({ target: entry('a') }),
  ];

  expect(target).toMatchObject([{ type: 'frame', width: 4 }]);
  expect(selected).toMatchObject([{ type: 'frame', width: 2 }]);
});

it('ZUS-02 AK2: with someone selecting and writing should frame both objects in their colour', () => {
  const marks = marksWith({ people: [other] });

  expect(marks).toMatchObject([
    { type: 'frame', color: 'person-plum', rect: { x: 0 } },
    { type: 'frame', color: 'person-plum', rect: { x: 300 } },
  ]);
});

it('with a dark board should give the colour of a person a light rim', () => {
  const [mark] = marksWith({ people: [other], theme: 'dark' });

  expect(mark).toMatchObject({ between: 'ink' });
});

it('with an object selected by both should only show the own frame', () => {
  const marks = marksWith({ people: [other], selection: [entry('a')] });

  expect(marks.map((mark) => mark.type === 'frame' && mark.color)).toEqual([
    'person-plum',
    'selection',
  ]);
});

/** Two pixels of the board, then two of a line. */
const ring = ['gap', 'gap', 'line', 'line'];

it.each([
  ['only selected', { selection: [entry('a')] }, [ring]],
  ['only in focus', { focus: entry('a') }, [ring, ring]],
  ['selected and in focus', { selection: [entry('a')], focus: entry('a') }, [ring, ring, ring]],
])(
  'BAR-01 AK2, AK5: with an object %s should show it by the number of lines',
  (...[, state, seen]) => {
    const marks = marksWith(state);

    expect(seenAround(entry('a'), marks)).toEqual(seen.flat());
  },
);

it('BAR-01 AK5: with several objects selected should tell the one in focus from the others', () => {
  const selection = [entry('a'), entry('b')];

  const [onSelected, beside] = [entry('a'), entry('f')].map((focus) =>
    marksWith({ selection, focus }),
  );

  expect(seenAround(entry('a'), onSelected ?? [])).toHaveLength(12);
  expect(seenAround(entry('b'), onSelected ?? [])).toHaveLength(4);
  expect(seenAround(entry('f'), beside ?? [])).toHaveLength(8);
  expect(seenAround(entry('a'), beside ?? [])).toHaveLength(4);
});

it('BAR-01 AK2: with the focus on a straight connector should leave its line and its tips free', () => {
  /** How far a tip on a line of two pixels reaches to either side. */
  const reach = 5.4;

  const marks = marksWith({ focus: entry('h') });

  const isAround = marks.map((mark) => {
    if (mark.type !== 'frame') return false;
    const { x, y, width, height } = mark.rect;
    return x <= -reach && x + width >= 400 + reach && y <= 700 - reach && y + height >= 700 + reach;
  });
  expect(isAround).toEqual([true, true]);
});

it('NOT-03 AK1, NOT-03 AK4, ZFL-06: with a note should show handles at its corners, at two sides and one to turn it', () => {
  const marks = marksWith({ resizable: entry('a') });

  const [turn, ...corners] = marks.map((mark) => mark.type === 'handle' && mark.at).reverse();
  expect(corners.reverse()).toEqual([
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 200 },
    { x: 0, y: 200 },
    { x: 0, y: 100 },
    { x: 200, y: 100 },
  ]);
  // Diagonally outwards, 16 pixels from the corner.
  const x: unknown = expect.closeTo(-16 * Math.SQRT1_2, 9);
  const y: unknown = expect.closeTo(200 + 16 * Math.SQRT1_2, 9);
  expect(turn).toEqual({ x, y });
});

it('OBJ-14 AK4: with a shape should show eight handles, as long as its sides are long enough', () => {
  const counts = [1, 0.2].map(
    (zoom) => gripsOf(entry('c'), { zoom, sizeOf }).filter(({ grip }) => grip !== 'turn').length,
  );

  expect(counts).toEqual([8, 6]);
});

it.each([
  { zoom: 0.44, count: 2 },
  { zoom: 0.43, count: 0 },
])(
  'NOT-09 AK5: with a pad at a zoom of $zoom should show $count handles, so that it can still be moved',
  ({ zoom, count }) => {
    expect(gripsOf(entry('pad'), { zoom, sizeOf })).toHaveLength(count);
  },
);

it('OBJ-14 AK4: with a shape should also show one handle to turn it', () => {
  const grips = gripsOf(entry('c'), { zoom: 1, sizeOf }).map(({ grip }) => grip);

  expect(grips.filter((grip) => grip === 'turn')).toHaveLength(1);
});

it('ZFL-06: with a turned object should turn its frame around the same middle', () => {
  const [mark] = marksWith({ selection: [entry('d')] });

  // Half of the line around the shape lies outside of it.
  expect(mark).toMatchObject({ rect: { x: 898, y: -2, width: 244, height: 164 } });
  expect(mark?.type === 'frame' && mark.turn).toBeCloseTo(Math.PI / 2, 9);
});

it('OBJ-04 AK10: with a connector should also offer its middle', () => {
  const line = scene.lineGripsOf(entry('e').object);

  const grips = gripsOf(entry('e'), { zoom: 1, sizeOf }, line);

  // The connector is level and goes from 0 to 160.
  expect(grips.map(({ grip }) => grip)).toEqual(['start', 'end', 'gap-0']);
  expect(grips[2]?.at).toEqual({ x: 80, y: 0 });
});

it('OBJ-04 AK10: with points close to each other should offer nothing between them', () => {
  // The connector is level and goes from 0 to 160.
  const line = {
    points: [{ x: 30, y: 0 }],
    gaps: [
      { x: 15, y: 0 },
      { x: 95, y: 0 },
    ],
  };

  const namesAt = (zoom: number): string[] =>
    gripsOf(entry('e'), { zoom, sizeOf }, line).map(({ grip }) => grip);

  expect(namesAt(1)).toEqual(['start', 'end', 'point-0', 'gap-1']);
  expect(namesAt(2)).toEqual(['start', 'end', 'point-0', 'gap-0', 'gap-1']);
});

it('OBJ-04 AK10: with as many points as possible should offer no more', () => {
  const points = Array.from({ length: 10 }, (_none, index) => ({ x: 100 * index, y: 500 }));
  const line = { points, gaps: points.map(({ x }) => ({ x, y: 900 })) };

  const grips = gripsOf(entry('e'), { zoom: 1, sizeOf }, line).map(({ grip }) => grip);

  expect(grips.filter((grip) => grip.startsWith('gap'))).toEqual([]);
});

it('OBJ-04 AK10: with a label in the middle should offer the grip below it', () => {
  const labelled = new Scene(() => undefined);
  labelled.setTextTools({ measure: testMeasure, splitWord: () => [] });
  labelled.load(new TestDocument(testObject('e', 'connector', { route: 'curved' }, 'dann')));
  const [connector] = labelled.layers;
  if (connector === undefined) throw new Error('There is no connector.');
  labelled.layOut(connector);

  const grips = gripsOf(
    connector,
    { zoom: 1, ...labelled.surroundingsOf(connector) },
    labelled.lineGripsOf(connector.object),
  );

  // Half of a line of the label, and a distance.
  expect(grips[2]?.at.y).toBeGreaterThan(8);
  expect(grips[2]?.at.x).toBe(80);
});

it('ZFL-06 AK2: with several objects to scale should show one frame with four corners', () => {
  const marks = marksWith({ scalable: { x: 0, y: 0, width: 500, height: 200 }, zoom: 2 });

  expect(marks.map(({ type }) => type)).toEqual(['frame', 'handle', 'handle', 'handle', 'handle']);
  expect(marks[0]).toMatchObject({ rect: { x: -4, y: -4, width: 508, height: 208 } });
});

it('ZFL-07 AK3: with equal distances should show them with a stop at both ends', () => {
  const gap = { type: 'gap', axis: 'x', at: 50, from: 200, to: 300 } as const;

  const marks = guideMarks([gap], 2);

  expect(marks).toMatchObject([
    { rect: { x: 200, y: 50, width: 100, height: 0 } },
    { rect: { x: 200, y: 48, width: 0, height: 4 } },
    { rect: { x: 300, y: 48, width: 0, height: 4 } },
  ]);
});

it('OBJ-04 AK11: with a chosen place should show one point there, with an automatic end the outline', () => {
  const place = { x: 200, y: 50 };

  const [fixed, automatic] = [marksWith({ dock: place }), marksWith({ target: entry('a') })];

  expect(fixed).toMatchObject([{ type: 'handle', at: place, isRound: true, fill: 'selection' }]);
  expect(automatic).toMatchObject([
    { type: 'frame', color: 'selection', rect: { x: 0, y: 0, width: 200, height: 200 } },
  ]);
});

it('OBJ-04 AK15: with a connector about to be split should show its line stronger', () => {
  const { items } = scene.groupOf(entry('l'));

  const mark = glowOf(scene.groupOf(entry('l')));

  expect(items[0]).toMatchObject({ type: 'path', stroke: { color: 'ink', width: 2 } });
  expect(mark).toMatchObject({
    type: 'drawing',
    group: { items: [{ type: 'path', stroke: { color: 'selection', width: 5 } }, {}] },
  });
});

it('OBJ-14 AK4: with a selected connector should show its ends instead of a frame', () => {
  const marks = marksWith({ selection: [entry('l')] });

  expect(marks).toMatchObject([
    { type: 'handle', isRound: true, at: { x: 0, y: 500 } },
    { type: 'handle', isRound: true, at: { x: 400, y: 600 } },
  ]);
});

const uuid = (at: number) => `00000000-0000-4000-8000-00000000000${String(at)}`;

it('OBJ-13: with lanes should show the grips for their order unlike connection points', () => {
  const lanes = new Scene(() => undefined);
  const [one, two] = [1, 2].map((rank) => ({ rank: `V0000${String(rank)}`, size: 200 }));
  lanes.load(
    new TestDocument(
      testObject('l', 'lanes', { [`lanes/${uuid(1)}`]: one, [`lanes/${uuid(2)}`]: two }),
    ),
  );

  const marks = marksWith({ resizable: lanes.get('l') ?? null });

  const [first, ...others] = marks.filter(({ type }) => type === 'drawing');
  expect(others).toHaveLength(1);
  expect(first).toMatchObject({ group: { bounds: { width: 10, height: 20 } } });
  expect(marks.filter((mark) => mark.type === 'handle' && mark.isRound)).toEqual([]);
});
