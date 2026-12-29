import type { BoardObject } from '../../../../packages/model/src/index.ts';
import { referenceBoard } from '../../../../packages/engine/dev/reference.ts';
import type { Painter, Picture } from '../../../../packages/engine/src/render/painter.ts';
import { createPainter, drawingOf, type Look, pictureOf, settle } from './drawing.ts';
import { type Kernel, type Kind, openKernel } from './kernels.ts';

export const actions = ['moving', 'zooming', 'dragging', 'changing'] as const;
export type Action = (typeof actions)[number];

export interface Load {
  readonly kind: Kind;
  readonly objects: number;
  readonly look: Look;
}

/** Milliseconds. */
export interface FirstPicture {
  /** Until the way to the graphics card is there. */
  readonly opened: number;
  /** Until the card has drawn the first picture with all texts. */
  readonly drawn: number;
}

/** Milliseconds. */
export interface Times {
  /** What the page computes for each picture. */
  readonly computing: readonly number[];
  /** Until the card has drawn a picture, computing included. The mean of each batch. */
  readonly whole: readonly number[];
}

/** The smallest board that the mixture of kinds allows. */
const LEAST_OBJECTS = 5000;
const SCREEN = { width: 1920, height: 1080 };
/** Waiting for the card costs time as well, so that several pictures share it. */
const BATCH = 10;

let opened: { kernel: Kernel; painter: Painter; picture: Picture } | null = null;

/** A smaller board is an even part of the smallest one. Connectors would lack their ends there. */
function boardOf(count: number): readonly BoardObject[] {
  if (count >= LEAST_OBJECTS) return referenceBoard(count);
  const step = Math.floor(LEAST_OBJECTS / count);
  return referenceBoard(LEAST_OBJECTS)
    .filter(({ kind }) => kind !== 'connector')
    .filter((_, index) => index % step === 0);
}

/** Shows a board for the first time. */
export async function open({ kind, objects, look }: Load): Promise<FirstPicture> {
  const picture = pictureOf(await drawingOf(boardOf(objects)), look, SCREEN);
  const start = performance.now();
  const kernel = await openKernel(kind);
  const ready = performance.now() - start;
  kernel.surface.resize(SCREEN.width, SCREEN.height);
  const painter = createPainter(kernel);
  painter.paint(picture);
  await kernel.finish();
  const drawn = performance.now() - start;
  await settle(painter, picture);
  await kernel.finish();
  opened = { kernel, painter, picture };
  return { opened: ready, drawn };
}

/** The same board after some more of a movement. */
function after(picture: Picture, action: Action, frame: number): Picture {
  const { view, layers } = picture;
  switch (action) {
    case 'moving':
      // Whole pixels, so that every text stays as sharp as it is.
      return {
        ...picture,
        view: { ...view, origin: { x: view.origin.x - 2 * frame, y: view.origin.y - frame } },
      };
    case 'zooming':
      // Texts wait for their better picture until the zoom stands still.
      return {
        ...{ ...picture, sharpen: false, textBudget: 5 },
        view: { ...view, scale: view.scale * 1.005 ** frame },
      };
    case 'dragging':
      return { ...picture, layers: withOneInHand(layers, frame) };
    case 'changing':
      return { ...picture, layers: layers.map((layer) => ({ ...layer, revision: 1 + frame })) };
  }
}

/** Takes the object in the middle of the order off the board. */
function withOneInHand(layers: Picture['layers'], frame: number): Picture['layers'] {
  const [board] = layers;
  const held = board?.groups[Math.floor(board.groups.length / 2)]?.object;
  if (board === undefined || held === undefined) throw new Error('There is nothing to drag.');
  const split = heldApart.get(board) ?? {
    resting: board.groups.filter(({ object }) => object !== held),
    moving: board.groups.filter(({ object }) => object === held),
  };
  heldApart.set(board, split);
  return [
    { ...board, revision: -1, groups: split.resting },
    { ...board, key: 'hand', groups: split.moving, offset: { x: 4 * frame, y: frame }, lift: 1 },
  ];
}

const heldApart = new WeakMap<
  Picture['layers'][number],
  Record<'moving' | 'resting', Picture['layers'][number]['groups']>
>();

export async function run(action: Action, frames: number): Promise<Times> {
  if (opened === null) throw new Error('No board is open.');
  const { kernel, painter, picture } = opened;
  // What only happens once at the start does not count.
  painter.paint(after(picture, action, 0));
  await kernel.finish();
  const [computing, whole]: [number[], number[]] = [[], []];
  for (let frame = 1; frame <= frames; frame += BATCH) {
    const start = performance.now();
    for (let step = 0; step < BATCH; step += 1) {
      const before = performance.now();
      painter.paint(after(picture, action, frame + step));
      computing.push(performance.now() - before);
    }
    await kernel.finish();
    whole.push((performance.now() - start) / BATCH);
  }
  await settle(painter, picture);
  return { computing, whole };
}

export function close(): void {
  opened?.kernel.surface.destroy();
  opened = null;
}
