import {
  encodeStroke,
  inkColors,
  orderBetween,
  paperColors,
  shapeStartSize,
  shapeVariants,
  type BoardObject,
  type Id,
} from '@zukumi/model';
import { sampleObject, testId } from './sample.ts';
import { range } from '../src/range.ts';

/** The mixture of the reference board in the quality requirements, for 5,000 objects. */
const mixture = {
  note: 3000,
  shape: 900,
  connector: 500,
  stroke: 300,
  text: 200,
  image: 60,
  frame: 40,
} as const;
const TOTAL = Object.values(mixture).reduce((sum, count) => sum + count, 0);

const CELL = 260;
const FRAME_CELLS = { columns: 11, rows: 10 };
const STROKE_POINTS = 200;
const HUB_CONNECTORS = 50;

const sentences = [
  'Kasse schließen',
  'Bitte die Haftpflichtversicherungsbescheinigung bis Freitag abgeben',
  'Wer öffnet am Samstag?',
  'Leihscheine nachdrucken 🖨️',
  'Reparaturcafé mit dem Fahrradladen planen und alle Nachbarn einladen',
  'Übergabe um 14:30 Uhr',
];

function pick<T>(items: readonly T[], index: number): T {
  const item = items[index % items.length];
  if (item === undefined) throw new Error('Nothing to pick from.');
  return item;
}

/** Orders of layers, one above the other. */
function createOrders(): () => string {
  let last: string | null = null;
  return () => {
    last = orderBetween(last, null);
    return last;
  };
}

type PlacedKind = 'note' | 'shape' | 'stroke' | 'text' | 'image';

/** Kinds that lie in cells, spread evenly instead of kind by kind. */
function spreadKinds(scale: number): PlacedKind[] {
  const kinds = ['note', 'shape', 'stroke', 'text', 'image'] as const;
  return kinds
    .flatMap((kind) => {
      const count = mixture[kind] * scale;
      return range(count).map((index) => ({ kind, at: (index + 0.5) / count }));
    })
    .sort((a, b) => a.at - b.at)
    .map(({ kind }) => kind);
}

/** The same scribble every time, with the pressure of a real pen. */
function scribble(seed: number): string {
  const points = range(STROKE_POINTS).map((index) => {
    const way = index / STROKE_POINTS;
    return {
      x: way * 180,
      y: 50 * Math.sin(way * 25 + seed) * Math.cos(way * 7),
      pressure: 0.4 + 0.4 * Math.sin(way * 9 + seed) ** 2,
    };
  });
  const [left, top] = [
    Math.min(...points.map(({ x }) => x)),
    Math.min(...points.map(({ y }) => y)),
  ];
  return encodeStroke(points, { x: left, y: top });
}

/** The number decides what it looks like, so that every board is the same. */
function placedObject(kind: PlacedKind, id: number, place: object, index: number): BoardObject {
  const text = pick(sentences, index);
  switch (kind) {
    case 'note':
      return sampleObject(id, kind, { ...place, color: pick(paperColors, index) }, text);
    case 'shape': {
      const variant = pick(shapeVariants, index);
      const look = { fill: pick(paperColors, index), stroke: pick(inkColors, index) };
      const props = { ...place, ...shapeStartSize(variant), variant, ...look };
      return sampleObject(id, kind, props, index % 2 === 0 ? 'Lager' : '');
    }
    case 'text':
      return sampleObject(id, kind, { ...place, width: 200, sizing: 'fixed', fontSize: 24 }, text);
    case 'stroke':
      return sampleObject(id, kind, { ...place, points: scribble(index) }, '');
    case 'image':
      return sampleObject(id, kind, { ...place, media: testId(id), width: 200, height: 150 }, '');
  }
}

