import type { GlyphFace } from '@zukumi/design/glyphs';
import type { CanvasMaker } from '../../render/pencil.ts';
import { drawEmoji } from '../../render/picture-canvas.ts';
import { prepareContext } from '../../text/measure.ts';
import { CanvasPainter, type CanvasTools, contextOf } from '../canvas-painter.ts';
import type { Look } from '../look.ts';
import { blobOf } from '../to-png.ts';
import type { TextSnippet } from './line-painter.ts';
import type { PictureTools } from './page-painter.ts';
import type { PdfPicture } from './resources.ts';

/** Large enough for exact widths, because browsers round small letters. */
const MEASURED_SIZE = 1000;
/** Pixels for each unit of the board, enough for print. */
const SHARPNESS = 3;
const MOST_IMAGE_PIXELS = 4096 ** 2;
const JPEG_QUALITY = 0.92;
/** Room for letters that reach beyond their line, in em. */
const SNIPPET_MARGIN = 0.4;

/** Draws with the browser what the document cannot write by itself. */
export function createPictureTools(look: Look, tools: CanvasTools): PictureTools {
  const { document, images } = tools;
  const painter = new CanvasPainter(look, tools);
  const measuring = contextOf(document.createElement('canvas'));
  let measuredFace: GlyphFace | null = null;

  return {
    widthOf(characters, face) {
      if (measuredFace !== face) prepareContext(measuring, MEASURED_SIZE, face);
      measuredFace = face;
      return measuring.measureText(characters).width / MEASURED_SIZE;
    },

    drawSnippet({ text, line, fontSize, lineHeight, width, color }: TextSnippet) {
      const margin = SNIPPET_MARGIN * fontSize;
      const context = canvasOf(
        document,
        (width + 2 * margin) * SHARPNESS,
        (lineHeight + 2 * margin) * SHARPNESS,
      );
      context.scale(SHARPNESS, SHARPNESS);
      context.translate(margin, margin);
      const layout = { fontSize, lineHeight, offsetTop: 0, lines: [line], width, overflows: false };
      painter.paintLines(context, {
        text: { paragraphs: [text], layout, boxWidth: width },
        color,
        pixelRatio: SHARPNESS,
      });
      return { picture: pixelsOf(context), margin };
    },

    async drawImage({ media, ...place }) {
      const image = images.get(media) ?? null;
      return image === null ? null : pictureOf(image, place, document);
    },

    drawEmoji(emoji) {
      const source = drawEmoji(document, emoji);
      const context = canvasOf(document, source.width, source.height);
      context.drawImage(source, 0, 0);
      return pixelsOf(context);
    },
  };
}

function canvasOf(document: CanvasMaker, width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('No canvas context for a picture.');
  return context;
}

type ImagePlace = Omit<Parameters<PictureTools['drawImage']>[0], 'media'>;

/** The part of an image that is to be seen, with no more pixels than print needs. */
async function pictureOf(
  image: ImageBitmap,
  { crop, width, height }: ImagePlace,
  document: CanvasMaker,
): Promise<PdfPicture> {
  const [shownWidth, shownHeight] = [crop.width * image.width, crop.height * image.height];
  const share = Math.min(
    1,
    Math.max((width * SHARPNESS) / shownWidth, (height * SHARPNESS) / shownHeight),
    Math.sqrt(MOST_IMAGE_PIXELS / (shownWidth * shownHeight)),
  );
  const context = canvasOf(document, shownWidth * share, shownHeight * share);
  const { canvas } = context;
  context.imageSmoothingQuality = 'high';
  context.drawImage(
    image,
    crop.x * image.width,
    crop.y * image.height,
    shownWidth,
    shownHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  const { alpha, colors } = pixelsOf(context);
  // The format knows nothing translucent, and browsers would darken it. The mask does the rest.
  if (alpha !== null) paintOpaque(context, colors.bytes);
  const blob = await blobOf(canvas, 'image/jpeg', JPEG_QUALITY);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const { width: columns, height: rows } = canvas;
  return { width: columns, height: rows, colors: { type: 'jpeg', bytes }, alpha };
}

/** Fills the canvas with three bytes for each pixel, and nothing shines through any more. */
function paintOpaque(context: CanvasRenderingContext2D, colors: Uint8Array): void {
  const { width, height } = context.canvas;
  const picture = context.createImageData(width, height);
  picture.data.fill(255);
  for (let index = 0; index < width * height; index += 1) {
    picture.data.set(colors.subarray(3 * index, 3 * index + 3), 4 * index);
  }
  context.putImageData(picture, 0, 0);
}

function pixelsOf(context: CanvasRenderingContext2D): PdfPicture {
  const { width, height } = context.canvas;
  const { data } = context.getImageData(0, 0, width, height);
  const count = width * height;
  const colors = new Uint8Array(3 * count);
  const alpha = new Uint8Array(count);
  let isOpaque = true;
  for (let index = 0; index < count; index += 1) {
    colors.set(data.subarray(4 * index, 4 * index + 3), 3 * index);
    const opacity = data[4 * index + 3] ?? 0;
    alpha[index] = opacity;
    isOpaque &&= opacity === 255;
  }
  return { width, height, colors: { type: 'rgb', bytes: colors }, alpha: isOpaque ? null : alpha };
}
