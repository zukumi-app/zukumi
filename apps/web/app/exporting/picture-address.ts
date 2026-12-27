const quality = 0.92;

/** The picture itself as an address, because nobody else may load it from the server. */
export function pictureAddress(image: ImageBitmap): string {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) throw new Error('The browser offers no canvas');
  context.drawImage(image, 0, 0);
  return isTranslucent(context)
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/jpeg', quality);
}

/** Looks at every pixel, because a smaller copy would lose round corners, and they would turn black. */
function isTranslucent(context: CanvasRenderingContext2D): boolean {
  const { width, height } = context.canvas;
  const { data } = context.getImageData(0, 0, width, height);
  for (let index = 3; index < data.length; index += 4) if ((data[index] ?? 255) < 255) return true;
  return false;
}
