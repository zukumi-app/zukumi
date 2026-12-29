import { expect, it, vi } from 'vitest';
import { pictureAddress } from './picture-address';

vi.mock(import('@zukumi/engine/export'), async (load) => ({
  ...(await load()),
  blobOf: () => Promise.resolve(new Blob(['picture'], { type: 'image/jpeg' })),
}));

it('OBJ-07 AK2: with a cropped picture should put nothing but the visible part into the file', async () => {
  const drawImage = vi.fn<(...values: unknown[]) => void>();
  const getImageData = () => ({ data: new Uint8ClampedArray([0, 0, 0, 255]) });
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage, getImageData }) };
  vi.stubGlobal('document', { createElement: () => canvas });
  const image: ImageBitmap = { width: 400, height: 200, close: () => undefined };

  const address = await pictureAddress(
    image,
    { x: 0.25, y: 0.5, width: 0.5, height: 0.25 },
    document,
  );

  vi.unstubAllGlobals();
  expect([canvas.width, canvas.height]).toEqual([200, 50]);
  expect(drawImage).toHaveBeenCalledExactlyOnceWith(image, 100, 100, 200, 50, 0, 0, 200, 50);
  expect(address).toBe(`data:image/jpeg;base64,${btoa('picture')}`);
});
