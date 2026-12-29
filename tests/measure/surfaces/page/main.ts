import type { ObjectKind } from '../../../../packages/model/src/index.ts';
import { specimenBoard } from '../../../../packages/engine/dev/specimens.ts';
import type { Drawing } from '../../../../packages/engine/src/export/index.ts';
import { createPainter, drawingOf, type Look, pictureOf, settle } from './drawing.ts';
import { cardOf, type Kind, openKernel } from './kernels.ts';
import { close, open, run } from './measuring.ts';
import { comparedFlags, translateShaders } from './translation.ts';

export interface Difference {
  /** Share of the pixels that differ by more than eight of 255 in one channel. */
  readonly share: number;
  /** Largest difference of one channel. */
  readonly most: number;
}

/** Nobody sees less than this of a difference. */
const VISIBLE = 8;

/** Longest side of a picture in pixels that WebGPU promises without being asked for more. */
const LONGEST = 8192;

async function pixelsOf(kind: Kind, drawing: Drawing, look: Look): Promise<Uint8Array> {
  const size = {
    width: Math.min(LONGEST, Math.ceil(drawing.view.width * look.zoom)),
    height: Math.min(LONGEST, Math.ceil(drawing.view.height * look.zoom)),
  };
  const kernel = await openKernel(kind);
  kernel.surface.resize(size.width, size.height);
  await settle(createPainter(kernel), pictureOf(drawing, look, size));
  const pixels = await kernel.read();
  kernel.surface.destroy();
  return pixels;
}

function differenceOf(first: Uint8Array, second: Uint8Array): Difference {
  if (first.length !== second.length) throw new Error('The pictures differ in size.');
  let [different, most] = [0, 0];
  for (let pixel = 0; pixel < first.length; pixel += 4) {
    const steps = [0, 1, 2].map((channel) =>
      Math.abs((first[pixel + channel] ?? 0) - (second[pixel + channel] ?? 0)),
    );
    const step = Math.max(...steps);
    most = Math.max(most, step);
    if (step > VISIBLE) different += 1;
  }
  return { share: different / (first.length / 4), most };
}

/** Draws the specimens of one kind both ways. */
async function compare(kind: ObjectKind, look: Look): Promise<Difference> {
  const { objects } = specimenBoard();
  const drawing = await drawingOf(objects.filter((object) => object.kind === kind));
  return differenceOf(
    await pixelsOf('webgl2', drawing, look),
    await pixelsOf('webgpu', drawing, look),
  );
}

const surfaceBench = { cardOf, open, run, close, compare, translateShaders, comparedFlags };

declare global {
  interface Window {
    surfaceBench: typeof surfaceBench;
  }
}

window.surfaceBench = surfaceBench;
