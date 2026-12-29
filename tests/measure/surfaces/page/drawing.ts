import type { BoardObject } from '../../../../packages/model/src/index.ts';
import { LocalDocument } from '../../../../packages/engine/dev/local-document.ts';
import { specimenNames } from '../../../../packages/engine/dev/specimens.ts';
import {
  BoardDrawing,
  createTextTools,
  type Drawing,
} from '../../../../packages/engine/src/export/index.ts';
import { loadHyphenate } from '../../../../packages/engine/src/index.ts';
import { Painter, type Picture } from '../../../../packages/engine/src/render/painter.ts';
import { createPalette } from '../../../../packages/engine/src/render/palette.ts';
import { Pictures } from '../../../../packages/engine/src/render/pictures.ts';
import { createStage } from '../../../../packages/engine/src/render/stage.ts';
import { TextAtlas } from '../../../../packages/engine/src/render/text-atlas.ts';
import type { Kernel } from './kernels.ts';

export interface Look {
  readonly theme: 'light' | 'dark';
  readonly paper: 'flat' | 'raised';
  readonly zoom: number;
}

const stage = createStage(document.body);
const text = await createTextTools(document.body, 'de', await loadHyphenate('de'));

export async function drawingOf(objects: Iterable<BoardObject>): Promise<Drawing> {
  const drawing = await new BoardDrawing(new LocalDocument(objects), {
    text,
    language: 'de',
    personName: (account) => specimenNames.get(account) ?? null,
    describe: () => null,
    onError: reportError,
  }).draw({ type: 'board' });
  if (drawing === null) throw new Error('There is nothing to draw.');
  return drawing;
}

/** A picture of its own for each place, always the same. */
function samplePicture(): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(800, 600);
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('The browser cannot draw.');
  const sky = context.createLinearGradient(0, 0, 800, 600);
  sky.addColorStop(0, '#8fb8d0');
  sky.addColorStop(1, '#e6c98f');
  context.fillStyle = sky;
  context.fillRect(0, 0, 800, 600);
  return createImageBitmap(canvas);
}

export function createPainter({ surface }: Kernel): Painter {
  const atlas = new TextAtlas(stage.letters.canvas, text.measure, 8, (page, spot, size) => {
    surface.putText(page, spot, stage.letters.picture, size);
  });
  const pictures = new Pictures(surface, {
    loadMedia: samplePicture,
    drawEmoji: stage.drawEmoji,
    shrink: stage.shrink,
    onArrival: () => undefined,
  });
  return new Painter(surface, atlas, pictures);
}

export function pictureOf(
  { groups, view }: Drawing,
  { theme, paper, zoom }: Look,
  size: { readonly width: number; readonly height: number },
): Picture {
  return {
    view: {
      ...size,
      scale: zoom,
      pixelRatio: 1,
      origin: { x: -view.x * zoom, y: -view.y * zoom },
    },
    palette: createPalette(theme),
    layers: [{ key: 'board', revision: 1, groups, marks: [], offset: { x: 0, y: 0 }, lift: 0 }],
    paper,
    sharpen: true,
    textBudget: Infinity,
  };
}

const pause = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 50);
  });

/** Draws until every text and picture is there. */
export async function settle(painter: Painter, picture: Picture): Promise<void> {
  for (let round = 0; round < 10; round += 1) {
    painter.paint(picture);
    await pause();
  }
  painter.forget();
  painter.paint(picture);
}
