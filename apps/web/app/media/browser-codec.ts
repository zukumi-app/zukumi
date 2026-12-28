import type { PictureCodec, Size } from './prepare-picture';

const quality = 0.92;

interface DecodedPicture extends Size {
  readonly source: ImageBitmap | HTMLImageElement;
}

/** Reads and writes pictures with what the browser has. */
export const browserCodec: PictureCodec<DecodedPicture> = {
  async decode(file): Promise<DecodedPicture> {
    const source = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source, width: source.width, height: source.height };
  },

  async decodeVector(file): Promise<DecodedPicture> {
    const address = URL.createObjectURL(sized(await file.text()));
    try {
      // As the source of an image it can neither run scripts nor load anything.
      const source = new Image();
      source.src = address;
      await source.decode();
      return { source, width: source.naturalWidth, height: source.naturalHeight };
    } finally {
      URL.revokeObjectURL(address);
    }
  },

  async encode({ source }, { width, height }, type): Promise<Blob> {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('The browser offers no canvas');
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, width, height);
    return canvas.convertToBlob({ type, quality });
  },

  release({ source }): void {
    if (source instanceof ImageBitmap) source.close();
  },
};

/** Browsers disagree on the size of a vector picture that only names its view box. */
function sized(text: string): Blob {
  const page = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = page.documentElement;
  const [, , width, height] = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/);
  const isRelative = ['width', 'height'].some(
    (name) => !/^\s*[\d.]+(px)?\s*$/.test(root.getAttribute(name) ?? ''),
  );
  if (isRelative && Number(width) > 0 && Number(height) > 0) {
    root.setAttribute('width', String(width));
    root.setAttribute('height', String(height));
  }
  return new Blob([new XMLSerializer().serializeToString(page)], { type: 'image/svg+xml' });
}
