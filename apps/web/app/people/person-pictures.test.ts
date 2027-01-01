import type { PersonRef } from '@zukumi/model/service';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, requestFile } from '../api/request';
import { attemptPause } from '../media/passing';
import { forgetMemory } from '../session/tab-memory';
import { isPictureKnown, personPicture, portraitOf } from './person-pictures';

const me = vi.hoisted((): { value: { board: string | null } | null } => ({
  value: { board: null },
}));
vi.mock('../session/session', () => ({ currentMe: me }));
vi.mock(import('../api/request'), async (original) => ({
  ...(await original()),
  requestFile: vi.fn<typeof requestFile>(),
}));

const picture = new Blob(['picture']);
const revokeObjectURL = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.resetAllMocks();
  me.value = { board: null };
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:mira', revokeObjectURL });
});

afterEach(() => {
  forgetMemory();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('ZUG-01: with a person in several places should load the picture once', async () => {
  vi.mocked(requestFile).mockResolvedValue(picture);

  const [first, second] = [personPicture('mira', 'one'), personPicture('mira', 'one')];

  await vi.waitFor(() => {
    expect([first.value, second.value]).toEqual(['blob:mira', 'blob:mira']);
  });
  expect(requestFile).toHaveBeenCalledOnce();
});

it('ZUG-01: with a picture asked for should know it until somebody signs out', () => {
  vi.mocked(requestFile).mockResolvedValue(picture);
  const before = isPictureKnown('mira', 'one');
  personPicture('mira', 'one');
  const after = isPictureKnown('mira', 'one');

  forgetMemory();

  expect([before, after, isPictureKnown('mira', 'one')]).toEqual([false, true, false]);
});

it('ZUG-01: with a picture that does not load should keep the initials and ask again later', async () => {
  vi.mocked(requestFile).mockRejectedValueOnce(new Error('gone')).mockResolvedValue(picture);
  const first = personPicture('mira', 'one');
  await vi.waitFor(() => {
    expect(personPicture('mira', 'one').value).toBe('blob:mira');
  });

  expect(first.value).toBeNull();
});

it('ZUG-01: with somebody signing out should keep no picture of anybody', async () => {
  vi.mocked(requestFile).mockResolvedValue(picture);
  const before = personPicture('mira', 'one');
  await vi.waitFor(() => {
    expect(before.value).toBe('blob:mira');
  });

  forgetMemory();
  personPicture('mira', 'one');

  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:mira');
  expect(requestFile).toHaveBeenCalledTimes(2);
});

it('ZUG-01: with a picture that arrives after signing out should show it to nobody', async () => {
  const arriving = Promise.withResolvers<Blob>();
  vi.mocked(requestFile).mockReturnValue(arriving.promise);
  const shown = personPicture('mira', 'one');

  forgetMemory();
  arriving.resolve(picture);
  await arriving.promise;
  await Promise.resolve();

  expect(shown.value).toBeNull();
});

const mira: PersonRef = { id: 'mira', name: 'Mira', color: 'ocean', label: null };

it('WRK-09 AK4: with another picture should give the canvas another key', () => {
  const [one, two] = ['one', 'two'].map((id) => portraitOf({ ...mira, picture: id })?.key);

  expect(one).not.toBe(two);
  expect(requestFile).not.toHaveBeenCalled();
});

it('WRK-09 AK4: with no picture, or as a guest of a link, should have nothing to load', () => {
  const without = portraitOf(mira);
  me.value = { board: 'b' };

  expect([without, portraitOf({ ...mira, picture: 'one' })]).toEqual([null, null]);
});

it('ZUG-01: with a picture for the canvas that arrives after signing out should hand it to nobody', async () => {
  const close = vi.fn<() => void>();
  const arriving = Promise.withResolvers<Blob>();
  vi.mocked(requestFile).mockReturnValue(arriving.promise);
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 9, height: 9, close }));
  const loading = portraitOf({ ...mira, picture: 'one' })?.load();

  forgetMemory();
  arriving.resolve(picture);

  await expect(loading).rejects.toThrow();
  expect(close).toHaveBeenCalledOnce();
});

describe('a server that cannot answer for a moment', () => {
  const round = { width: 9, height: 9 };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('createImageBitmap', () => Promise.resolve({ ...round, close: vi.fn() }));
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext = () => ({ arc: vi.fn(), clip: vi.fn(), drawImage: vi.fn() });
        transferToImageBitmap = () => round;
      },
    );
  });

  it('WRK-09 AK4: with an answer later on should show the picture after all', async () => {
    vi.mocked(requestFile)
      .mockRejectedValueOnce(new ApiError('unavailable'))
      .mockResolvedValue(picture);
    const loading = portraitOf({ ...mira, picture: 'one' })?.load();

    await vi.advanceTimersByTimeAsync(attemptPause);

    await expect(loading).resolves.toBe(round);
    expect(requestFile).toHaveBeenCalledTimes(2);
  });

  it('ZUG-01: with the person leaving meanwhile should not ask again', async () => {
    vi.mocked(requestFile).mockRejectedValue(new ApiError('unavailable'));
    const loading = portraitOf({ ...mira, picture: 'one' })?.load();
    const refused = expect(loading).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(0);

    forgetMemory();

    await refused;
    expect(requestFile).toHaveBeenCalledOnce();
  });

  it('WRK-09 AK4: with no such picture should not ask again', async () => {
    vi.mocked(requestFile).mockRejectedValue(new ApiError('not_found'));

    await expect(portraitOf({ ...mira, picture: 'one' })?.load()).rejects.toThrow('not_found');

    expect(requestFile).toHaveBeenCalledOnce();
  });
});
