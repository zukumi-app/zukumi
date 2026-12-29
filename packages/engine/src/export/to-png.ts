import { CanvasPainter, type CanvasTools, contextOf } from './canvas-painter.ts';
import { intersects } from '../geometry.ts';
import type { Drawing } from './drawing.ts';
import type { Look } from './look.ts';
import type { FlatCanvas } from '../render/pencil.ts';
import { printScale, type Sheet } from './paper.ts';
import { type PictureScale, pictureSize } from './picture-size.ts';
import { Turns } from '../turns.ts';

export interface PictureOptions extends Look {
  /** Without one, whatever lies behind the picture shines through. */
  readonly background: boolean;
}

export interface PngOptions extends PictureOptions {
  readonly scale: PictureScale;
}

type Storable = Pick<HTMLCanvasElement, 'toBlob'> | Pick<OffscreenCanvas, 'convertToBlob'>;
type FileCanvas = FlatCanvas & Storable;

export async function toPng(
  drawing: Drawing,
  { scale, ...options }: PngOptions,
  tools: CanvasTools,
  canvas: FileCanvas = tools.document.createElement('canvas'),
): Promise<Blob> {
  const size = pictureSize(drawing.view, scale);
  await drawInTurns(canvas, drawing, { ...options, ...size }, tools);
  return blobOf(canvas, 'image/png');
}

/** What a printer puts on one sheet of paper. */
export async function toSheetPicture(
  sheet: Sheet,
  options: PictureOptions,
  tools: CanvasTools,
): Promise<Blob> {
  const { drawing, view } = sheet;
  const canvas = tools.document.createElement('canvas');
  const groups = drawing.groups.filter(({ bounds }) => intersects(bounds, view));
  const size = pictureSize(view, printScale(sheet));
  await drawInTurns(canvas, { ...drawing, view, groups }, { ...options, ...size }, tools);
  return blobOf(canvas, 'image/png');
}

/** The scale says how many pixels a unit of the board gets. */
type SizedOptions = PictureOptions & {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
};

/** The same as below for large canvases, while the page goes on. */
export async function drawInTurns(
  canvas: FlatCanvas,
  drawing: Drawing,
  options: SizedOptions,
  tools: CanvasTools,
): Promise<void> {
  drawOn(canvas, { ...drawing, groups: [] }, options, tools);
  const { view } = drawing;
  const { scale, ...look } = options;
  const context = contextOf(canvas);
  const painter = new CanvasPainter(look, tools);
  const turns = new Turns();
  for (const group of drawing.groups) {
    if (turns.isOver) await turns.pass();
    painter.paint(context, [group], { view, scale, background: false });
  }
}

/** Fills a canvas with a drawing. */
export function drawOn(
  canvas: FlatCanvas,
  { view, groups }: Drawing,
  options: SizedOptions,
  tools: CanvasTools,
): void {
  const { width, height, scale, background, ...look } = options;
  canvas.width = width;
  canvas.height = height;
  new CanvasPainter(look, tools).paint(contextOf(canvas), groups, { view, scale, background });
}

export function blobOf(canvas: Storable, type: string, quality?: number): Promise<Blob> {
  if ('convertToBlob' in canvas) {
    return canvas.convertToBlob({ type, ...(quality !== undefined && { quality }) });
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob === null) reject(new Error('The browser cannot store a picture this large.'));
        else resolve(blob);
      },
      type,
      quality,
    );
  });
}
