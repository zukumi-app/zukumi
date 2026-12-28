import type { CanvasMaker } from './pencil.ts';
import type { PictureSource } from './surface.ts';

const EMOJI_SIDE = 256;
/** Free room on every side of the square. */
const EMOJI_MARGIN = 8;
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

/** As large as fits into the square, and exactly in its middle, whatever the font of the system. */
export function drawEmoji(document: CanvasMaker, emoji: string): PictureSource {
  const { canvas, context } = createCanvas(document, EMOJI_SIDE, EMOJI_SIDE);
  const room = EMOJI_SIDE - 2 * EMOJI_MARGIN;
  context.font = `${String(room)}px ${EMOJI_FONT}`;
  const {
    actualBoundingBoxLeft: left,
    actualBoundingBoxRight: right,
    actualBoundingBoxAscent: ascent,
    actualBoundingBoxDescent: descent,
  } = context.measureText(emoji);
  const [width, height] = [left + right, ascent + descent];
  const scale = Math.min(room / width, room / height);
  context.translate(EMOJI_SIDE / 2, EMOJI_SIDE / 2);
  context.scale(scale, scale);
  context.fillText(emoji, left - width / 2, ascent - height / 2);
  return canvas;
}

export function shrink(
  document: CanvasMaker,
  source: PictureSource,
  width: number,
  height: number,
): PictureSource {
  const { canvas, context } = createCanvas(document, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

function createCanvas(
  document: CanvasMaker,
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('No canvas context for a picture.');
  return { canvas, context };
}
