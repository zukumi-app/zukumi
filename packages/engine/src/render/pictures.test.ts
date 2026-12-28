import { expect, it, vi } from 'vitest';
import { Pictures, type PictureItem, type PictureTools } from './pictures.ts';
import type { PictureSource } from './surface.ts';

function sourceOf(width: number, height = width): ImageBitmap {
  return { width, height, close: () => undefined };
}

function imageOf(media: string): PictureItem {
  const crop = { x: 0, y: 0, width: 1, height: 1 };
  return { type: 'image', media, crop, width: 100, height: 100 };
}

/** Pictures of the given side, and the surface they end on. */
function setUp(side = 4_000) {
  const shown = new Map<string, PictureSource>();
  const loadMedia = vi.fn((media: string) =>
    media === 'missing' ? Promise.reject(new Error('not found')) : Promise.resolve(sourceOf(side)),
  );
  const onArrival = vi.fn<(...given: unknown[]) => void>();
  const tools: PictureTools = {
    loadMedia,
    drawEmoji: () => sourceOf(256),
    shrink: (...[, width, height]) => sourceOf(width, height),
    onArrival,
  };
  const pictures = new Pictures(
    {
      putPicture: (key, source) => {
        shown.set(key, source);
      },
      dropPicture: (key) => {
        shown.delete(key);
      },
    },
    tools,
  );
  const ask = async (item: PictureItem, wanted: number): Promise<void> => {
    pictures.beginFrame();
    pictures.ask(item, wanted);
    await vi.waitFor(() => {
      expect(onArrival).toHaveBeenCalledTimes(loadMedia.mock.calls.length);
    });
  };
  return { pictures, shown, loadMedia, onArrival, ask };
}

it('OBJ-07: with a large picture shown small should keep only a small one', async () => {
  const { shown, ask } = setUp();

  await ask(imageOf('photo'), 300);

  expect(shown.get('photo')).toMatchObject({ width: 512, height: 512 });
});

it('OBJ-07: with a closer look should fetch a sharper one', async () => {
  const { shown, ask } = setUp();
  await ask(imageOf('photo'), 300);

  await ask(imageOf('photo'), 1_800);

  expect(shown.get('photo')).toMatchObject({ width: 2_048 });
});

it('OBJ-07: with the whole picture there should not ask again, however close', async () => {
  const { loadMedia, ask } = setUp(200);
  await ask(imageOf('photo'), 300);

  await ask(imageOf('photo'), 3_000);

  expect(loadMedia).toHaveBeenCalledTimes(1);
});

it('OBJ-07: with a picture that does not exist should ask only once', async () => {
  const { shown, loadMedia, ask } = setUp();
  await ask(imageOf('missing'), 300);

  await ask(imageOf('missing'), 300);

  expect(loadMedia).toHaveBeenCalledTimes(1);
  expect(shown.size).toBe(0);
});

it('OBJ-07: with many pictures at once should load only a few at the same time', () => {
  const { pictures, loadMedia } = setUp();

  pictures.beginFrame();
  for (let index = 0; index < 20; index += 1) {
    pictures.ask(imageOf(`photo ${String(index)}`), 300);
  }

  expect(loadMedia).toHaveBeenCalledTimes(4);
});

it('OBJ-07: with more pictures than there is room for should let go of the oldest', async () => {
  const { shown, ask } = setUp();
  for (const media of ['first', 'second', 'third']) await ask(imageOf(media), 4_000);

  await ask(imageOf('fourth'), 4_000);

  expect(shown.has('first')).toBe(false);
  expect(shown.has('fourth')).toBe(true);
});

it('OBJ-07: with too many large pictures in view should let go of them once they are out of view', async () => {
  const { pictures, shown, onArrival } = setUp(4_096);
  pictures.beginFrame();
  for (const media of ['first', 'second', 'third', 'fourth']) {
    pictures.ask(imageOf(media), 4_096);
  }
  pictures.endFrame();
  await vi.waitFor(() => {
    expect(onArrival).toHaveBeenCalledTimes(4);
  });

  pictures.beginFrame();
  pictures.endFrame();

  expect(shown.size).toBeLessThan(4);
});

it('OBJ-07: with a picture arriving after the board was left should only free it', async () => {
  const { pictures, shown, loadMedia, onArrival } = setUp();
  const close = vi.fn<() => void>();
  loadMedia.mockResolvedValue({ width: 100, height: 100, close });
  pictures.ask(imageOf('photo'), 100);

  pictures.stop();
  await vi.waitFor(() => {
    expect(close).toHaveBeenCalledTimes(1);
  });

  expect(shown.size).toBe(0);
  expect(onArrival).not.toHaveBeenCalled();
});

it('OBJ-07: with a picture the graphics card refuses should free it all the same', async () => {
  const { pictures, shown, loadMedia, onArrival } = setUp();
  const close = vi.fn<() => void>();
  loadMedia.mockResolvedValue({ width: 100, height: 100, close });
  vi.spyOn(shown, 'set').mockImplementation(() => {
    throw new Error('out of memory');
  });

  pictures.ask(imageOf('photo'), 100);
  await vi.waitFor(() => {
    expect(onArrival).toHaveBeenCalledTimes(1);
  });

  expect(close).toHaveBeenCalledTimes(1);
});

it('OBJ-12 AK1: with the same emoji twice should keep it once', async () => {
  const { pictures, shown, onArrival } = setUp();
  const emoji = { type: 'emoji', emoji: '👍', size: 96 } as const;

  pictures.beginFrame();
  pictures.ask(emoji, 200);
  pictures.ask({ ...emoji, size: 40 }, 80);

  await vi.waitFor(() => {
    expect(onArrival).toHaveBeenCalledTimes(1);
  });
  expect([...shown.keys()]).toEqual(['emoji:👍']);
});
