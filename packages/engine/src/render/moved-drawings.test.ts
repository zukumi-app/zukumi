import { objectKinds, type BoardObject, type Id, type Point } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { referenceBoard } from '../../dev/reference.ts';
import { Scene } from '../scene/scene.ts';
import {
  changedObject,
  createSheet,
  TestDocument,
  testMeasure,
  testObject,
} from '../test-support.ts';
import { INSTANCE_BYTES } from './instances.ts';
import { Painter } from './painter.ts';
import { createPalette } from './palette.ts';
import { Pictures } from './pictures.ts';
import type { Surface } from './surface.ts';
import { TextAtlas } from './text-atlas.ts';

const NUMBERS = INSTANCE_BYTES / 4;
/** The last two of each rectangle are colours. */
const isColor = (index: number): boolean => index % NUMBERS >= NUMBERS - 2;
const palette = createPalette('light');
const ignore = (): void => undefined;

/** A part of the board that performance is measured with, and one object of every kind. */
const all = referenceBoard(5000);
const some = all.filter(({ kind }) => kind !== 'connector').slice(0, 330);
const ids = new Set(some.map(({ id }) => id));
const connectors = all.filter(
  ({ kind, props }) =>
    kind === 'connector' &&
    'start' in props &&
    [props.start.object, props.end.object].every((id) => id !== null && ids.has(id)),
);
const others = objectKinds
  .filter((kind) => kind !== 'connector')
  .map((kind, index) => testObject(kind, kind, { x: -900, y: index * 400, order: `W${kind}` }));
/** Turned ones, and a line whose width counts. */
const turned = (['note', 'shape', 'text', 'image'] as const).map((kind, index) =>
  testObject(
    `turned-${kind}`,
    kind,
    { x: -2000, y: index * 400, rotation: 20 + index * 70 },
    'Holz',
  ),
);
const wide = testObject('wide', 'stroke', { x: -2000, y: 2000, tool: 'marker', width: 24 });
/** For the second one there are two ways of the same length. */
const free = [1200, 0].map((y) =>
  testObject(`free-${String(y)}`, 'connector', {
    route: 'elbow',
    start: { object: null, anchor: null, x: -300, y },
    end: { object: 'shape', anchor: null, x: 0, y: 0 },
  }),
);
const objects: readonly BoardObject[] = [
  ...some,
  ...connectors,
  ...others,
  ...turned,
  wide,
  ...free,
];

/** What would go to the graphics card for the whole board. Texts are bars at this size. */
class Canvas {
  #data = new Uint32Array();
  readonly #painter: Painter;
  readonly #scene: Scene;

  constructor(document: TestDocument) {
    const surface: Surface = {
      ...{ resize: ignore, putPicture: ignore, dropPicture: ignore, dropRectangles: ignore },
      ...{ putText: ignore, draw: ignore, destroy: ignore },
      setRectangles: (...[, data]) => {
        this.#data = data.slice();
      },
    };
    const atlas = new TextAtlas(createSheet(), testMeasure, 1, ignore);
    const pictures = new Pictures(surface, {
      loadMedia: () => new Promise(ignore),
      drawEmoji: () => ({ width: 1, height: 1, close: ignore }),
      shrink: (source) => source,
      onArrival: ignore,
    });
    this.#painter = new Painter(surface, atlas, pictures);
    this.#scene = new Scene((error) => {
      throw error;
    });
    this.#scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
    this.#scene.load(document);
  }

  refresh(changed: Iterable<Id>): void {
    this.#scene.refresh(changed);
  }

  paint(): { readonly ids: Id[]; readonly numbers: number[]; readonly colors: number[] } {
    this.#scene.route(Infinity);
    const { layers, revision } = this.#scene;
    for (const entry of layers) this.#scene.layOut(entry);
    const groups = layers.map((entry) => this.#scene.groupOf(entry));
    const layer = { key: 'board', groups, marks: [], offset: { x: 0, y: 0 }, lift: 0 };
    this.#painter.paint({
      view: { scale: 0.05, origin: { x: 0, y: 0 }, width: 9000, height: 9000, pixelRatio: 1 },
      ...{ palette, paper: 'flat', sharpen: true, textBudget: Infinity },
      layers: [{ ...layer, revision }],
    });
    const floats = new Float32Array(this.#data.buffer);
    return {
      ids: groups.map(({ object }) => object),
      numbers: [
        ...[...floats].filter((...[, index]) => !isColor(index)),
        ...layers.flatMap(({ rect, extent, box, matrix }) =>
          [rect, extent, box].flatMap(({ x, y, width, height }) => [
            x,
            y,
            width,
            height,
            ...matrix,
          ]),
        ),
      ],
      colors: [...this.#data].filter((...[, index]) => isColor(index)),
    };
  }
}

