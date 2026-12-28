import { expect, it, vi, type MockedObject } from 'vitest';
import { boardObject } from '../board/test-support';
import { bringPictures, type PictureTransfer } from './bring-pictures';

const blob = new Blob(['x']);
const [note, first, second, again] = [
  boardObject('note'),
  boardObject('image', { media: 'ladder' }),
  boardObject('image', { media: 'garden' }),
  boardObject('image', { media: 'ladder' }),
];

function transfer(): MockedObject<PictureTransfer> {
  let count = 0;
  return {
    load: vi.fn<PictureTransfer['load']>(() => Promise.resolve(blob)),
    store: vi.fn<PictureTransfer['store']>((id) => Promise.resolve({ id, width: 1, height: 1 })),
    newId: vi.fn(() => {
      count += 1;
      return `new-${String(count)}`;
    }),
  };
}

it('ZFL-16 AK2: with pictures from another board should store each once and use the copies', async () => {
  const ports = transfer();

  const { objects, missing } = await bringPictures([note, first, second, again], ports);

  const media = objects.map(({ kind, props }) => (kind === 'image' ? props.media : null));
  expect(ports.store).toHaveBeenCalledTimes(2);
  expect(media[0]).toBeNull();
  expect(media[1]).toBe(media[3]);
  expect(media[1]).not.toBe(media[2]);
  expect(missing).toBe(0);
});

it('ZFL-16 AK2: with many pictures should store one at a time, so that the server refuses none', async () => {
  const ports = transfer();
  const pictures = Array.from({ length: 5 }, (_, index) =>
    boardObject('image', { media: `picture-${String(index)}` }),
  );
  let running = 0;
  let most = 0;
  ports.store.mockImplementation(async (id) => {
    running += 1;
    most = Math.max(most, running);
    await Promise.resolve();
    running -= 1;
    return { id, width: 1, height: 1 };
  });

  const { missing } = await bringPictures(pictures, ports);

  expect([most, missing]).toEqual([1, 0]);
});

it('ZFL-16 AK2: with a picture the person may not see should leave it out and count it', async () => {
  const ports = transfer();
  ports.load.mockImplementation((media) =>
    media === 'garden' ? Promise.reject(new Error('not found')) : Promise.resolve(blob),
  );

  const { objects, missing } = await bringPictures([note, first, second], ports);

  expect(objects.map(({ id }) => id)).toEqual([note.id, first.id]);
  expect(missing).toBe(1);
});
