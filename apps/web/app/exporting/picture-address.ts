import { blobOf, type CanvasTools, type PicturePart } from '@zukumi/engine/export';

const quality = 0.92;

type Reader = Pick<CanvasRenderingContext2D, 'drawImage' | 'getImageData'>;
interface ReadableCanvas {
  readonly getContext: (kind: '2d', settings: CanvasRenderingContext2DSettings) => Reader | null;
}

/**
 * A part of the picture itself as an address, because nobody else may load it from the server. The
 * rest stays out of it, somebody has cut it off on purpose.
 */
export async function pictureAddress(
  image: ImageBitmap,
  crop: PicturePart['crop'],
  document: CanvasTools['document'],
): Promise<string> {
  const canvas = document.createElement('canvas');
  const [width, height] = [crop.width * image.width, crop.height * image.height];
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const readable: ReadableCanvas = canvas;
  const context = readable.getContext('2d', { willReadFrequently: true });
  if (context === null) throw new Error('The browser offers no canvas');
  const from = [crop.x * image.width, crop.y * image.height] as const;
  context.drawImage(image, ...from, width, height, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const blob = await (isTranslucent(data)
    ? blobOf(canvas, 'image/png')
    : blobOf(canvas, 'image/jpeg', quality));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return `data:${blob.type};base64,${bytes.toBase64()}`;
}

/** Looks at every pixel, because a smaller copy would lose round corners, and they would turn black. */
function isTranslucent(data: Uint8ClampedArray): boolean {
  for (let index = 3; index < data.length; index += 4) if ((data[index] ?? 255) < 255) return true;
  return false;
}