/** Does it to a board that has been painted before, and to a new one that begins with the result. */
function paintBoth(change: (document: TestDocument) => Iterable<Id>, times = 1) {
  const document = new TestDocument(...objects);
  const canvas = new Canvas(document);
  canvas.paint();
  for (let round = 0; round < times; round += 1) {
    canvas.refresh(change(document));
    canvas.paint();
  }
  const kept = canvas.paint();
  const fresh = new Canvas(
    new TestDocument(...[...document.ids()].flatMap((id) => document.get(id) ?? [])),
  );
  return { kept, fresh: fresh.paint() };
}

/** As dragging does it: connectors at objects follow, only their free ends are moved. */
function moveSome(document: TestDocument, isMoved: (id: Id) => boolean, by: Point): Id[] {
  return [...document.ids()].filter(isMoved).map((id) => {
    const object = document.get(id);
    if (object === undefined) throw new Error('There is no such object.');
    const shifted = <P extends Point>(place: P): P => ({
      ...place,
      x: place.x + by.x,
      y: place.y + by.y,
    });
    if (object.kind === 'connector') {
      const { start, end } = object.props;
      const ends = {
        ...(start.object === null && { start: shifted(start) }),
        ...(end.object === null && { end: shifted(end) }),
      };
      document.put(changedObject(object, ends));
    } else {
      document.put(changedObject(object, shifted({ x: object.props.x, y: object.props.y })));
    }
    return id;
  });
}

function expectSame({ kept, fresh }: ReturnType<typeof paintBoth>): void {
  expect(kept.ids).toEqual(fresh.ids);
  expect(kept.colors).toEqual(fresh.colors);
  expect(kept.numbers).toHaveLength(fresh.numbers.length);
  const farthest = kept.numbers.reduce(
    (most, value, index) => Math.max(most, Math.abs(value - (fresh.numbers[index] ?? Infinity))),
    0,
  );
  // As precise as the numbers of a graphics card are at this distance.
  expect(farthest).toBeLessThan(0.01);
}

describe('drawings of objects that have only been moved', () => {
  it('Q-02: with everything dragged should look like a board drawn from scratch', () => {
    const both = paintBoth((document) => moveSome(document, () => true, { x: 137.5, y: -42.25 }));

    expectSame(both);
  });

  it('Q-02: with everything dragged many times should not drift away', () => {
    const by = { x: 33.333, y: 7.777 };

    const both = paintBoth((document) => moveSome(document, () => true, by), 25);

    expectSame(both);
  });

  it('Q-02: with only some of them dragged should lead connectors anew', () => {
    const both = paintBoth((document) =>
      moveSome(document, (id) => Number.parseInt(id.slice(-2), 16) % 3 === 0, { x: 260, y: 90 }),
    );

    expectSame(both);
  });

  it('Q-02: with another look as well should show it', () => {
    const both = paintBoth((document) => {
      const moved = moveSome(document, () => true, { x: 50, y: 50 });
      for (const id of moved) {
        const object = document.get(id);
        if (object?.kind === 'shape')
          document.put(changedObject(object, { fill: 'sky', width: 333 }));
        if (object?.kind === 'note') document.put(changedObject(object, { color: 'sky' }));
      }
      return moved;
    });

    expectSame(both);
  });

  it('Q-02: with another order as well should lie in it', () => {
    const both = paintBoth((document) => {
      const moved = moveSome(document, () => true, { x: 50, y: 50 });
      for (const [index, id] of moved.toReversed().entries()) {
        const object = document.get(id);
        if (object?.kind !== 'note') continue;
        const order = `X${String(index).padStart(5, '0')}`;
        document.put({ ...object, props: { ...object.props, order } });
      }
      return moved;
    });

    expectSame(both);
  });
});