/** The board against which the quality requirements are measured, or a multiple of it. */
export function referenceBoard(count: number): BoardObject[] {
  const scale = count / TOTAL;
  if (!Number.isInteger(scale)) throw new Error(`Only multiples of ${String(TOTAL)} are possible.`);
  const nextOrder = createOrders();
  let number = 0;
  const nextNumber = (): number => {
    number += 1;
    return number;
  };

  const kinds = spreadKinds(scale);
  const frameColumns = 8;
  const columns = frameColumns * FRAME_CELLS.columns;
  const frames = range(mixture.frame * scale).map((index) => {
    const place = {
      x: (index % frameColumns) * FRAME_CELLS.columns * CELL,
      y: Math.floor(index / frameColumns) * FRAME_CELLS.rows * CELL,
      width: FRAME_CELLS.columns * CELL - 40,
      height: FRAME_CELLS.rows * CELL - 80,
    };
    const props = { ...place, order: nextOrder(), fill: index % 2 === 0 ? 'white' : 'none' };
    return sampleObject(nextNumber(), 'frame', props, `Bereich ${String(index + 1)}`);
  });
  const frameAt = (column: number, row: number): Id | null => {
    const index =
      Math.floor(row / FRAME_CELLS.rows) * frameColumns + Math.floor(column / FRAME_CELLS.columns);
    return frames[index]?.id ?? null;
  };

  const placed = kinds.map((kind, index) => {
    const [column, row] = [index % columns, Math.floor(index / columns)];
    const place = {
      x: column * CELL + 10 + ((index * 37) % 13),
      y: row * CELL + 10 + ((index * 53) % 11),
      order: nextOrder(),
      parent: frameAt(column, row),
    };
    return placedObject(kind, nextNumber(), place, index);
  });

  const connectable = placed.filter(({ kind }) => kind === 'note' || kind === 'shape');
  const connectors = range(mixture.connector * scale).map((index) => {
    // Neighbours in the same row, a few cells apart, so that others lie in between.
    const first = (index * 7) % (connectable.length - 4);
    const [start, end] = [connectable[first], connectable[first + 1 + (index % 3)]].map(
      (object) => ({ object: object?.id ?? null, anchor: null, x: 0, y: 0 }),
    );
    const route = pick(['elbow', 'curved', 'elbow', 'straight'] as const, index);
    const props = { x: 0, y: 0, start, end, route, order: nextOrder() };
    return sampleObject(nextNumber(), 'connector', props, index % 10 === 0 ? 'dann' : '');
  });
  return [...frames, ...placed, ...connectors];
}

/** The reference board, and one shape on it from which 50 connectors run around everything nearby. */
export function crowdedBoard(): { readonly objects: BoardObject[]; readonly hub: Id } {
  const objects = referenceBoard(TOTAL);
  const connectable = objects.filter(({ kind }) => kind === 'note' || kind === 'shape');
  const middle = Math.floor(connectable.length / 2);
  const hub = connectable.slice(middle).find(({ kind }) => kind === 'shape');
  if (hub === undefined) throw new Error('There is no shape.');
  const others = connectable.slice(middle - 100, middle + 100).filter(({ id }) => id !== hub.id);
  const highest = objects.at(-1)?.props.order ?? null;
  let order = highest;
  const connectors = others
    .filter((...[, index]) => index % 3 === 0)
    .slice(0, HUB_CONNECTORS)
    .map(({ id }, index) => {
      order = orderBetween(order, null);
      const [start, end] = [hub.id, id].map((object) => ({ object, anchor: null, x: 0, y: 0 }));
      const props = { x: 0, y: 0, start, end, route: 'elbow', order };
      return sampleObject(TOTAL + 1 + index, 'connector', props, '');
    });
  return { objects: [...objects, ...connectors], hub: hub.id };
}

/** Shapes in rows, each connected with its neighbours, and one in the middle with 50 connectors. */
export function connectedBoard(): BoardObject[] {
  const nextOrder = createOrders();
  const columns = 25;
  const shapes = range(451).map((index) => {
    const [column, row] = [index % columns, Math.floor(index / columns)];
    const place = { x: column * CELL, y: row * CELL, order: nextOrder() };
    return sampleObject(index + 1, 'shape', { ...place, ...shapeStartSize('rectangle') }, '');
  });
  const connect = (from: BoardObject | undefined, to: BoardObject | undefined, number: number) => {
    const [start, end] = [from, to].map((object) => ({
      ...{ object: object?.id ?? null, anchor: null },
      ...{ x: 0, y: 0 },
    }));
    const props = { x: 0, y: 0, start, end, route: 'elbow', order: nextOrder() };
    return sampleObject(1000 + number, 'connector', props, '');
  };
  const hub = shapes[connectedHub];
  return [
    ...shapes,
    ...range(450).map((index) => connect(shapes[index], shapes[index + 1], index)),
    ...range(50).map((index) =>
      connect(hub, shapes[connectedHub - 100 + index * 4 + 1], 450 + index),
    ),
  ];
}

/** Position of the shape with the most connectors. */
export const connectedHub = 225;
